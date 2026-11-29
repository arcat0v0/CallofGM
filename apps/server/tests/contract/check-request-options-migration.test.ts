import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { parseRuntimeSnapshot } from "@/modules/realtime/application/runtime-snapshot";
import journal from "../../migrations/meta/_journal.json";

const folder = new URL("../../migrations/", import.meta.url);

async function applyMigrations(
	database: Database,
	predicate: (tag: string) => boolean,
) {
	for (const { tag } of journal.entries) {
		if (!predicate(tag)) continue;
		database.exec(await Bun.file(new URL(`${tag}.sql`, folder)).text());
	}
}

describe("check request options migration (0013)", () => {
	test("backfills difficulty / dice into options_json before dropping the legacy columns", async () => {
		const database = new Database(":memory:");
		try {
			await applyMigrations(database, (tag) => tag < "0013");
			database.exec("PRAGMA foreign_keys=OFF");
			const insert = database.query(
				"INSERT INTO check_requests (id,session_id,character_id,skill_key,difficulty,bonus_dice,penalty_dice,hidden,san_loss_expression,options_json,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
			);
			// CoC 7e：options_json 为空，规则参数只在顶层列
			insert.run("coc-hard", "s1", "c1", "侦查", "hard", 1, 0, 1, null, null, "pending", 10);
			insert.run("coc-plain", "s1", "c1", "聆听", "regular", 0, 2, 0, null, null, "resolved", 11);
			insert.run("coc-san", "s1", "c1", "san", "regular", 0, 0, 0, "1/1d6", null, "pending", 12);
			// D&D：options_json 已保存，顶层列只是默认值
			insert.run("dnd", "s2", "c2", "save:con", "regular", 0, 0, 1, null, '{"mode":"advantage","dc":16}', "pending", 13);

			await applyMigrations(database, (tag) => tag === "0016_check_request_options");

			const rows = database
				.query("SELECT id, hidden, options_json, status FROM check_requests ORDER BY created_at")
				.all() as Array<{ id: string; hidden: number; options_json: string; status: string }>;
			expect(rows.map((row) => [row.id, row.hidden, row.status])).toEqual([
				["coc-hard", 1, "pending"],
				["coc-plain", 0, "resolved"],
				["coc-san", 0, "pending"],
				["dnd", 1, "pending"],
			]);
			expect(JSON.parse(rows[0]!.options_json)).toEqual({
				difficulty: "hard",
				bonusDice: 1,
				penaltyDice: 0,
			});
			expect(JSON.parse(rows[1]!.options_json)).toEqual({
				difficulty: "regular",
				bonusDice: 0,
				penaltyDice: 2,
			});
			expect(JSON.parse(rows[2]!.options_json)).toMatchObject({
				sanLossExpression: "1/1d6",
			});
			expect(JSON.parse(rows[3]!.options_json)).toEqual({
				mode: "advantage",
				dc: 16,
			});
			const columns = (
				database.query("PRAGMA table_info(check_requests)").all() as Array<{
					name: string;
				}>
			).map((column) => column.name);
			for (const dropped of [
				"difficulty",
				"bonus_dice",
				"penalty_dice",
				"san_loss_expression",
			]) {
				expect(columns).not.toContain(dropped);
			}
		} finally {
			database.close();
		}
	});

	test("old runtime checkpoints fold legacy check request columns into options", () => {
		const snapshot = parseRuntimeSnapshot(
			JSON.stringify({
				phase: "active",
				currentSceneId: null,
				characters: [],
				handoutGrants: [],
				checkRequests: [
					{
						id: "legacy-coc",
						characterId: "c1",
						skillKey: "侦查",
						difficulty: "extreme",
						bonusDice: 2,
						penaltyDice: 0,
						hidden: 0,
						sanLossExpression: null,
						optionsJson: null,
						status: "pending",
						resolvedCheckResultJson: null,
						createdAt: 1,
					},
					{
						id: "legacy-dnd",
						characterId: "c2",
						skillKey: "save:con",
						difficulty: "regular",
						bonusDice: 0,
						penaltyDice: 0,
						hidden: 1,
						sanLossExpression: null,
						optionsJson: '{"mode":"advantage"}',
						status: "pending",
						resolvedCheckResultJson: null,
						createdAt: 2,
					},
					{
						id: "current",
						characterId: "c1",
						skillKey: "聆听",
						hidden: 0,
						optionsJson: '{"difficulty":"hard","bonusDice":0,"penaltyDice":0}',
						status: "pending",
						resolvedCheckResultJson: null,
						createdAt: 3,
					},
				],
			}),
		);
		const [coc, dnd, current] = snapshot.checkRequests;
		expect(JSON.parse(coc!.optionsJson!)).toEqual({
			difficulty: "extreme",
			bonusDice: 2,
			penaltyDice: 0,
		});
		expect(coc).not.toHaveProperty("difficulty");
		expect(dnd!.optionsJson).toBe('{"mode":"advantage"}');
		expect(dnd).not.toHaveProperty("bonusDice");
		expect(current!.optionsJson).toBe(
			'{"difficulty":"hard","bonusDice":0,"penaltyDice":0}',
		);
	});
});

describe("content pack tables (0014)", () => {
	test("migrations create the pack tables and the trigram full-text index", async () => {
		const database = new Database(":memory:");
		try {
			await applyMigrations(database, () => true);
			const tables = (
				database
					.query("SELECT name FROM sqlite_master WHERE type IN ('table')")
					.all() as Array<{ name: string }>
			).map((row) => row.name);
			expect(tables).toEqual(
				expect.arrayContaining([
					"content_packs",
					"content_entries",
					"content_entries_fts",
				]),
			);
			database.exec(
				"INSERT INTO content_entries_fts (name, name_alt, tags, pack_id, entry_id) VALUES ('古老者之印', 'Elder Sign', '法术', 'p', 'e')",
			);
			expect(
				database
					.query(
						"SELECT entry_id FROM content_entries_fts WHERE content_entries_fts MATCH ?",
					)
					.all('"老者之"'),
			).toEqual([{ entry_id: "e" }]);
		} finally {
			database.close();
		}
	});
});
