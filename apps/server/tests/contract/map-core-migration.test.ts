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

describe("map core migration (0015)", () => {
	test("existing stage scenes, sessions, characters and checkpoints migrate cleanly", async () => {
		const database = new Database(":memory:");
		try {
			await applyMigrations(database, (tag) => tag < "0015");
			database.exec("PRAGMA foreign_keys=OFF");
			database
				.query(
					"INSERT INTO scenes (id,module_id,name,sort_order,bg_asset_id,created_at) VALUES (?,?,?,?,?,?)",
				)
				.run("scene-1", "m1", "图书馆", 1, null, 10);
			database
				.query(
					"INSERT INTO sessions (id,owner_id,module_id,rule_id,status,phase,current_scene_id,last_event_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
				)
				.run("s1", "u1", "m1", "coc7e", "active", "free_discussion", "scene-1", 7, 20);
			database
				.query(
					"INSERT INTO characters (id,owner_id,owner_kind,name,kind,rule_id,sheet_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
				)
				.run("c1", "u1", "gm", "地精", "npc", "coc7e", "{}", 30, 30);
			database
				.query(
					"INSERT INTO session_characters (id,session_id,character_id,kind,name,rule_id,sheet_json,base_sheet_version,base_profile_version,state_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
				)
				.run("sc1", "s1", "c1", "npc", "地精", "coc7e", "{}", 1, 1, "{}", 40);
			const legacyCheckpoint = JSON.stringify({
				phase: "free_discussion",
				currentSceneId: "scene-1",
				characters: [],
				checkRequests: [],
				handoutGrants: [],
			});
			database
				.query(
					"INSERT INTO session_runtime_checkpoints (id,session_id,event_id,state_json,created_at) VALUES (?,?,?,?,?)",
				)
				.run("cp1", "s1", 7, legacyCheckpoint, 50);

			await applyMigrations(database, (tag) => tag === "0018_p2_map_core");

			expect(
				database.query("SELECT id,name,kind,map_json FROM scenes").all(),
			).toEqual([{ id: "scene-1", name: "图书馆", kind: "stage", map_json: null }]);
			expect(
				database
					.query(
						"SELECT current_scene_id,current_session_scene_id,allow_player_drawings,share_cursors,show_map_portraits,last_event_id FROM sessions",
					)
					.get(),
			).toEqual({
				current_scene_id: "scene-1",
				current_session_scene_id: null,
				allow_player_drawings: 1,
				share_cursors: 1,
				show_map_portraits: 0,
				last_event_id: 7,
			});
			expect(
				database
					.query("SELECT prototype_token_json FROM characters")
					.get(),
			).toEqual({ prototype_token_json: null });
			expect(
				database.query("SELECT token_instance FROM session_characters").get(),
			).toEqual({ token_instance: 0 });
			for (const table of [
				"session_scenes",
				"scene_tokens",
				"scene_tiles",
				"scene_drawings",
				"scene_templates",
				"scene_notes",
				"scene_fog_reveals",
			]) {
				expect(
					database.query(`SELECT count(*) AS n FROM ${table}`).get(),
				).toEqual({ n: 0 });
			}
			// 旧检查点没有地图部分，仍可解析
			const row = database
				.query("SELECT state_json FROM session_runtime_checkpoints")
				.get() as { state_json: string };
			const snapshot = parseRuntimeSnapshot(row.state_json);
			expect(snapshot.currentSceneId).toBe("scene-1");
			expect(snapshot.maps ?? null).toBeNull();
		} finally {
			database.close();
		}
	});
});
