import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type ClientCommandType,
	type CommandReply,
	HistoryPageReply,
} from "@cogm/shared";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { Container } from "@/bootstrap/container";
import { buildCommandHandlers } from "@/bootstrap/handlers";
import type { ActorContext } from "@/modules/identity";
import journal from "../../migrations/meta/_journal.json";
import { testAppConfig } from "../helpers/setup";

/**
 * 旧库迁移与回放：fixtures/legacy-p0-session.sql 由 P0（迁移停在 0015_user_preferences；合并 main 后其前还有 0012–0014）的服务端真实生成，
 * 含一个 CoC 7e 团的检定、理智检定、幸运恢复（旧 luck:recovered 事件）、状态编辑、
 * 一个已响应与一个待响应（hard + 奖励骰）的鉴定请求，以及各事件处的运行检查点。
 * 这里按 P0 的迁移集建库、灌入旧数据，再用当前服务端启动（应用 0016 及之后的迁移）并验证。
 */
const SESSION_ID = "661da9a3-bdc4-4bfc-b698-450a36723dac";
const RESOLVED_REQUEST = "748db51a-ff6b-4f5f-b5c0-7178ec8d6ef1";
const PENDING_REQUEST = "0800d038-f4c4-431d-ad3c-6d1b7edc044e";
/** P0 库里最后一个事件：其检查点（旧形态）记录着已响应与待响应两个鉴定请求 */
const LAST_P0_EVENT_ID = 13;
const LAST_P0_MIGRATION = "0015_user_preferences";

const GM: ActorContext = {
	type: "user",
	userId: "legacy-gm",
	role: "gm",
	loginSessionId: "s",
	username: "gm",
};

