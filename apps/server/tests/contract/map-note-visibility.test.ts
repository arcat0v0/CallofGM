import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { handouts, scenes } from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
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

describe("地图笔记：按情报发放范围对玩家可见", () => {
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
			],
			claims: [
				{ player: "pc1", role: "pc", characterId: "char-pc1" },
				{ player: "pc2", role: "pc", characterId: "char-pc2" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
		const db = ctx.container.db;
		await db.insert(scenes).values({
			id: "scene-map",
			moduleId: "module-test",
			name: "地下城",
			sortOrder: 1,
			bgAssetId: null,
			kind: "map",
			mapJson: JSON.stringify(MAP_CONFIG),
			createdAt: Date.now(),
			deletedAt: null,
		});
		await db.insert(handouts).values([
			{
				id: "handout-secret",
				moduleId: "module-test",
				title: "秘密线索",
				content: "只有目标能看",
				imageAssetId: null,
				createdAt: Date.now(),
			},
			{
				id: "handout-public",
				moduleId: "module-test",
				title: "公开线索",
				content: "大家都能看",
				imageAssetId: null,
				createdAt: Date.now(),
			},
		]);
		await setSessionPhase(ctx, "free_discussion");
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	async function command(
		ws: TestWebSocket,
		type: string,
		payload: unknown,
	): Promise<{ type: string; payload: Record<string, any> }> {
		const commandId = crypto.randomUUID();
		sendCommand(ws, type, payload, commandId);
		return ws.waitFor((m) => m.commandId === commandId);
	}

	async function open(token: string) {
		const ws = await connectWs(wsUrl(), token);
		const snapshot = await ws.waitFor((m) => m.type === "snapshot");
		return { ws, snapshot };
	}

	function noteIds(snapshot: { payload: Record<string, any> }): string[] {
		return (snapshot.payload.sceneDocs?.docs.notes ?? []).map(
			(doc: { id: string }) => doc.id,
		);
	}

	function sawNote(ws: TestWebSocket, id: string): boolean {
		return ws.messages.some(
			(m) =>
				m.type === "scene-doc:created" &&
				m.payload.collection === "notes" &&
				m.payload.docs.some((doc: { id: string }) => doc.id === id),
		);
	}

	test("笔记随发放范围显现，快照与实时事件一致，玩家永远拿不到未获授的笔记", async () => {
		const gm = (await open(ctx.gmToken)).ws;
		const sceneReply = await command(gm, "scene:switch", { sceneId: "scene-map" });
		const sceneId: string = sceneReply.payload.sessionSceneId;
		expect(sceneId).toBeTruthy();

		const pc1 = (await open(ctx.playerTokens.get("pc1")!)).ws;
		const pc2 = (await open(ctx.playerTokens.get("pc2")!)).ws;
		const ob = (await open(ctx.playerTokens.get("ob1")!)).ws;

		const created = await command(gm, "scene-doc:create", {
			sceneId,
			collection: "notes",
			docs: [
				{ x: 100, y: 100, label: "普通" },
				{ x: 200, y: 100, label: "秘密", handoutId: "handout-secret" },
				{ x: 300, y: 100, label: "公开", handoutId: "handout-public" },
				{ x: 400, y: 100, label: "隐藏", hidden: true },
			],
		});
		expect(created.type).toBe("command:accepted");
		const [plain, secret, publicNote, hidden] = created.payload.ids as string[];

		await pc1.waitFor((m) => m.type === "scene-doc:created" && m.payload.collection === "notes");
		await Bun.sleep(80);
		for (const ws of [pc1, pc2, ob]) {
			expect(sawNote(ws, plain!)).toBe(true);
			expect(sawNote(ws, secret!)).toBe(false);
			expect(sawNote(ws, publicNote!)).toBe(false);
			expect(sawNote(ws, hidden!)).toBe(false);
		}
		// GM 全部看得到
		expect(
			[plain, secret, publicNote, hidden].every((id) => sawNote(gm, id!)),
		).toBe(true);

		// 新连接的快照同样只含可见笔记
		const fresh1 = await open(ctx.playerTokens.get("pc1")!);
		expect(noteIds(fresh1.snapshot)).toEqual([plain!]);
		await closeWs(fresh1.ws);

		// 秘密发放给 pc1：只有 pc1 看到秘密笔记
		const grant = await command(gm, "handout:grant", {
			handoutId: "handout-secret",
			recipientCharacterIds: ["char-pc1"],
		});
		expect(grant.type).toBe("command:accepted");
		await pc1.waitFor(
			(m) =>
				m.type === "scene-doc:created" &&
				m.payload.docs.some((doc: { id: string }) => doc.id === secret),
		);
		await Bun.sleep(80);
		expect(sawNote(pc2, secret!)).toBe(false);
		expect(sawNote(ob, secret!)).toBe(false);

		const freshAfterGrant1 = await open(ctx.playerTokens.get("pc1")!);
		expect(noteIds(freshAfterGrant1.snapshot).sort()).toEqual([plain!, secret!].sort());
		await closeWs(freshAfterGrant1.ws);
		const freshAfterGrant2 = await open(ctx.playerTokens.get("pc2")!);
		expect(noteIds(freshAfterGrant2.snapshot)).toEqual([plain!]);
		await closeWs(freshAfterGrant2.ws);

		// 追加接收人：pc2 之后也能看到
		const grantId = grant.payload.grantId as string;
		await command(gm, "handout:append", {
			grantId,
			recipientCharacterIds: ["char-pc2"],
		});
		await pc2.waitFor(
			(m) =>
				m.type === "scene-doc:created" &&
				m.payload.docs.some((doc: { id: string }) => doc.id === secret),
		);
		expect(sawNote(ob, secret!)).toBe(false);

		// 公开发放：所有人（含 OB）都收到公开笔记
		await command(gm, "handout:grant", {
			handoutId: "handout-public",
			recipientCharacterIds: [],
		});
		await ob.waitFor(
			(m) =>
				m.type === "scene-doc:created" &&
				m.payload.docs.some((doc: { id: string }) => doc.id === publicNote),
		);
		const freshOb = await open(ctx.playerTokens.get("ob1")!);
		expect(noteIds(freshOb.snapshot).sort()).toEqual([plain!, publicNote!].sort());
		await closeWs(freshOb.ws);

		// 隐藏笔记任何时候都不会出现在玩家那里
		for (const ws of [pc1, pc2, ob]) {
			expect(
				ws.messages.some((m) => JSON.stringify(m.payload ?? {}).includes(hidden!)),
			).toBe(false);
		}

		// 玩家不能创建或修改笔记
		const forbidden = await command(pc1, "scene-doc:update", {
			sceneId,
			collection: "notes",
			docs: [{ id: plain, label: "篡改" }],
		});
		expect(forbidden.payload.code).toBe("SCENE_DOC_FORBIDDEN");

		await closeWs(gm);
		await closeWs(pc1);
		await closeWs(pc2);
		await closeWs(ob);
	}, 20000);

	test("拉视角只有 GM 能发，其余席位的 pull 被丢弃", async () => {
		const gm = (await open(ctx.gmToken)).ws;
		const pc1 = (await open(ctx.playerTokens.get("pc1")!)).ws;
		const sceneId = (await command(gm, "scene:switch", { sceneId: "scene-map" }))
			.payload.sessionSceneId as string;

		pc1.send(
			JSON.stringify({
				type: "map:ping",
				sceneId,
				position: { x: 10, y: 10 },
				style: "pull",
			}),
		);
		await Bun.sleep(100);
		expect(gm.messages.some((m) => m.type === "map:ping")).toBe(false);

		pc1.send(
			JSON.stringify({
				type: "map:ping",
				sceneId,
				position: { x: 10, y: 10 },
				style: "alert",
			}),
		);
		const alert = await gm.waitFor((m) => m.type === "map:ping");
		expect(alert.payload.message.style).toBe("alert");
		expect(alert.payload.from.color).toMatch(/^hsl\(/);

		gm.send(
			JSON.stringify({
				type: "map:ping",
				sceneId,
				position: { x: 50, y: 60 },
				style: "pull",
			}),
		);
		const pull = await pc1.waitFor(
			(m) => m.type === "map:ping" && m.payload.message.style === "pull",
		);
		expect(pull.payload.from.isGm).toBe(true);
		await closeWs(gm);
		await closeWs(pc1);
	});
});
