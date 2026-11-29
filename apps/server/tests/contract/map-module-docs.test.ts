import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import { scenes, sessionCharacters } from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";

describe("Module map templates", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	const rest = (method: string, path: string, token: string, body?: unknown) =>
		ctx.app.handle(
			new Request(`http://localhost${path}`, {
				method,
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
		);

	beforeAll(async () => {
		ctx = await setupTestApp({
			characters: [{ id: "npc-orc", name: "兽人", kind: "npc" }],
			players: ["ob1"],
			claims: [{ player: "ob1", role: "ob" }],
		});
		server = listenTestApp(ctx.app);
		await setSessionPhase(ctx, "free_discussion");
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("通过模组场景 API 创建地图场景并预置文档，开团后复制为独立实例", async () => {
		const created = await rest(
			"POST",
			`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
			ctx.gmToken,
			{
				name: "洞穴",
				sortOrder: 5,
				kind: "map",
				map: {
					grid: { type: "hex-cols-odd", size: 90, distance: 1.5, units: "m" },
					canvas: { width: 2400, height: 1800 },
					levels: [{ id: "upper", name: "二楼", bottom: 5, top: 15 }],
				},
			},
		);
		expect(created.status).toBe(200);
		const scene = (await created.json()) as { id: string; kind: string; map: any };
		expect(scene.kind).toBe("map");
		expect(scene.map.grid.type).toBe("hex-cols-odd");

		const tokens = await rest(
			"POST",
			`/api/v1/gm/scenes/${scene.id}/docs/tokens`,
			ctx.gmToken,
			{
				docs: [
					{ x: 400, y: 400, characterId: "npc-orc", name: "兽人守卫", levelId: "upper" },
					{ x: 600, y: 400, name: "宝箱", hidden: true },
				],
			},
		);
		expect(tokens.status).toBe(200);
		const note = await rest(
			"POST",
			`/api/v1/gm/scenes/${scene.id}/docs/notes`,
			ctx.gmToken,
			{ docs: [{ x: 10, y: 10, label: "入口", icon: "door" }] },
		);
		expect(note.status).toBe(200);
		const noteId = ((await note.json()) as { docs: { id: string }[] }).docs[0]!.id;
		const additions = {
			walls: { c: [20, 0, 20, 60], levelId: "upper", door: "secret", ds: "locked" },
			lights: { x: 30, y: 40, bright: 10, hidden: true },
			regions: {
				shapes: [{ type: "ellipse", x: 60, y: 60, radiusX: 10, radiusY: 20 }],
				behaviors: [{ type: "trigger", events: ["enter"], action: { type: "showNote", noteId } }],
			},
			ambientSounds: { x: 50, y: 20, radius: 20, assetId: "rain", hidden: true },
		};
		const templateIds = new Map<string, string>();
		for (const [collection, doc] of Object.entries(additions)) {
			const response = await rest(
				"POST", `/api/v1/gm/scenes/${scene.id}/docs/${collection}`, ctx.gmToken, { docs: [doc] },
			);
			expect(response.status).toBe(200);
			templateIds.set(collection, ((await response.json()) as { docs: { id: string }[] }).docs[0]!.id);
		}

		// 非 GM 与未登录均不可访问
		const denied = await rest(
			"GET",
			`/api/v1/gm/scenes/${scene.id}/docs`,
			ctx.playerTokens.get("ob1")!,
		);
		expect([401, 403, 404]).toContain(denied.status);

		const gm = await connectWs(wsUrl(), ctx.gmToken);
		await gm.waitFor((m) => m.type === "snapshot");
		const commandId = crypto.randomUUID();
		sendCommand(gm, "scene:switch", { sceneId: scene.id }, commandId);
		const reply = await gm.waitFor((m) => m.commandId === commandId);
		expect(reply.type).toBe("command:accepted");
		const snapshot = await gm.waitFor((m) => m.type === "scene-doc:snapshot");
		const docs = snapshot.payload.docs;
		expect(docs.tokens).toHaveLength(2);
		expect(docs.notes).toHaveLength(1);
		for (const [collection, id] of templateIds) {
			expect(docs[collection]).toHaveLength(1);
			expect(docs[collection][0].id).not.toBe(id);
		}
		expect(docs.walls[0]).toMatchObject({ door: "secret", ds: "locked", levelId: "upper" });
		expect(docs.regions[0].behaviors[0].action).toEqual({ type: "showNote", noteId: docs.notes[0].id });
		const guard = docs.tokens.find((t: any) => t.name === "兽人守卫");
		// 预置怪物 token 复制时生成了团内实例（不再指向模组 NPC 本体）
		expect(guard.levelId).toBe("upper");
		const copy = await ctx.container.mapsRepoFactory(ctx.container.db)
			.findSessionScene(ctx.sessionId, reply.payload.sessionSceneId);
		expect(JSON.parse(copy!.mapJson).levels).toEqual(scene.map.levels);
		expect(guard.characterId).not.toBe("npc-orc");
		expect(guard.linked).toBe(false);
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
		expect(instances.map((row) => row.characterId)).toEqual([guard.characterId]);

		// 玩家（OB）快照看不到隐藏的宝箱
		const ob = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
		const obSnapshot = await ob.waitFor((m) => m.type === "snapshot");
		expect(obSnapshot.payload.sceneDocs.docs.tokens).toHaveLength(1);
		expect(obSnapshot.payload.sceneDocs.docs.walls[0]).toMatchObject({ door: "none", ds: "closed" });
		expect(obSnapshot.payload.sceneDocs.docs.lights).toEqual([]);
		expect(obSnapshot.payload.sceneDocs.docs.ambientSounds).toEqual([]);

		// 团内修改不回写模板
		const instanceSceneId = reply.payload.sessionSceneId;
		sendCommand(gm, "scene-doc:delete", {
			sceneId: instanceSceneId,
			collection: "tokens",
			docs: [{ id: guard.id }],
		});
		await gm.waitFor((m) => m.type === "scene-doc:deleted");
		const template = await rest("GET", `/api/v1/gm/scenes/${scene.id}/docs`, ctx.gmToken);
		const templateBody = (await template.json()) as { docs: { tokens: unknown[] } };
		expect(templateBody.docs.tokens).toHaveLength(2);
		await closeWs(gm);
		await closeWs(ob);
		void scenes;
	});
});