describe("pre-P1 database", () => {
	let dir: string;
	let container: Container;
	let legacyCheckRequests: Array<Record<string, unknown>>;
	let legacyHistoryCount: number;
	let legacyCheckpointCount: number;

	const run = async (
		type: ClientCommandType,
		payload: unknown,
	): Promise<CommandReply> =>
		container.sessionCommandExecutor.execute(
			SESSION_ID,
			GM,
			{
				protocolVersion: 1,
				commandId: `cmd-${crypto.randomUUID()}`,
				type,
				payload,
			},
			"conn",
		);

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "cogm-legacy-"));
		const databasePath = join(dir, "db.sqlite");

		// 1. 只含 P0 迁移集的迁移目录 → 旧库结构
		const oldMigrations = join(dir, "migrations-p0");
		await mkdir(join(oldMigrations, "meta"), { recursive: true });
		const lastIndex = journal.entries.findIndex(
			(entry) => entry.tag === LAST_P0_MIGRATION,
		);
		const oldEntries = journal.entries.slice(0, lastIndex + 1);
		await writeFile(
			join(oldMigrations, "meta", "_journal.json"),
			JSON.stringify({ ...journal, entries: oldEntries }),
		);
		for (const { tag } of oldEntries) {
			await cp(
				new URL(`../../migrations/${tag}.sql`, import.meta.url),
				join(oldMigrations, `${tag}.sql`),
			);
		}
		const legacy = new Database(databasePath);
		legacy.exec("PRAGMA journal_mode = WAL");
		migrate(drizzle(legacy), { migrationsFolder: oldMigrations });

		// 2. 灌入旧数据（外键依赖顺序不定，先关外键，灌完做一致性检查）
		legacy.exec("PRAGMA foreign_keys = OFF");
		legacy.exec(
			await readFile(
				new URL("../fixtures/legacy-p0-session.sql", import.meta.url),
				"utf8",
			),
		);
		expect(legacy.query("PRAGMA foreign_key_check").all()).toEqual([]);
		legacyCheckRequests = legacy
			.query("SELECT * FROM check_requests ORDER BY created_at")
			.all() as Array<Record<string, unknown>>;
		legacyHistoryCount = (
			legacy
				.query("SELECT count(*) AS n FROM session_history_events")
				.get() as { n: number }
		).n;
		legacyCheckpointCount = (
			legacy
				.query("SELECT count(*) AS n FROM session_runtime_checkpoints")
				.get() as { n: number }
		).n;
		legacy.close();

		// 3. 用当前服务端启动：应用 0013 及之后的迁移
		container = new Container([], {
			config: testAppConfig({
				databaseUrl: databasePath,
				themesDir: join(dir, "themes"),
				contentPacksDir: join(dir, "content-packs"),
				mediaDir: join(dir, "media"),
			}),
		});
		await container.startupService.startup();
		container.sessionCommandExecutor.registerHandlers(
			buildCommandHandlers(container),
		);
	});

	afterAll(async () => {
		container.startupService.stop();
		container.dbContext.sqlite.close();
		await rm(dir, { recursive: true, force: true });
	});

	test("data survives the migrations and check requests fold into options", () => {
		const sqlite = container.dbContext.sqlite;
		expect(legacyCheckRequests).toHaveLength(2);
		const rows = sqlite
			.query("SELECT * FROM check_requests ORDER BY created_at")
			.all() as Array<Record<string, unknown>>;
		expect(rows).toHaveLength(2);
		expect(rows.map((row) => [row.id, row.skill_key, row.status])).toEqual(
			legacyCheckRequests.map((row) => [row.id, row.skill_key, row.status]),
		);
		expect(JSON.parse(String(rows[0]?.options_json))).toEqual({
			difficulty: "regular",
			bonusDice: 0,
			penaltyDice: 0,
		});
		expect(JSON.parse(String(rows[1]?.options_json))).toEqual({
			difficulty: "hard",
			bonusDice: 1,
			penaltyDice: 0,
		});
		expect(rows[1]).not.toHaveProperty("difficulty");
		expect(
			(
				sqlite
					.query("SELECT count(*) AS n FROM session_history_events")
					.get() as { n: number }
			).n,
		).toBe(legacyHistoryCount);
		expect(
			(
				sqlite
					.query("SELECT count(*) AS n FROM session_runtime_checkpoints")
					.get() as { n: number }
			).n,
		).toBe(legacyCheckpointCount);
		expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
		// The post-migration startup hook installs and indexes the bundled SRD.
		const contents = sqlite.query<
			{ entries: number; indexed: number }, []
		>(`SELECT
			(SELECT count(*) FROM content_entries WHERE pack_id = 'dnd5r-srd') AS entries,
			(SELECT count(*) FROM content_entries_fts WHERE pack_id = 'dnd5r-srd') AS indexed`).get();
		expect(contents?.entries).toBeGreaterThan(1600);
		expect(contents?.indexed).toBe(contents?.entries);
	});

	test("old history replays and the old snapshot carries migrated requests", async () => {
		const history = HistoryPageReply.parse(
			(await run("history:page", { limit: 100 })).payload,
		).history;
		const types = history.items.flatMap((item) =>
			item.kind === "activity" ? [item.type] : [],
		);
		// 旧版 luck:recovered 事件仍在历史中，客户端以 legacy 格式化函数渲染
		expect(types).toContain("luck:recovered");
		expect(types).toContain("check:resolved");
		expect(types).toContain("state:changed");
		const luck = history.items.find(
			(item) => item.kind === "activity" && item.type === "luck:recovered",
		);
		expect(luck?.kind === "activity" ? luck.payload : null).toMatchObject({
			characterId: "char-pc1",
			roll: 78,
			gain: expect.any(Number),
		});

		const snapshot = await container.snapshotBuilder.execute({
			sessionId: SESSION_ID,
			actor: GM,
			claimedCharacterId: null,
		});
		expect(snapshot.pendingCheckRequests).toHaveLength(1);
		const pending = snapshot.pendingCheckRequests[0];
		expect(pending).toMatchObject({
			id: PENDING_REQUEST,
			skillKey: "侦查",
			options: { difficulty: "hard", bonusDice: 1, penaltyDice: 0 },
		});
		expect(pending).not.toHaveProperty("difficulty");
		expect(snapshot.turnTracker ?? null).toBeNull();
		// P2 地图迁移（0015）：旧团按舞台场景、默认团设置运行，没有地图文档
		expect(snapshot.session.settings).toMatchObject({
			allowPlayerDrawings: true,
			shareCursors: true,
			showMapPortraits: false,
		});
		expect(snapshot.sceneDocs ?? null).toBeNull();
		expect(
			snapshot.currentScene === null || snapshot.currentScene.kind === "stage",
		).toBe(true);
		const sqlite = container.dbContext.sqlite;
		expect(
			sqlite
				.query("SELECT count(*) AS n FROM scenes WHERE kind != 'stage'")
				.get(),
		).toEqual({ n: 0 });
		expect(
			sqlite
				.query("SELECT count(*) AS n FROM session_scenes")
				.get(),
		).toEqual({ n: 0 });
	});

	test("a pending request created before the upgrade can still be answered with its original options", async () => {
		const reply = await run("check:respond", { requestId: PENDING_REQUEST });
		expect(reply.type).toBe("command:accepted");
		const events = container.dbContext.sqlite
			.query(
				"SELECT payload_json FROM session_history_events WHERE type = 'check:resolved' ORDER BY event_id DESC LIMIT 1",
			)
			.get() as { payload_json: string };
		const payload = JSON.parse(events.payload_json) as {
			requestId: string;
			ruleId: string;
			result: { difficulty: string; bonusDice: number; tensCandidates: number[] };
		};
		expect(payload).toMatchObject({
			requestId: PENDING_REQUEST,
			ruleId: "coc7e",
			result: { difficulty: "hard", bonusDice: 1 },
		});
		expect(payload.result.tensCandidates).toHaveLength(2);
	});

	test("rewinding to an old checkpoint restores legacy-shaped check requests", async () => {
		// 上一个用例响应请求产生了第一个「新版」事件；回溯到它就回到 P0 写下的最后一个检查点
		const answered = container.dbContext.sqlite
			.query(
				"SELECT max(event_id) AS id FROM session_history_events WHERE type = 'check:resolved'",
			)
			.get() as { id: number };
		expect(answered.id).toBeGreaterThan(LAST_P0_EVENT_ID);
		const reply = await run("history:rewind", { anchorEventId: answered.id });
		expect(reply.type).toBe("command:accepted");
		const rows = container.dbContext.sqlite
			.query(
				"SELECT id, status, options_json, resolved_check_result_json FROM check_requests ORDER BY created_at",
			)
			.all() as Array<{
			id: string;
			status: string;
			options_json: string;
			resolved_check_result_json: string | null;
		}>;
		expect(rows.map((row) => [row.id, row.status])).toEqual([
			[RESOLVED_REQUEST, "resolved"],
			[PENDING_REQUEST, "pending"],
		]);
		expect(JSON.parse(rows[1]?.options_json ?? "null")).toEqual({
			difficulty: "hard",
			bonusDice: 1,
			penaltyDice: 0,
		});
		expect(rows[1]?.resolved_check_result_json).toBeNull();
	});
});
