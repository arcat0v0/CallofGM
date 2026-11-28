import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import {
	mediaAssets,
	sessionCharacters,
	sessionScenes,
} from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	listenTestApp,
	loginToken,
	seedPlayers,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
	type TestServer,
} from "../helpers/setup";

const OTHER_GM_PASSWORD = "other-gm-password";

const ORC = "npc-orc";
const HERO = "pc-hero";

/** 一份完整的地图配置：非默认网格、迷雾开启、有底图 */
const MAP = {
	grid: {
		type: "hex-rows-odd",
		size: 80,
		distance: 1.5,
		units: "m",
		color: "#112233",
		alpha: 0.5,
		offsetX: 12,
		offsetY: 7,
	},
	background: { assetId: "asset-bg", kind: "image", width: 2400, height: 1800 },
	padding: 0.1,
	fog: { enabled: true },
};

describe("Module map editor API", () => {
	let ctx: TestContext;
	let server: TestServer;
	let otherGmToken = "";
	let moduleSceneId = "";
	let handoutId = "";
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	const rest = (method: string, path: string, token: string | null, body?: unknown) =>
		ctx.app.handle(
			new Request(`http://localhost${path}`, {
				method,
				headers: {
					"Content-Type": "application/json",
					...(token ? { Authorization: `Bearer ${token}` } : {}),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
		);

	const docs = (sceneId: string, collection: string) =>
		`/api/v1/gm/scenes/${sceneId}/docs/${collection}`;

	async function createMapScene(name: string, map: unknown = MAP) {
		const res = await rest("POST", `/api/v1/gm/modules/${ctx.moduleId}/scenes`, ctx.gmToken, {
			name,
			sortOrder: 10,
			kind: "map",
			map,
		});
		return { res, body: (await res.clone().json()) as any };
	}

	beforeAll(async () => {
		ctx = await setupTestApp({
			characters: [
				{ id: ORC, name: "兽人", kind: "npc" },
				{ id: HERO, name: "勇者", kind: "pc" },
			],
			players: ["ob1"],
			claims: [{ player: "ob1", role: "ob" }],
		});
		server = listenTestApp(ctx.app);
		await setSessionPhase(ctx, "free_discussion");

		const now = Date.now();
		await ctx.container.db.insert(mediaAssets).values(
			[
				["asset-bg", "image/png", "bg.png"],
				["asset-video", "video/mp4", "bg.mp4"],
				["asset-tile", "image/png", "tile.png"],
				["asset-audio", "audio/mpeg", "song.mp3"],
			].map(([id, mimeType, filename]) => ({
				id: id!,
				ownerId: ctx.gmUserId,
				purpose: "map",
				storageKey: `test-${id}`,
				filename: filename!,
				mimeType: mimeType!,
				size: 1,
				sha256: id!,
				metadataJson: "{}",
				deletedAt: null,
				createdAt: now,
			})),
		);

		const accounts = await seedPlayers(ctx.container.db, OTHER_GM_PASSWORD, ["other-gm"]);
		await ctx.container.dbContext.sqlite
			.query("update users set role = 'gm' where id = ?")
			.run(accounts.get("other-gm")!.userId);
		otherGmToken = await loginToken(ctx.app, "other-gm", OTHER_GM_PASSWORD);

		const handout = await rest(
			"POST",
			`/api/v1/gm/modules/${ctx.moduleId}/handouts`,
			ctx.gmToken,
			{ title: "密室线索", content: "墙上有划痕" },
		);
		handoutId = ((await handout.json()) as { id: string }).id;
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	describe("scene create / update with map kind", () => {
		test("stores kind and map_json, and syncs the cover for image backgrounds", async () => {
			const { res, body } = await createMapScene("地下城");
			expect(res.status).toBe(200);
			moduleSceneId = body.id;
			expect(body.kind).toBe("map");
			expect(body.map.grid).toMatchObject({ type: "hex-rows-odd", size: 80, units: "m" });
			expect(body.map.background.assetId).toBe("asset-bg");
			expect(body.map.fog.enabled).toBe(true);
			expect(body.bgAssetId).toBe("asset-bg");

			const list = await rest(
				"GET",
				`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
				ctx.gmToken,
			);
			const items = ((await list.json()) as { items: any[] }).items;
			const listed = items.find((item) => item.id === moduleSceneId);
			expect(listed.kind).toBe("map");
			expect(listed.map.grid.offsetX).toBe(12);
		});

		test("video backgrounds are accepted and leave the cover empty", async () => {
			const { res, body } = await createMapScene("动态地图", {
				...MAP,
				background: { assetId: "asset-video", kind: "video", width: 1920, height: 1080 },
			});
			expect(res.status).toBe(200);
			expect(body.bgAssetId).toBeNull();
			expect(body.map.background.kind).toBe("video");
		});

		test("map scenes without a background fall back to the default canvas", async () => {
			const { res, body } = await createMapScene("空白地图", {});
			expect(res.status).toBe(200);
			expect(body.map.background).toBeNull();
			expect(body.map.grid.type).toBe("square");
		});

		test("rejects a missing asset and a kind that does not match the media", async () => {
			const missing = await createMapScene("缺素材", {
				...MAP,
				background: { assetId: "nope", kind: "image", width: 100, height: 100 },
			});
			expect(missing.res.status).toBe(404);
			const wrongKind = await createMapScene("类型不符", {
				...MAP,
				background: { assetId: "asset-audio", kind: "image", width: 100, height: 100 },
			});
			expect(wrongKind.res.status).toBe(400);
			const imageAsVideo = await createMapScene("图当视频", {
				...MAP,
				background: { assetId: "asset-bg", kind: "video", width: 100, height: 100 },
			});
			expect(imageAsVideo.res.status).toBe(400);
		});

		test("stage scenes stay stage scenes and ignore map config", async () => {
			const created = await rest(
				"POST",
				`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
				ctx.gmToken,
				{ name: "舞台", sortOrder: 11, map: MAP },
			);
			const body = (await created.json()) as any;
			expect(created.status).toBe(200);
			expect(body.kind).toBe("stage");
			expect(body.map).toBeNull();
			const patched = await rest(
				"PATCH",
				`/api/v1/gm/modules/scenes/${body.id}`,
				ctx.gmToken,
				{ map: MAP },
			);
			expect(((await patched.json()) as any).map).toBeNull();
			// 舞台场景没有文档集合
			const forbidden = await rest("GET", `/api/v1/gm/scenes/${body.id}/docs`, ctx.gmToken);
			expect(forbidden.status).toBe(404);
		});

		test("PATCH replaces the map config (grid and fog) and validates the new media", async () => {
			const patched = await rest(
				"PATCH",
				`/api/v1/gm/modules/scenes/${moduleSceneId}`,
				ctx.gmToken,
				{
					map: {
						...MAP,
						grid: { ...MAP.grid, type: "square", size: 64 },
						fog: { enabled: false },
					},
				},
			);
			expect(patched.status).toBe(200);
			const body = (await patched.json()) as any;
			expect(body.map.grid).toMatchObject({ type: "square", size: 64 });
			expect(body.map.fog.enabled).toBe(false);

			const bad = await rest(
				"PATCH",
				`/api/v1/gm/modules/scenes/${moduleSceneId}`,
				ctx.gmToken,
				{
					map: {
						...MAP,
						background: { assetId: "nope", kind: "image", width: 10, height: 10 },
					},
				},
			);
			expect(bad.status).toBe(404);
			// 失败的更新不改动原配置
			const list = await rest(
				"GET",
				`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
				ctx.gmToken,
			);
			const listed = ((await list.json()) as { items: any[] }).items.find(
				(item) => item.id === moduleSceneId,
			);
			expect(listed.map.grid.size).toBe(64);

			// 还原供后续用例使用
			await rest("PATCH", `/api/v1/gm/modules/scenes/${moduleSceneId}`, ctx.gmToken, {
				map: MAP,
			});
		});
	});

	describe("module template docs are owner-only", () => {
		test("rejects anonymous, players and other GMs on every route", async () => {
			const base = `/api/v1/gm/scenes/${moduleSceneId}/docs`;
			const body = { docs: [{ x: 0, y: 0, label: "x" }] };
			const attempts: Array<[string, string, unknown]> = [
				["GET", base, undefined],
				["POST", `${base}/notes`, body],
				["PATCH", `${base}/notes`, { docs: [{ id: "x", label: "y" }] }],
				["DELETE", `${base}/notes`, { docs: [{ id: "x" }] }],
			];
			for (const [method, path, payload] of attempts) {
				const anonymous = await rest(method, path, null, payload);
				expect(anonymous.status).toBe(401);
				const player = await rest(method, path, ctx.playerTokens.get("ob1")!, payload);
				expect([401, 403]).toContain(player.status);
				const other = await rest(method, path, otherGmToken, payload);
				expect(other.status).toBe(404);
			}
			// 其他 GM 的失败尝试没有留下任何文档
			const mine = await rest("GET", base, ctx.gmToken);
			expect(((await mine.json()) as any).docs.notes).toHaveLength(0);
		});

		test("rejects unknown collections and invalid payloads", async () => {
			const unknown = await rest(
				"POST",
				docs(moduleSceneId, "walls"),
				ctx.gmToken,
				{ docs: [{ x: 0, y: 0 }] },
			);
			expect(unknown.status).toBe(400);
			const invalid = await rest("POST", docs(moduleSceneId, "tiles"), ctx.gmToken, {
				docs: [{ x: 0, y: 0 }],
			});
			expect(invalid.status).toBe(400);
			const empty = await rest("POST", docs(moduleSceneId, "tiles"), ctx.gmToken, {
				docs: [],
			});
			expect(empty.status).toBe(400);
		});
	});

	describe("preset NPC tokens", () => {
		test("reference a library NPC as an unlinked token with the NPC defaults", async () => {
			const res = await rest("POST", docs(moduleSceneId, "tokens"), ctx.gmToken, {
				docs: [
					{
						x: 100,
						y: 100,
						spawn: { characterId: ORC },
						ownerUserIds: ["somebody"],
						linked: true,
					},
				],
			});
			expect(res.status).toBe(200);
			const [token] = ((await res.json()) as { docs: any[] }).docs;
			expect(token.characterId).toBe(ORC);
			expect(token.name).toBe("兽人");
			expect(token.linked).toBe(false);
			expect(token.ownerUserIds).toEqual([]);
			// 模板阶段不生成团内实例
			const instances = await ctx.container.db
				.select()
				.from(sessionCharacters)
				.where(eq(sessionCharacters.tokenInstance, 1));
			expect(instances).toHaveLength(0);
		});

		test("rejects PCs and unknown characters as sources", async () => {
			for (const characterId of [HERO, "ghost"]) {
				const spawn = await rest("POST", docs(moduleSceneId, "tokens"), ctx.gmToken, {
					docs: [{ x: 0, y: 0, spawn: { characterId } }],
				});
				expect(spawn.status).toBe(400);
				const direct = await rest("POST", docs(moduleSceneId, "tokens"), ctx.gmToken, {
					docs: [{ x: 0, y: 0, characterId }],
				});
				expect(direct.status).toBe(400);
			}
		});

		test("updating a token cannot relink it to a PC or make it linked", async () => {
			const created = await rest("POST", docs(moduleSceneId, "tokens"), ctx.gmToken, {
				docs: [{ x: 0, y: 0, name: "路人" }],
			});
			const [token] = ((await created.json()) as { docs: any[] }).docs;
			const toPc = await rest("PATCH", docs(moduleSceneId, "tokens"), ctx.gmToken, {
				docs: [{ id: token.id, characterId: HERO }],
			});
			expect(toPc.status).toBe(400);
			const toOrc = await rest("PATCH", docs(moduleSceneId, "tokens"), ctx.gmToken, {
				docs: [{ id: token.id, characterId: ORC, linked: true, ownerUserIds: ["x"] }],
			});
			expect(toOrc.status).toBe(200);
			const [updated] = ((await toOrc.json()) as { docs: any[] }).docs;
			expect(updated).toMatchObject({ characterId: ORC, linked: false, ownerUserIds: [] });
			await rest("DELETE", docs(moduleSceneId, "tokens"), ctx.gmToken, {
				docs: [{ id: token.id }],
			});
		});
	});

	describe("copy-on-first-use carries every doc type", () => {
		let tokenIds: string[] = [];
		let templateIds: Record<string, string> = {};

		test("builds a module map with one of each doc type", async () => {
			const created = await createMapScene("完整地图");
			moduleSceneId = created.body.id;
			const post = async (collection: string, list: unknown[]) => {
				const res = await rest("POST", docs(moduleSceneId, collection), ctx.gmToken, {
					docs: list,
				});
				expect(res.status).toBe(200);
				return ((await res.json()) as { docs: any[] }).docs;
			};
			const tokens = await post("tokens", [
				{ x: 160, y: 160, spawn: { characterId: ORC }, disposition: "hostile" },
				{ x: 320, y: 160, spawn: { characterId: ORC }, name: "兽人二号" },
				{ x: 480, y: 160, name: "宝箱", hidden: true },
			]);
			tokenIds = tokens.map((token) => token.id);
			const tiles = await post("tiles", [
				{
					x: 200,
					y: 300,
					width: 150,
					height: 100,
					rotation: 30,
					img: "asset-tile",
					layer: "overhead",
					roof: true,
					occlusionAlpha: 0.3,
				},
			]);
			const drawings = await post("drawings", [
				{
					type: "rect",
					points: [10, 10, 120, 80],
					stroke: { color: "#ff0000", width: 6, alpha: 1 },
					fill: { color: "#00ff00", alpha: 0.4 },
				},
				{ type: "text", points: [50, 50], text: "危险", hidden: true },
			]);
			const templates = await post("templates", [
				{
					shape: "cone",
					x: 300,
					y: 300,
					distance: 15,
					angle: 60,
					direction: 45,
					color: "#ff6b35",
					originTokenId: tokenIds[0],
				},
			]);
			const notes = await post("notes", [
				{ x: 20, y: 20, icon: "door", label: "入口", text: "吱呀作响" },
				{ x: 60, y: 20, icon: "book", label: "线索", handoutId },
			]);
			const fog = await post("fogReveals", [
				{ mode: "reveal", polygon: [0, 0, 400, 0, 400, 400, 0, 400] },
				{ mode: "hide", polygon: [100, 100, 200, 100, 200, 200] },
			]);
			templateIds = {
				tile: tiles[0].id,
				drawing: drawings[0].id,
				template: templates[0].id,
				note: notes[0].id,
				fog: fog[0].id,
			};
		});

		test("the first switch clones them into one independent session instance", async () => {
			const gm = await connectWs(wsUrl(), ctx.gmToken);
			await gm.waitFor((m) => m.type === "snapshot");
			const commandId = crypto.randomUUID();
			sendCommand(gm, "scene:switch", { sceneId: moduleSceneId }, commandId);
			const reply = await gm.waitFor((m) => m.commandId === commandId);
			expect(reply.type).toBe("command:accepted");
			const instanceId = reply.payload.sessionSceneId as string;
			const changed = await gm.waitFor((m) => m.type === "scene:changed");
			const snapshot = await gm.waitFor((m) => m.type === "scene-doc:snapshot");
			const docs = snapshot.payload.docs;

			// 配置
			expect(changed.payload.kind).toBe("map");
			expect(changed.payload.sessionSceneId).toBe(instanceId);
			expect(changed.payload.map).toMatchObject({
				grid: MAP.grid,
				background: MAP.background,
				padding: 0.1,
				fog: { enabled: true },
			});

			// tokens：每个预置怪物一个独立实例，隐藏的宝箱保持隐藏、不关联
			expect(docs.tokens).toHaveLength(3);
			const [orc, orc2, chest] = ["兽人", "兽人二号", "宝箱"].map((name) =>
				docs.tokens.find((token: any) => token.name === name),
			);
			expect(orc.disposition).toBe("hostile");
			expect(chest.hidden).toBe(true);
			expect(chest.characterId).toBeNull();
			expect(orc.id).not.toBe(tokenIds[0]);
			for (const token of [orc, orc2]) {
				expect(token.linked).toBe(false);
				expect(token.characterId).not.toBe(ORC);
				expect(token.ownerUserIds).toEqual([]);
			}
			expect(orc.characterId).not.toBe(orc2.characterId);
			const instances = await ctx.container.db
				.select()
				.from(sessionCharacters)
				.where(
					and(
						eq(sessionCharacters.sessionId, ctx.sessionId),
						eq(sessionCharacters.tokenInstance, 1),
						isNull(sessionCharacters.deletedAt),
					),
				);
			expect(instances.map((row) => row.characterId).sort()).toEqual(
				[orc.characterId, orc2.characterId].sort(),
			);

			// tiles
			expect(docs.tiles).toHaveLength(1);
			expect(docs.tiles[0]).toMatchObject({
				x: 200,
				y: 300,
				width: 150,
				height: 100,
				rotation: 30,
				img: "asset-tile",
				layer: "overhead",
				roof: true,
				occlusionAlpha: 0.3,
			});
			expect(docs.tiles[0].id).not.toBe(templateIds.tile);

			// drawings：隐藏的绘图对 GM 仍在
			expect(docs.drawings).toHaveLength(2);
			const rect = docs.drawings.find((doc: any) => doc.type === "rect");
			expect(rect).toMatchObject({
				points: [10, 10, 120, 80],
				stroke: { color: "#ff0000", width: 6, alpha: 1 },
				fill: { color: "#00ff00", alpha: 0.4 },
			});
			expect(docs.drawings.some((doc: any) => doc.hidden === true)).toBe(true);

			// templates：来源 token 改指实例里的新 token
			expect(docs.templates).toHaveLength(1);
			expect(docs.templates[0]).toMatchObject({
				shape: "cone",
				distance: 15,
				angle: 60,
				direction: 45,
				originTokenId: orc.id,
			});

			// notes：情报关联原样保留
			expect(docs.notes).toHaveLength(2);
			expect(docs.notes.find((doc: any) => doc.label === "入口")).toMatchObject({
				icon: "door",
				text: "吱呀作响",
				handoutId: null,
			});
			expect(docs.notes.find((doc: any) => doc.label === "线索").handoutId).toBe(
				handoutId,
			);

			// fogReveals：顺序即语义
			expect(docs.fogReveals.map((doc: any) => doc.mode)).toEqual(["reveal", "hide"]);
			expect(docs.fogReveals[0].polygon).toEqual([0, 0, 400, 0, 400, 400, 0, 400]);

			// 一个模组场景只对应一个团内实例
			const rows = await ctx.container.db
				.select()
				.from(sessionScenes)
				.where(eq(sessionScenes.moduleSceneId, moduleSceneId));
			expect(rows).toHaveLength(1);
			expect(rows[0]!.id).toBe(instanceId);
			expect(JSON.parse(rows[0]!.mapJson).fog.enabled).toBe(true);

			await closeWs(gm);
		});

		test("later switches reuse the instance and template edits do not leak into it", async () => {
			// 开团后再改模板：新增一个 tile、改网格
			await rest("POST", docs(moduleSceneId, "tiles"), ctx.gmToken, {
				docs: [{ x: 0, y: 0, width: 50, height: 50, img: "asset-tile" }],
			});
			await rest("PATCH", `/api/v1/gm/modules/scenes/${moduleSceneId}`, ctx.gmToken, {
				map: { ...MAP, grid: { ...MAP.grid, size: 120 } },
			});

			const gm = await connectWs(wsUrl(), ctx.gmToken);
			await gm.waitFor((m) => m.type === "snapshot");
			const commandId = crypto.randomUUID();
			sendCommand(gm, "scene:switch", { sceneId: moduleSceneId }, commandId);
			await gm.waitFor((m) => m.commandId === commandId);
			const changed = await gm.waitFor((m) => m.type === "scene:changed");
			const snapshot = await gm.waitFor((m) => m.type === "scene-doc:snapshot");
			expect(snapshot.payload.docs.tiles).toHaveLength(1);
			expect(snapshot.payload.docs.tokens).toHaveLength(3);
			expect(changed.payload.map.grid.size).toBe(80);
			const instances = await ctx.container.db
				.select()
				.from(sessionCharacters)
				.where(
					and(
						eq(sessionCharacters.sessionId, ctx.sessionId),
						eq(sessionCharacters.tokenInstance, 1),
						isNull(sessionCharacters.deletedAt),
					),
				);
			expect(instances).toHaveLength(2);
			await closeWs(gm);
		});

		test("observers get only the docs they may see", async () => {
			const ob = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
			const snapshot = await ob.waitFor((m) => m.type === "snapshot");
			const docs = snapshot.payload.sceneDocs.docs;
			expect(docs.tokens.map((token: any) => token.name).sort()).toEqual([
				"兽人",
				"兽人二号",
			]);
			expect(docs.drawings).toHaveLength(1);
			// 关联情报的笔记在情报发放前对玩家不可见
			expect(docs.notes.map((note: any) => note.label)).toEqual(["入口"]);
			expect(docs.tiles).toHaveLength(1);
			expect(docs.fogReveals).toHaveLength(2);
			await closeWs(ob);
		});

		test("removing a template token leaves the session instance alone", async () => {
			const removed = await rest("DELETE", docs(moduleSceneId, "tokens"), ctx.gmToken, {
				docs: [{ id: tokenIds[0] }],
			});
			expect(removed.status).toBe(200);
			const instances = await ctx.container.db
				.select()
				.from(sessionCharacters)
				.where(
					and(
						eq(sessionCharacters.sessionId, ctx.sessionId),
						eq(sessionCharacters.tokenInstance, 1),
						isNull(sessionCharacters.deletedAt),
					),
				);
			expect(instances).toHaveLength(2);
		});
	});

	describe("copy degrades gracefully when a source disappears", () => {
		test("a deleted library NPC leaves a plain token behind", async () => {
			const { body } = await createMapScene("孤儿 token");
			await rest("POST", docs(body.id, "tokens"), ctx.gmToken, {
				docs: [{ x: 10, y: 10, spawn: { characterId: ORC }, name: "守卫" }],
			});
			ctx.container.dbContext.sqlite
				.query("update characters set deleted_at = ? where id = ?")
				.run(Date.now(), ORC);
			const gm = await connectWs(wsUrl(), ctx.gmToken);
			await gm.waitFor((m) => m.type === "snapshot");
			const commandId = crypto.randomUUID();
			sendCommand(gm, "scene:switch", { sceneId: body.id }, commandId);
			const reply = await gm.waitFor((m) => m.commandId === commandId);
			expect(reply.type).toBe("command:accepted");
			const snapshot = await gm.waitFor((m) => m.type === "scene-doc:snapshot");
			expect(snapshot.payload.docs.tokens).toHaveLength(1);
			expect(snapshot.payload.docs.tokens[0]).toMatchObject({
				name: "守卫",
				characterId: null,
				linked: false,
			});
			await closeWs(gm);
		});
	});
});
