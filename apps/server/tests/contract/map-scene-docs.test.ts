import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import {
	characters,
	sceneTokens,
	scenes,
	sessionCharacters,
	sessionScenes,
	sessionHistoryEvents,
	sessions,
} from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	gmUserIdRef,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
	type TestWebSocket,
} from "../helpers/setup";

const MAP_CONFIG = {
	grid: { type: "square", size: 100, distance: 5, units: "ft" },
	background: null,
	canvas: { width: 2000, height: 1500 },
	padding: 0,
};

describe("Map scene documents", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["ob1"],
			characters: [
				{ id: "char-pc1", name: "调查员一号", kind: "pc" },
				{ id: "char-pc2", name: "调查员二号", kind: "pc" },
				{ id: "npc-goblin", name: "地精", kind: "npc" },
			],
			claims: [
				{ player: "pc1", role: "pc", characterId: "char-pc1" },
				{ player: "pc2", role: "pc", characterId: "char-pc2" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
		const db = ctx.container.db;
		await db.insert(scenes).values([
			{
				id: "scene-stage",
				moduleId: "module-test",
				name: "舞台",
				sortOrder: 1,
				bgAssetId: null,
				createdAt: Date.now(),
				deletedAt: null,
			},
			{
				id: "scene-map",
				moduleId: "module-test",
				name: "地下城",
				sortOrder: 2,
				bgAssetId: null,
				kind: "map",
				mapJson: JSON.stringify(MAP_CONFIG),
				createdAt: Date.now(),
				deletedAt: null,
			},
		]);
		await setSessionPhase(ctx, "free_discussion");
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	async function openAll() {
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const pc2 = await connectWs(wsUrl(), ctx.playerTokens.get("pc2")!);
		const ob = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
		await Promise.all(
			[gm, pc1, pc2, ob].map((ws) =>
				ws.waitFor((m) => m.type === "snapshot"),
			),
		);
		return { gm, pc1, pc2, ob };
	}

	async function closeAll(...sockets: TestWebSocket[]) {
		for (const ws of sockets) {
			await closeWs(ws);
		}
	}

	async function command(
		ws: TestWebSocket,
		type: string,
		payload: unknown,
	): Promise<{ type: string; payload: Record<string, any> }> {
		const commandId = crypto.randomUUID();
		sendCommand(ws, type, payload, commandId);
		return ws.waitFor((m) => m.commandId === commandId);
	}

	let sessionSceneId = "";

	test("切到地图模板：首次使用复制实例，GM 与玩家分别拿到按可见性过滤的快照", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const reply = await command(gm, "scene:switch", { sceneId: "scene-map" });
		expect(reply.type).toBe("command:accepted");
		sessionSceneId = reply.payload.sessionSceneId;
		expect(sessionSceneId).toBeTruthy();

		const changed = await pc1.waitFor((m) => m.type === "scene:changed");
		expect(changed.payload.kind).toBe("map");
		expect(changed.payload.sessionSceneId).toBe(sessionSceneId);
		expect(changed.payload.sceneId).toBe("scene-map");
		expect(changed.payload.map.grid.size).toBe(100);

		// GM 收到 gmOnly 快照，玩家收到 playerOnly 快照
		await gm.waitFor((m) => m.type === "scene-doc:snapshot");
		await pc1.waitFor((m) => m.type === "scene-doc:snapshot");
		await ob.waitFor((m) => m.type === "scene-doc:snapshot");
		void pc2;

		// 再次切换到同一模板复用同一个实例
		const again = await command(gm, "scene:switch", { sceneId: "scene-map" });
		expect(again.payload.sessionSceneId).toBe(sessionSceneId);
		const rows = await ctx.container.db
			.select()
			.from(sessionScenes)
			.where(eq(sessionScenes.sessionId, ctx.sessionId));
		expect(rows).toHaveLength(1);
		await closeAll(gm, pc1, pc2, ob);
	});

	test("committed PC paths trigger hidden regions in order once and record the result", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (await command(gm, "scene:switch", { sceneId: "scene-map" })).payload.sessionSceneId;
			const created = await command(gm, "scene-doc:create", { sceneId, collection: "regions", docs: [{
				hidden: true,
				shapes: [{ type: "rect", x: 250, y: 1050, width: 100, height: 100 }],
				behaviors: [{ type: "trigger", events: ["enter"], once: true, playersOnly: true,
					action: { type: "teleport", x: 900, y: 1100 } }],
			}] });
			const regionId = created.payload.ids[0];
			const tokens = await command(gm, "scene-doc:create", { sceneId, collection: "tokens", docs: [
				{ x: 100, y: 1050 },
				{ x: 100, y: 1050, characterId: "char-pc1" },
			] });
			const [npcId, pcId] = tokens.payload.ids;
			const move = (ws: TestWebSocket, id: string, x: number) =>
				command(ws, "scene-doc:update", { sceneId, collection: "tokens", docs: [{ id, x }] });
			expect((await move(gm, npcId, 250)).type).toBe("command:accepted");
			expect((await move(pc1, pcId, 250)).type).toBe("command:accepted");
			const triggered = await gm.waitFor((event) => event.type === "region:triggered" && event.payload.regionId === regionId);
			expect(triggered.payload).toMatchObject({ event: "enter", tokenId: pcId, action: "teleport" });
			const lastX = async () => {
				const [doc] = await ctx.container.mapsRepoFactory(ctx.container.db).findDocs({ kind: "session", id: sceneId }, "tokens", [pcId]);
				return doc?.data.x;
			};
			expect(await lastX()).toBe(850);
			await move(pc1, pcId, 100);
			await move(pc1, pcId, 250);
			expect(await lastX()).toBe(250);
			const logged = await ctx.container.db.select().from(sessionHistoryEvents)
				.where(and(eq(sessionHistoryEvents.sessionId, ctx.sessionId), eq(sessionHistoryEvents.type, "region:triggered")));
			expect(logged.filter((entry) => JSON.parse(entry.payloadJson).regionId === regionId)).toHaveLength(1);
			await command(gm, "scene-doc:delete", { sceneId, collection: "regions", docs: [{ id: regionId }] });
			await command(gm, "scene-doc:delete", { sceneId, collection: "tokens", docs: [{ id: npcId }, { id: pcId }] });
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("stairs move PCs to a new level and collision uses that level's walls", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (await command(gm, "scene:switch", { sceneId: "scene-map" })).payload.sessionSceneId;
			const levels = [{ id: "upper", name: "二楼", bottom: 10, top: 20 }];
			expect((await command(gm, "scene-map:update", { sceneId, map: { ...MAP_CONFIG, levels } })).type).toBe("command:accepted");
			const create = async (collection: string, doc: unknown) => {
				const reply = await command(gm, "scene-doc:create", { sceneId, collection, docs: [doc] });
				expect(reply.type).toBe("command:accepted");
				return reply.payload.ids[0] as string;
			};
			const stairs = await create("regions", { shapes: [{ type: "rect", x: 250, y: 500, width: 100, height: 100 }],
				behaviors: [{ type: "changeLevel", levelId: "upper" }] });
			const wall = await create("walls", { c: [200, 400, 200, 700], levelId: "upper" });
			const token = await create("tokens", { x: 100, y: 500, characterId: "char-pc1" });
			const move = (x: number) => command(pc1, "scene-doc:update", { sceneId, collection: "tokens", docs: [{ id: token, x }] });
			expect((await move(250)).type).toBe("command:accepted");
			await gm.waitFor((event) => event.type === "region:triggered" && event.payload.regionId === stairs);
			const [moved] = await ctx.container.mapsRepoFactory(ctx.container.db)
				.findDocs({ kind: "session", id: sceneId }, "tokens", [token]);
			expect(moved?.data).toMatchObject({ x: 250, elevation: 10, levelId: "upper" });
			expect((await move(100)).type).toBe("command:rejected");
			const denied = await command(pc1, "scene-doc:update", { sceneId, collection: "tokens", docs: [{ id: token, levelId: null }] });
			expect(denied.type).toBe("command:rejected");
			const returnPortal = await create("regions", { levelId: "upper",
				shapes: [{ type: "rect", x: 400, y: 500, width: 100, height: 100 }],
				behaviors: [{ type: "trigger", events: ["enter"], action: { type: "teleport", x: 150, y: 550, levelId: null } }] });
			expect((await move(400)).type).toBe("command:accepted");
			const [returned] = await ctx.container.mapsRepoFactory(ctx.container.db)
				.findDocs({ kind: "session", id: sceneId }, "tokens", [token]);
			expect(returned?.data).toMatchObject({ x: 100, y: 500, levelId: null, elevation: 0 });
			for (const [collection, id] of [["tokens", token], ["walls", wall], ["regions", stairs], ["regions", returnPortal]]) {
				await command(gm, "scene-doc:delete", { sceneId, collection, docs: [{ id }] });
			}
			await command(gm, "scene-map:update", { sceneId, map: MAP_CONFIG });
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("turn start runs rule mutations and turn end reveals notes and requests scene confirmation", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (await command(gm, "scene:switch", { sceneId: "scene-map" })).payload.sessionSceneId;
			const create = async (collection: string, doc: unknown) => {
				const reply = await command(gm, "scene-doc:create", { sceneId, collection, docs: [doc] });
				expect(reply.type).toBe("command:accepted");
				return reply.payload.ids[0] as string;
			};
			const noteId = await create("notes", { x: 210, y: 1150, label: "A hidden clue", hidden: true });
			const tokenId = await create("tokens", { x: 150, y: 1100, characterId: "char-pc1" });
			const trigger = (event: string, action: unknown) => ({ type: "trigger", events: [event], action });
			const regionId = await create("regions", { shapes: [{ type: "rect", x: 180, y: 1100, width: 80, height: 100 }],
				behaviors: [
					trigger("turnStart", { type: "damage", amount: 1 }),
					trigger("turnStart", { type: "status", statusId: "major_wound" }),
					trigger("turnStart", { type: "ruleAction", actionId: "recover-luck" }),
					trigger("turnEnd", { type: "showNote", noteId }),
					trigger("turnEnd", { type: "switchScene", sceneId: "scene-stage" }),
				],
			});
			const started = await command(gm, "rule:action", { action: "encounter-start", input: { characterIds: ["char-pc1"] } });
			expect(started.type).toBe("command:accepted");
			for (const action of ["damage", "status", "ruleAction"]) {
				await gm.waitFor((msg) => msg.type === "region:triggered" && msg.payload.regionId === regionId && msg.payload.action === action);
			}
			const ended = await command(gm, "rule:action", { action: "encounter-end" });
			expect(ended.type).toBe("command:accepted");
			expect((await gm.waitFor((msg) => msg.type === "region:scene-requested")).payload.sceneId).toBe("scene-stage");
			const note = await pc1.waitFor((msg) => msg.type === "scene-doc:created" && msg.payload.collection === "notes" && msg.payload.docs.some((doc: { id: string }) => doc.id === noteId));
			expect(note.payload.docs[0].hidden).toBe(false);
			await command(gm, "scene-doc:update", { sceneId, collection: "regions", docs: [{
				id: regionId, behaviors: [trigger("leave", { type: "switchScene", sceneId: "scene-stage", confirm: false })],
			}] });
			const move = await command(pc1, "scene-doc:update", { sceneId, collection: "tokens", docs: [{ id: tokenId, x: 330 }] });
			expect(move.type).toBe("command:accepted");
			await pc1.waitFor((msg) => msg.type === "scene:changed" && msg.payload.sceneId === "scene-stage");
			await command(gm, "scene:switch", { sceneId: "scene-map" });
			for (const [collection, id] of [["regions", regionId], ["tokens", tokenId], ["notes", noteId]]) {
				await command(gm, "scene-doc:delete", { sceneId, collection, docs: [{ id }] });
			}
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("舞台场景切换仍然可用", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const reply = await command(gm, "scene:switch", { sceneId: "scene-stage" });
		expect(reply.type).toBe("command:accepted");
		const changed = await pc1.waitFor(
			(m) => m.type === "scene:changed" && m.payload.sceneId === "scene-stage",
		);
		expect(changed.payload.kind).toBe("stage");
		expect(changed.payload.map).toBeNull();
		await command(gm, "scene:switch", { sceneId: "scene-map" });
		await closeAll(gm, pc1, pc2, ob);
	});

	test("新集合只允许 GM 修改，秘密门与隐藏光源和环境音在实时事件和快照中受保护", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const sceneId = (await command(gm, "scene:switch", { sceneId: "scene-map" })).payload.sessionSceneId;
		const initial = await pc1.waitFor((m) => m.type === "scene-doc:snapshot");
		const additions = {
			walls: { c: [100, 0, 100, 500], door: "secret", ds: "locked" },
			lights: { x: 100, y: 200, bright: 20, hidden: true },
			regions: { shapes: [{ type: "rect", x: 1, y: 2, width: 3, height: 4 }] },
			ambientSounds: { x: 10, y: 20, radius: 15, assetId: "rain", hidden: true },
		};
		const ids: Record<string, string> = {};
		for (const [collection, doc] of Object.entries(additions)) {
			const create = (ws: TestWebSocket) =>
				command(ws, "scene-doc:create", { sceneId, collection, docs: [doc] });
			expect((await create(pc1)).payload.code).toBe("SCENE_DOC_FORBIDDEN");
			const added = await create(gm);
			expect(added.type).toBe("command:accepted");
			ids[collection] = added.payload.ids[0];
			for (const type of ["scene-doc:update", "scene-doc:delete"]) {
				expect((await command(pc1, type, {
					sceneId, collection, docs: [{ id: ids[collection] }],
				})).payload.code).toBe("SCENE_DOC_FORBIDDEN");
			}
		}
		const isWallEvent = (m: any) => m.payload?.collection === "walls";
		const created = (ws: TestWebSocket) =>
			ws.waitFor((m) => m.type === "scene-doc:created" && isWallEvent(m));
		expect((await created(gm)).payload.docs[0]).toMatchObject({ door: "secret", ds: "locked" });
		expect((await created(pc1)).payload.docs[0]).toMatchObject({ door: "none", ds: "closed", move: "normal" });
		expect((await command(gm, "scene-doc:update", {
			sceneId, collection: "walls", docs: [{ id: ids.walls, ds: "open" }],
		})).type).toBe("command:accepted");
		const updated = await pc1.waitFor((m) => m.type === "scene-doc:updated" && isWallEvent(m));
		expect(updated.payload.docs[0]).toMatchObject({
			door: "none", ds: "closed", move: "none", sight: "none", light: "none", sound: "none",
		});

		await command(gm, "scene:switch", { sceneId: "scene-map" });
		const switched = (await pc1.waitFor(
			(m) => m.type === "scene-doc:snapshot" && m.eventId > initial.eventId,
		)).payload.docs;
		expect(switched.walls[0]).toMatchObject({ door: "none", ds: "closed", move: "none" });
		expect(switched.lights).toEqual([]);
		expect(switched.ambientSounds).toEqual([]);

		const fresh = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const reconnected = (await fresh.waitFor((m) => m.type === "snapshot")).payload.sceneDocs.docs;
		expect(reconnected.walls).toEqual(switched.walls);
		expect(reconnected.lights).toEqual([]);
		expect(reconnected.ambientSounds).toEqual([]);
		const replay = await connectWs(`${wsUrl()}?lastEventId=${initial.eventId}`, ctx.playerTokens.get("pc1")!);
		const replayed = await replay.waitFor((m) => m.type === "scene-doc:snapshot" && m.replayed);
		expect(replayed.payload.docs.walls).toEqual(switched.walls);
		expect(replay.messages.some((m) => m.type === "scene-doc:created" && isWallEvent(m) && m.replayed)).toBe(true);
		for (const ws of [pc1, pc2, ob, replay]) {
			const sceneEvents = ws.messages.filter((m) => m.type?.startsWith("scene-doc:"));
			expect(sceneEvents.some((m) => JSON.stringify(m.payload).includes(ids.lights!))).toBe(false);
			expect(sceneEvents.some((m) => JSON.stringify(m.payload).includes(ids.ambientSounds!))).toBe(false);
			expect(sceneEvents.some((m) => JSON.stringify(m.payload).includes('"secret"'))).toBe(false);
		}
		await closeAll(replay, fresh, gm, pc1, pc2, ob);
	});

	test("玩家提交的整批移动都按 token 中心校验，门状态由服务端裁决", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const sceneId = (await command(gm, "scene-map:create", { name: "门碰撞" })).payload.sessionSceneId;
		const create = (collection: string, docs: Record<string, unknown>[]) =>
			command(gm, "scene-doc:create", { sceneId, collection, docs });
		const [blocked, free] = (await create("tokens", [
			{ x: 50, y: 100, characterId: "char-pc1" },
			{ x: 50, y: 350, characterId: "char-pc1" },
		])).payload.ids as [string, string];
		const [door, secret, oneWay] = (await create("walls", [
			{ c: [200, 140, 200, 160], door: "door" },
			{ c: [300, 0, 300, 100], door: "secret" },
			{ c: [200, 390, 200, 410], direction: "left" },
		])).payload.ids as [string, string, string];
		const move = (ws: TestWebSocket, docs: Record<string, unknown>[]) =>
			command(ws, "scene-doc:update", { sceneId, collection: "tokens", docs });
		const toggle = (ws: TestWebSocket, wallId: string, action?: string) =>
			command(ws, "door:toggle", { sceneId, wallId, action });

		const rejected = await move(pc1, [{ id: free, x: 250 }, { id: blocked, x: 250 }]);
		expect(rejected.payload.code).toBe("TOKEN_MOVEMENT_BLOCKED");
		expect(JSON.stringify(rejected.payload)).not.toContain(door);
		const read = () => ctx.container.mapsRepoFactory(ctx.container.db)
			.listDocs({ kind: "session", id: sceneId }, "tokens");
		expect((await read()).map((doc) => doc.data.x)).toEqual([50, 50]);
		expect((await move(gm, [{ id: blocked, x: 250 }])).type).toBe("command:accepted");
		expect((await move(gm, [{ id: blocked, x: 50 }])).type).toBe("command:accepted");

		expect((await move(pc1, [{ id: free, x: 250 }])).type).toBe("command:accepted");
		expect((await move(pc1, [{ id: free, x: 50 }])).payload.code).toBe("TOKEN_MOVEMENT_BLOCKED");
		expect(await toggle(pc1, oneWay)).toMatchObject({ payload: { code: "SCENE_DOC_NOT_FOUND" } });
		expect((await toggle(pc1, door)).payload.ds).toBe("open");
		const event = await pc1.waitFor((m) => m.type === "scene-doc:updated" && m.payload.docs?.[0]?.id === door);
		expect(event.payload.docs[0].ds).toBe("open");
		expect((await move(pc1, [{ id: blocked, x: 250 }])).type).toBe("command:accepted");
		expect((await toggle(pc1, door)).payload.ds).toBe("closed");
		expect((await toggle(gm, door, "lock")).payload.ds).toBe("locked");
		expect((await move(pc1, [{ id: blocked, x: 50 }])).payload.code).toBe("TOKEN_MOVEMENT_BLOCKED");
		expect((await toggle(pc1, door)).payload.code).toBe("DOOR_LOCKED");
		expect((await toggle(pc1, door, "unlock")).payload.code).toBe("SCENE_DOC_FORBIDDEN");
		expect((await toggle(gm, door, "unlock")).payload.ds).toBe("closed");
		expect((await toggle(ob, door)).payload.code).toBe("SCENE_DOC_FORBIDDEN");

		const missing = await toggle(pc1, "missing");
		expect(missing.payload.code).toBe("SCENE_DOC_NOT_FOUND");
		expect((await toggle(pc1, secret)).payload).toEqual(missing.payload);
		expect((await toggle(gm, secret)).payload.ds).toBe("open");
		await command(gm, "scene:switch", { sceneId: "scene-map" });
		expect((await toggle(pc1, door)).payload.code).toBe("SCENE_DOC_FORBIDDEN");
		await closeAll(gm, pc1, pc2, ob);
	});

	test("token：GM 全权，hidden 只发 GM，显隐切换对玩家表现为 created/deleted", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const created = await command(gm, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [
				{ x: 100, y: 100, name: "调查员一号", characterId: "char-pc1" },
				{ x: 300, y: 100, name: "调查员二号", characterId: "char-pc2" },
				{ x: 500, y: 100, name: "守卫", hidden: true },
			],
		});
		expect(created.type).toBe("command:accepted");
		const [pc1Token, pc2Token, hiddenToken] = created.payload.ids as string[];

		const visibleEvent = await pc1.waitFor(
			(m) => m.type === "scene-doc:created" && m.payload.collection === "tokens",
		);
		expect(visibleEvent.payload.docs).toHaveLength(2);
		expect(visibleEvent.payload.docs.every((d: any) => d.hidden === false)).toBe(true);
		const gmEvent = await gm.waitFor(
			(m) =>
				m.type === "scene-doc:created" &&
				m.payload.docs.some((d: any) => d.id === hiddenToken),
		);
		expect(gmEvent.payload.docs).toHaveLength(1);
		// 玩家绝不会收到隐藏 token
		for (const ws of [pc1, pc2, ob]) {
			expect(
				ws.messages.some(
					(m) =>
						m.type?.startsWith("scene-doc:") &&
						JSON.stringify(m.payload).includes(hiddenToken!),
				),
			).toBe(false);
		}
		// PC token 自动关联
		expect(gmEvent.payload.docs[0].linked).toBe(false);
		const linked = visibleEvent.payload.docs.find((d: any) => d.id === pc1Token);
		expect(linked.linked).toBe(true);

		// 揭示：玩家收到 created；GM 收到 updated
		await command(gm, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: hiddenToken, hidden: false }],
		});
		const revealed = await pc1.waitFor(
			(m) =>
				m.type === "scene-doc:created" &&
				m.payload.docs.some((d: any) => d.id === hiddenToken),
		);
		expect(revealed.payload.docs[0].name).toBe("守卫");
		// 再隐藏：玩家收到 deleted
		await command(gm, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: hiddenToken, hidden: true }],
		});
		const concealed = await pc1.waitFor(
			(m) =>
				m.type === "scene-doc:deleted" && m.payload.ids.includes(hiddenToken),
		);
		expect(concealed.payload.collection).toBe("tokens");

		// 新连接的快照也不含隐藏 token
		const fresh = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const snapshot = await fresh.waitFor((m) => m.type === "snapshot");
		const ids = snapshot.payload.sceneDocs.docs.tokens.map((d: any) => d.id);
		expect(ids).toContain(pc1Token);
		expect(ids).not.toContain(hiddenToken);
		expect(snapshot.payload.currentScene.kind).toBe("map");
		await closeWs(fresh);

		// 权限：自己的 token 可移动，别人的不行，不能改 hidden/name
		const move = await command(pc1, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: pc1Token, x: 200, y: 100, rotation: 90 }],
		});
		expect(move.type).toBe("command:accepted");
		const moved = await pc2.waitFor(
			(m) => m.type === "scene-doc:updated" && m.payload.docs[0]?.id === pc1Token,
		);
		expect(moved.payload.docs[0].x).toBe(200);

		const foreign = await command(pc1, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: pc2Token, x: 0, y: 0 }],
		});
		expect(foreign.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		const rename = await command(pc1, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: pc1Token, name: "改名", hidden: true }],
		});
		expect(rename.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		const outside = await command(pc1, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: pc1Token, x: 99999, y: 0 }],
		});
		expect(outside.payload.code).toBe("SCENE_DOC_OUT_OF_BOUNDS");
		const create = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ x: 1, y: 1 }],
		});
		expect(create.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		// OB 不能移动任何 token
		const obMove = await command(ob, "scene-doc:update", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: pc1Token, x: 1, y: 1 }],
		});
		expect(obMove.type).toBe("command:rejected");
		// 玩家不能删除他人 token、不能碰 tiles
		const del = await command(pc1, "scene-doc:delete", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: pc1Token }],
		});
		expect(del.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		const tile = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tiles",
			docs: [{ x: 0, y: 0, width: 100, height: 100, img: "asset" }],
		});
		expect(tile.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		await closeAll(gm, pc1, pc2, ob);
	});

	test("模板与绘图：玩家只能管理自己的；绘图受团设置控制", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const created = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "templates",
			docs: [{ shape: "circle", x: 400, y: 400, distance: 20 }],
		});
		expect(created.type).toBe("command:accepted");
		const templateId = created.payload.ids[0];
		const foreign = await command(pc2, "scene-doc:delete", {
			sceneId: sessionSceneId,
			collection: "templates",
			docs: [{ id: templateId }],
		});
		expect(foreign.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		const own = await command(pc1, "scene-doc:delete", {
			sceneId: sessionSceneId,
			collection: "templates",
			docs: [{ id: templateId }],
		});
		expect(own.type).toBe("command:accepted");

		const drawing = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "drawings",
			docs: [{ type: "freehand", points: [0, 0, 10, 10, 20, 5] }],
		});
		expect(drawing.type).toBe("command:accepted");

		// 关闭玩家绘图
		await ctx.container.db
			.update(sessions)
			.set({ allowPlayerDrawings: 0 })
			.where(eq(sessions.id, ctx.sessionId));
		const blocked = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "drawings",
			docs: [{ type: "freehand", points: [0, 0, 10, 10] }],
		});
		expect(blocked.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		await ctx.container.db
			.update(sessions)
			.set({ allowPlayerDrawings: 1 })
			.where(eq(sessions.id, ctx.sessionId));

		// 非法数据被 zod 拒绝，GM 才能写 notes / fog
		const invalid = await command(gm, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "templates",
			docs: [{ shape: "triangle", x: 0, y: 0, distance: 5 }],
		});
		expect(invalid.payload.code).toBe("VALIDATION_FAILED");
		const note = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "notes",
			docs: [{ x: 1, y: 1, label: "线索" }],
		});
		expect(note.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		const fog = await command(gm, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "fogReveals",
			docs: [{ mode: "reveal", polygon: [0, 0, 100, 0, 100, 100] }],
		});
		expect(fog.type).toBe("command:accepted");
		await closeAll(gm, pc1, pc2, ob);
	});

	test("怪物 token：生成独立团内实例，删除 token 时一并移除", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const created = await command(gm, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [
				{ x: 700, y: 700, spawn: { characterId: "npc-goblin" } },
				{ x: 800, y: 700, spawn: { characterId: "npc-goblin" } },
			],
		});
		expect(created.type).toBe("command:accepted");
		const [a, b] = created.payload.ids as string[];
		const rows = await ctx.container.db
			.select()
			.from(sceneTokens)
			.where(eq(sceneTokens.sessionSceneId, sessionSceneId));
		const tokenA = rows.find((row) => row.id === a)!;
		const dataA = JSON.parse(tokenA.dataJson);
		expect(dataA.linked).toBe(false);
		expect(dataA.name).toBe("地精");
		const dataB = JSON.parse(rows.find((row) => row.id === b)!.dataJson);
		expect(dataB.characterId).not.toBe(dataA.characterId);
		expect(dataA.characterId).not.toBe("npc-goblin");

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
		const [instanceCharacter] = await ctx.container.db
			.select()
			.from(characters)
			.where(eq(characters.id, dataA.characterId));
		expect(instanceCharacter?.originType).toBe("token-instance");
		expect(instanceCharacter?.originRefId).toBe("npc-goblin");

		// 玩家不能放置怪物
		const forbidden = await command(pc1, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ x: 1, y: 1, spawn: { characterId: "npc-goblin" } }],
		});
		expect(forbidden.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		// 非 NPC 不可作为原型
		const bad = await command(gm, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ x: 1, y: 1, spawn: { characterId: "char-pc1" } }],
		});
		expect(bad.payload.code).toBe("TOKEN_SPAWN_INVALID");

		await command(gm, "scene-doc:delete", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ id: a }],
		});
		const remaining = await ctx.container.db
			.select()
			.from(sessionCharacters)
			.where(
				and(
					eq(sessionCharacters.sessionId, ctx.sessionId),
					eq(sessionCharacters.tokenInstance, 1),
					isNull(sessionCharacters.deletedAt),
				),
			);
		expect(remaining.map((row) => row.characterId)).toEqual([dataB.characterId]);
		await closeAll(gm, pc1, pc2, ob);
	});

	test("原型 token：角色卡保存默认值，放置怪物时套用，实例不进入人物库", async () => {
		const patched = await ctx.app.handle(
			new Request("http://localhost/api/v1/gm/characters/npc-goblin", {
				method: "PATCH",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${ctx.gmToken}`,
				},
				body: JSON.stringify({
					prototypeToken: {
						width: 2,
						height: 2,
						disposition: "hostile",
						displayName: "always",
						bars: ["hp"],
						light: { bright: 5, dim: 15, color: "#ffc36a", animation: { type: "torch" } },
					},
				}),
			}),
		);
		expect(patched.status).toBe(200);
		const dto = (await patched.json()) as { prototypeTokenJson: string };
		expect(JSON.parse(dto.prototypeTokenJson).disposition).toBe("hostile");

		const gm = await connectWs(wsUrl(), ctx.gmToken);
		await gm.waitFor((m) => m.type === "snapshot");
		const created = await command(gm, "scene-doc:create", {
			sceneId: sessionSceneId,
			collection: "tokens",
			docs: [{ x: 900, y: 900, spawn: { characterId: "npc-goblin" }, name: "首领" }],
		});
		const [id] = created.payload.ids as string[];
		const [row] = await ctx.container.db
			.select()
			.from(sceneTokens)
			.where(eq(sceneTokens.id, id!));
		expect(JSON.parse(row!.dataJson)).toMatchObject({
			width: 2,
			height: 2,
			disposition: "hostile",
			displayName: "always",
			bars: ["hp"],
			light: { bright: 5, dim: 15, color: "#ffc36a", animation: { type: "torch" } },
			name: "首领",
		});
		const library = await ctx.app.handle(
			new Request("http://localhost/api/v1/gm/characters?limit=100", {
				headers: { Authorization: `Bearer ${ctx.gmToken}` },
			}),
		);
		const body = (await library.json()) as { items: Array<{ originType: string | null }> };
		expect(body.items.some((item) => item.originType === "token-instance")).toBe(false);
		const other = await ctx.app.handle(
			new Request("http://localhost/api/v1/gm/characters/npc-goblin", {
				method: "PATCH",
				headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.playerTokens.get("pc1")!}` },
				body: JSON.stringify({ prototypeToken: null }),
			}),
		);
		expect([401, 403, 404]).toContain(other.status);
		await closeWs(gm);
	});

	test("团内修改不回写模组模板", async () => {
		const templateDocs = await ctx.app.handle(
			new Request("http://localhost/api/v1/gm/scenes/scene-map/docs", {
				headers: { Authorization: `Bearer ${ctx.gmToken}` },
			}),
		);
		expect(templateDocs.status).toBe(200);
		const body = (await templateDocs.json()) as {
			docs: Record<string, unknown[]>;
		};
		expect(body.docs.tokens).toHaveLength(0);
		expect(body.docs.drawings).toHaveLength(0);
	});

	test("团内新建地图与配置修改", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const created = await command(gm, "scene-map:create", {
			name: "临时战场",
			map: { ...MAP_CONFIG, grid: { ...MAP_CONFIG.grid, type: "hex-rows-odd" } },
		});
		expect(created.type).toBe("command:accepted");
		const id = created.payload.sessionSceneId;
		const changed = await pc1.waitFor(
			(m) => m.type === "scene:changed" && m.payload.sessionSceneId === id,
		);
		expect(changed.payload.kind).toBe("map");
		expect(changed.payload.map.grid.type).toBe("hex-rows-odd");
		const updated = await command(gm, "scene-map:update", {
			sceneId: id,
			map: { ...MAP_CONFIG, grid: { ...MAP_CONFIG.grid, size: 150 } },
		});
		expect(updated.type).toBe("command:accepted");
		const event = await pc2.waitFor((m) => m.type === "scene:map-updated");
		expect(event.payload.map.grid.size).toBe(150);
		const denied = await command(pc1, "scene-map:update", {
			sceneId: id,
			map: MAP_CONFIG,
		});
		expect(denied.type).toBe("command:rejected");
		// 回到模板实例
		await command(gm, "scene:switch", { sessionSceneId });
		await closeAll(gm, pc1, pc2, ob);
		void gmUserIdRef;
	});

	test("临时通道：转发给他人、不回显、OB 受限、可由团设置关闭光标", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		const cursor = {
			type: "map:cursor",
			sceneId: sessionSceneId,
			position: { x: 10, y: 20 },
		};
		pc1.send(JSON.stringify(cursor));
		const seen = await pc2.waitFor((m) => m.type === "map:cursor");
		expect(seen.payload.message.position).toEqual({ x: 10, y: 20 });
		expect(seen.payload.from.isGm).toBe(false);
		await gm.waitFor((m) => m.type === "map:cursor");
		expect(pc1.messages.some((m) => m.type === "map:cursor")).toBe(false);

		// ping 可由 OB 发出；标尺只有 GM 与 PC 席位
		ob.send(
			JSON.stringify({
				type: "map:ping",
				sceneId: sessionSceneId,
				position: { x: 1, y: 1 },
			}),
		);
		await gm.waitFor((m) => m.type === "map:ping");
		ob.send(
			JSON.stringify({
				type: "map:ruler",
				sceneId: sessionSceneId,
				waypoints: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
			}),
		);
		pc2.send(
			JSON.stringify({
				type: "map:ruler",
				sceneId: sessionSceneId,
				waypoints: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
			}),
		);
		const ruler = await gm.waitFor((m) => m.type === "map:ruler");
		expect(ruler.payload.from.holderKey.startsWith("user:")).toBe(true);
		expect(gm.messages.filter((m) => m.type === "map:ruler")).toHaveLength(1);

		// GM 隐藏 token 的拖动预览只发给 GM
		gm.send(
			JSON.stringify({
				type: "map:drag-preview",
				sceneId: sessionSceneId,
				tokenId: "t",
				position: { x: 5, y: 5 },
				gmOnly: true,
			}),
		);
		await Bun.sleep(80);
		expect(pc1.messages.some((m) => m.type === "map:drag-preview")).toBe(false);
		gm.send(
			JSON.stringify({
				type: "map:drag-preview",
				sceneId: sessionSceneId,
				tokenId: "t",
				position: { x: 6, y: 6 },
			}),
		);
		await pc1.waitFor((m) => m.type === "map:drag-preview");

		// 关闭共享光标后不再转发
		await ctx.container.db
			.update(sessions)
			.set({ shareCursors: 0 })
			.where(eq(sessions.id, ctx.sessionId));
		await Bun.sleep(3100);
		const before = gm.messages.filter((m) => m.type === "map:cursor").length;
		pc1.send(JSON.stringify({ ...cursor, position: { x: 99, y: 99 } }));
		await Bun.sleep(100);
		expect(gm.messages.filter((m) => m.type === "map:cursor").length).toBe(before);
		await closeAll(gm, pc1, pc2, ob);
	}, 15000);
});
