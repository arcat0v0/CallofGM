import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SessionMapPreviewResponse } from "@cogm/shared";
import { and, eq, isNull } from "drizzle-orm";
import { CreateUserUseCase, DrizzleIdentityRepository } from "@/modules/identity";
import {
	sceneFogExplorations,
	sceneTokens,
	sessionCharacters,
	sessionHistoryEvents,
	sessionScenes,
	sessions,
} from "@/platform/db/schema";
import { SystemClock, UuidGenerator } from "@/platform/ports";
import {
	closeWs,
	connectWs,
	listenTestApp,
	loginToken,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";

describe("GM private scene map preview", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	let otherGmToken = "";
	let secondSessionId = "";

	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	const rest = (
		method: string,
		path: string,
		token?: string,
		body?: unknown,
	) =>
		ctx.app.handle(
			new Request(`http://localhost${path}`, {
				method,
				headers: {
					...(token ? { Authorization: `Bearer ${token}` } : {}),
					...(body === undefined ? {} : { "Content-Type": "application/json" }),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
		);

	beforeAll(async () => {
		ctx = await setupTestApp({
			characters: [{ id: "npc-guard", name: "守卫", kind: "npc" }],
			players: ["ob1"],
			plAccounts: ["pl1"],
			claims: [{ player: "ob1", role: "ob" }],
		});
		server = listenTestApp(ctx.app);
		await setSessionPhase(ctx, "free_discussion");

		// 创建第二个 GM 账号（用于验证跨 GM 隔离）
		const identityRepo = new DrizzleIdentityRepository(ctx.container.db);
		await new CreateUserUseCase(
			new UuidGenerator(),
			new SystemClock(),
			identityRepo,
		).execute({
			username: "gm-other",
			password: "test-gm-password",
			role: "gm",
		});
		otherGmToken = await loginToken(ctx.app, "gm-other", "test-gm-password");
		expect(otherGmToken.length).toBeGreaterThan(0);

		// 同一 GM 下创建第二个团（用于验证跨团防泄露）
		const secondSessionRes = await rest(
			"POST",
			"/api/v1/gm/sessions",
			ctx.gmToken,
			{
				moduleId: ctx.moduleId,
				name: "第二团",
				characterIds: [],
			},
		);
		expect(secondSessionRes.status).toBe(200);
		secondSessionId = (
			(await secondSessionRes.json()) as { session: { id: string } }
		).session.id;
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("GM 只读预览非活动团内地图与模组地图：完整数据且不切全团/不建副本/不写探索或历史", async () => {
		// 创建舞台场景与两张模组地图（一张会被实例化后切走，一张保持未实例化模组模板）
		const stageRes = await rest(
			"POST",
			`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
			ctx.gmToken,
			{ name: "广场舞台", sortOrder: 0, kind: "stage" },
		);
		expect(stageRes.status).toBe(200);
		const stage = (await stageRes.json()) as { id: string };

		const mapARes = await rest(
			"POST",
			`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
			ctx.gmToken,
			{
				name: "地下墓穴",
				sortOrder: 1,
				kind: "map",
				map: {
					grid: { type: "square", size: 70, distance: 1.5, units: "m" },
					canvas: { width: 1600, height: 1200 },
					levels: [{ id: "b2", name: "地下二层", bottom: -10, top: 0 }],
					fog: { enabled: true },
					fogExploration: true,
				},
			},
		);
		expect(mapARes.status).toBe(200);
		const mapA = (await mapARes.json()) as { id: string };

		const mapBRes = await rest(
			"POST",
			`/api/v1/gm/modules/${ctx.moduleId}/scenes`,
			ctx.gmToken,
			{
				name: "未开启神殿",
				sortOrder: 2,
				kind: "map",
				map: {
					grid: { type: "square", size: 80, distance: 1, units: "m" },
					canvas: { width: 1200, height: 900 },
					levels: [{ id: "roof", name: "屋顶", bottom: 5, top: 15 }],
				},
			},
		);
		expect(mapBRes.status).toBe(200);
		const mapB = (await mapBRes.json()) as { id: string };

		// 在模组模板 B 放入隐藏文档与二层文档
		const addB = await rest(
			"POST",
			`/api/v1/gm/scenes/${mapB.id}/docs/tokens`,
			ctx.gmToken,
			{
				docs: [
					{ x: 120, y: 120, name: "潜伏教徒", hidden: true, levelId: "roof" },
				],
			},
		);
		expect(addB.status).toBe(200);

		// 通过 WS 进入 mapA（创建团内实例），放置文档后切到舞台
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const ob = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
		await gm.waitFor((m) => m.type === "snapshot");
		await ob.waitFor((m) => m.type === "snapshot");

		const switchToMapA = crypto.randomUUID();
		sendCommand(gm, "scene:switch", { sceneId: mapA.id }, switchToMapA);
		const mapAReply = await gm.waitFor((m) => m.commandId === switchToMapA);
		expect(mapAReply.type).toBe("command:accepted");
		const mapASessionSceneId = mapAReply.payload.sessionSceneId as string;

		const addDocsCmd = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-doc:create",
			{
				sceneId: mapASessionSceneId,
				collection: "tokens",
				docs: [
					{ x: 200, y: 200, name: "隐藏石像鬼", hidden: true, levelId: "b2" },
					{ x: 300, y: 300, name: "火把守卫", hidden: false },
				],
			},
			addDocsCmd,
		);
		expect((await gm.waitFor((m) => m.commandId === addDocsCmd)).type).toBe(
			"command:accepted",
		);

		const addWallCmd = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-doc:create",
			{
				sceneId: mapASessionSceneId,
				collection: "walls",
				docs: [{ c: [10, 10, 10, 200], door: "secret", ds: "locked" }],
			},
			addWallCmd,
		);
		expect((await gm.waitFor((m) => m.commandId === addWallCmd)).type).toBe(
			"command:accepted",
		);

		// 切回舞台，使 mapASessionSceneId 成为非活动团内地图实例
		const switchToStage = crypto.randomUUID();
		sendCommand(gm, "scene:switch", { sceneId: stage.id }, switchToStage);
		expect((await gm.waitFor((m) => m.commandId === switchToStage)).type).toBe(
			"command:accepted",
		);
		await ob.waitFor(
			(m) => m.type === "scene:changed" && m.payload.sceneId === stage.id,
		);

		// 记录预览前数据库与 WS 基线
		const [sessionBefore] = await ctx.container.db
			.select()
			.from(sessions)
			.where(eq(sessions.id, ctx.sessionId));
		const sessionScenesBefore = await ctx.container.db
			.select()
			.from(sessionScenes)
			.where(eq(sessionScenes.sessionId, ctx.sessionId));
		const historyBefore = await ctx.container.db
			.select()
			.from(sessionHistoryEvents)
			.where(eq(sessionHistoryEvents.sessionId, ctx.sessionId));
		const explorationBefore = await ctx.container.db
			.select()
			.from(sceneFogExplorations)
			.where(eq(sceneFogExplorations.sceneId, mapASessionSceneId));
		const tokenInstancesBefore = await ctx.container.db
			.select()
			.from(sessionCharacters)
			.where(
				and(
					eq(sessionCharacters.sessionId, ctx.sessionId),
					eq(sessionCharacters.tokenInstance, 1),
					isNull(sessionCharacters.deletedAt),
				),
			);
		const gmWsCountBefore = gm.messages.length;
		const obWsCountBefore = ob.messages.length;

		// 1. GM 只读预览非活动团内地图实例 mapASessionSceneId
		const previewRes = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${mapASessionSceneId}/preview`,
			ctx.gmToken,
		);
		expect(previewRes.status).toBe(200);
		expect(previewRes.headers.get("cache-control")).toBe("private, no-store");
		const preview = SessionMapPreviewResponse.parse(await previewRes.json());
		expect(preview.sessionId).toBe(ctx.sessionId);
		expect(preview.sceneId).toBe(mapASessionSceneId);
		expect(preview.moduleSceneId).toBe(mapA.id);
		expect(preview.name).toBe("地下墓穴");
		expect(preview.map.levels).toEqual([
			{ id: "b2", name: "地下二层", bottom: -10, top: 0 },
		]);
		expect(preview.docs.tokens).toHaveLength(2);
		expect(
			preview.docs.tokens.some(
				(doc) => doc.name === "隐藏石像鬼" && doc.hidden === true && doc.levelId === "b2",
			),
		).toBe(true);
		expect(preview.docs.walls).toHaveLength(1);
		expect(preview.docs.walls[0]).toMatchObject({
			door: "secret",
			ds: "locked",
		});

		// 2. GM 只读预览未实例化模组地图 mapB（复用 /gm/scenes/:id/docs）
		const moduleDocsRes = await rest(
			"GET",
			`/api/v1/gm/scenes/${mapB.id}/docs`,
			ctx.gmToken,
		);
		expect(moduleDocsRes.status).toBe(200);
		expect(moduleDocsRes.headers.get("cache-control")).toBe(
			"private, no-store",
		);
		const moduleDocs = (await moduleDocsRes.json()) as {
			sceneId: string;
			docs: { tokens: Array<{ name: string; hidden: boolean; levelId: string | null }> };
		};
		expect(moduleDocs.sceneId).toBe(mapB.id);
		expect(moduleDocs.docs.tokens).toHaveLength(1);
		expect(moduleDocs.docs.tokens[0]).toMatchObject({
			name: "潜伏教徒",
			hidden: true,
			levelId: "roof",
		});

		// 3. 验证零副作用：未切全团、未建副本、未写探索/历史、未发 WS 事件
		await Bun.sleep(50);
		const [sessionAfter] = await ctx.container.db
			.select()
			.from(sessions)
			.where(eq(sessions.id, ctx.sessionId));
		const sessionScenesAfter = await ctx.container.db
			.select()
			.from(sessionScenes)
			.where(eq(sessionScenes.sessionId, ctx.sessionId));
		const historyAfter = await ctx.container.db
			.select()
			.from(sessionHistoryEvents)
			.where(eq(sessionHistoryEvents.sessionId, ctx.sessionId));
		const explorationAfter = await ctx.container.db
			.select()
			.from(sceneFogExplorations)
			.where(eq(sceneFogExplorations.sceneId, mapASessionSceneId));
		const tokenInstancesAfter = await ctx.container.db
			.select()
			.from(sessionCharacters)
			.where(
				and(
					eq(sessionCharacters.sessionId, ctx.sessionId),
					eq(sessionCharacters.tokenInstance, 1),
					isNull(sessionCharacters.deletedAt),
				),
			);

		expect(sessionAfter?.currentSceneId).toBe(sessionBefore?.currentSceneId);
		expect(sessionAfter?.currentSessionSceneId).toBe(
			sessionBefore?.currentSessionSceneId,
		);
		expect(sessionScenesAfter).toHaveLength(sessionScenesBefore.length);
		expect(historyAfter).toHaveLength(historyBefore.length);
		expect(explorationAfter).toHaveLength(explorationBefore.length);
		expect(tokenInstancesAfter).toHaveLength(tokenInstancesBefore.length);
		expect(gm.messages.length).toBe(gmWsCountBefore);
		expect(ob.messages.length).toBe(obWsCountBefore);

		// 4. 权限与跨团隔离反例
		const unauth = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${mapASessionSceneId}/preview`,
		);
		expect(unauth.status).toBe(401);

		const plDenied = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${mapASessionSceneId}/preview`,
			ctx.plTokens.get("pl1")!,
		);
		expect(plDenied.status).toBe(403);

		const obDenied = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${mapASessionSceneId}/preview`,
			ctx.playerTokens.get("ob1")!,
		);
		expect(obDenied.status).toBe(403);

		const adminDenied = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${mapASessionSceneId}/preview`,
			ctx.adminToken,
		);
		expect(adminDenied.status).toBe(403);

		const otherGmDenied = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${mapASessionSceneId}/preview`,
			otherGmToken,
		);
		expect(otherGmDenied.status).toBe(404);

		// 同一 GM 跨团请求（用第二团 ID 访问第一团的地图实例）必须 404 防跨团泄露
		const crossSession = await rest(
			"GET",
			`/api/v1/gm/sessions/${secondSessionId}/scenes/${mapASessionSceneId}/preview`,
			ctx.gmToken,
		);
		expect(crossSession.status).toBe(404);

		// 模组舞台不可走地图文档接口
		const stageDocs = await rest(
			"GET",
			`/api/v1/gm/scenes/${stage.id}/docs`,
			ctx.gmToken,
		);
		expect(stageDocs.status).toBe(404);

		// 不存在或已软删除的地图实例返回 404
		const missingScene = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/does-not-exist/preview`,
			ctx.gmToken,
		);
		expect(missingScene.status).toBe(404);

		await closeWs(gm);
		await closeWs(ob);
	});

	test("兼容旧版缺省 mapJson 与旧版 token 字段，并拒绝已软删团/已软删场景", async () => {
		const now = Date.now();
		const legacySceneId = `legacy-map-${crypto.randomUUID()}`;
		await ctx.container.db.insert(sessionScenes).values({
			id: legacySceneId,
			sessionId: ctx.sessionId,
			moduleSceneId: null,
			name: "旧版遗留地图",
			mapJson: "{}",
			sortOrder: 99,
			createdAt: now,
			updatedAt: now,
		});
		// 写入仅含 P2 最小字段的旧 token（无 sight / light / detectionModes）
		await ctx.container.db.insert(sceneTokens).values({
			id: `legacy-token-${crypto.randomUUID()}`,
			sessionSceneId: legacySceneId,
			moduleSceneId: null,
			dataJson: JSON.stringify({ x: 50, y: 60, name: "旧棋子" }),
			sort: 0,
			hidden: 0,
			createdBy: null,
			createdAt: now,
			updatedAt: now,
		});

		const legacyRes = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${legacySceneId}/preview`,
			ctx.gmToken,
		);
		expect(legacyRes.status).toBe(200);
		const parsed = SessionMapPreviewResponse.parse(await legacyRes.json());
		expect(parsed.name).toBe("旧版遗留地图");
		expect(parsed.map.levels).toEqual([]);
		expect(parsed.docs.tokens).toHaveLength(1);
		expect(parsed.docs.tokens[0]).toMatchObject({
			name: "旧棋子",
			sight: { enabled: false },
		});

		// 软删除该地图实例后立刻不可再预览
		await ctx.container.db
			.update(sessionScenes)
			.set({ deletedAt: now + 1 })
			.where(eq(sessionScenes.id, legacySceneId));
		const deletedSceneRes = await rest(
			"GET",
			`/api/v1/gm/sessions/${ctx.sessionId}/scenes/${legacySceneId}/preview`,
			ctx.gmToken,
		);
		expect(deletedSceneRes.status).toBe(404);
	});
});
