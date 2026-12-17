import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MAX_SHARED_TARGETS } from "@cogm/shared";
import { and, eq, isNull } from "drizzle-orm";
import { MapTempChannel } from "@/modules/maps";
import {
	sessionClaims,
	sessionHistoryEvents,
} from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";

describe("MapTempChannel shared targets unit guards", () => {
	test("fails closed without authorizeSharedTargets, enforces rate limit while allowing immediate clear, and clears on disconnect/revocation", async () => {
		const sent: Array<{ sessionId: string; except: string; message: any; gmOnly: boolean }> = [];
		let now = 1_000;
		const failClosed = new MapTempChannel(
			{
				broadcast: (sessionId, except, message, options) => {
					sent.push({ sessionId, except, message, gmOnly: options.gmOnly });
				},
			},
			{ shareCursors: async () => true },
			() => now,
		);
		const pcConn = {
			connectionId: "conn-pc1",
			sessionId: "sess-1",
			holderKey: "user:u1",
			displayName: "PC1",
			isGm: false,
			seatRole: "pc" as const,
		};
		expect(
			await failClosed.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["t1"],
			}),
		).toBe(false);
		expect(sent).toHaveLength(0);

		let allowAuth = true;
		let allowedIds = new Set(["t1", "t2"]);
		const channel = new MapTempChannel(
			{
				broadcast: (sessionId, except, message, options) => {
					sent.push({ sessionId, except, message, gmOnly: options.gmOnly });
				},
			},
			{
				shareCursors: async () => true,
				authorizeSharedTargets: async ({ tokenIds }) => ({
					allowed: allowAuth,
					publicTokenIds: tokenIds.filter((id) => allowedIds.has(id)),
				}),
			},
			() => now,
		);

		// 正常发送
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["t1", "hidden-guess"],
			}),
		).toBe(true);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.message.payload.message.tokenIds).toEqual(["t1"]);

		// 限频窗口内再次发送非空目标被丢弃
		now += 50;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["t2"],
			}),
		).toBe(false);
		expect(sent).toHaveLength(1);

		// 显式清空（[]）不受限频阻塞，立刻广播清空
		now += 10;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: [],
			}),
		).toBe(true);
		expect(sent).toHaveLength(2);
		expect(sent[1]?.message.payload.message.tokenIds).toEqual([]);

		// 猜测不存在/隐藏 ID 且此前无共享记录：静默丢弃、不产生任何广播预言机
		now += 500;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["secret-token-id"],
			}),
		).toBe(false);
		expect(sent).toHaveLength(2);

		// 超过单次大小上限（MAX_SHARED_TARGETS）直接被 zod 拒绝
		now += 500;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: Array.from(
					{ length: MAX_SHARED_TARGETS + 1 },
					(_, i) => `tok-${i}`,
				),
			}),
		).toBe(false);
		expect(sent).toHaveLength(2);

		// 再次共享后断线：forgetConnection 立刻广播清空
		now += 500;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["t1"],
			}),
		).toBe(true);
		expect(sent).toHaveLength(3);
		channel.forgetConnection(pcConn.connectionId);
		expect(sent).toHaveLength(4);
		expect(sent[3]?.message.payload.message.tokenIds).toEqual([]);

		// 权限撤回（allowAuth = false）时不仅拒绝，还清空之前已共享的标记
		now += 500;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["t2"],
			}),
		).toBe(true);
		expect(sent).toHaveLength(5);
		now += 500;
		allowAuth = false;
		expect(
			await channel.handle(pcConn, {
				type: "map:targets",
				sceneId: "scene-1",
				tokenIds: ["t1"],
			}),
		).toBe(false);
		expect(sent).toHaveLength(6);
		expect(sent[5]?.message.payload.message.tokenIds).toEqual([]);
		allowedIds = new Set();
	});

	test("延迟授权竞态：较慢的旧请求不得覆盖更新请求、关闭清空或已断开连接的清理结果", async () => {
		const sent: Array<{ sessionId: string; except: string; message: any }> = [];
		let now = 10_000;
		const resolvers: Array<
			(result: { allowed: boolean; publicTokenIds: string[] }) => void
		> = [];
		const channel = new MapTempChannel(
			{
				broadcast: (sessionId, except, message) => {
					sent.push({ sessionId, except, message });
				},
			},
			{
				shareCursors: async () => true,
				authorizeSharedTargets: () =>
					new Promise((resolve) => {
						resolvers.push(resolve);
					}),
			},
			() => now,
		);
		const conn = {
			connectionId: "conn-race",
			sessionId: "sess-1",
			holderKey: "user:race",
			displayName: "竞态测试",
			isGm: false,
			seatRole: "pc" as const,
		};

		// 1. 请求 #1 挂起期间收到请求 #2，后返回的 #1 必须被丢弃且不能覆盖 #2
		const p1 = channel.handle(conn, {
			type: "map:targets",
			sceneId: "scene-1",
			tokenIds: ["t1"],
		});
		now += 300;
		const p2 = channel.handle(conn, {
			type: "map:targets",
			sceneId: "scene-1",
			tokenIds: ["t2"],
		});
		expect(resolvers).toHaveLength(2);
		resolvers[1]!({ allowed: true, publicTokenIds: ["t2"] });
		expect(await p2).toBe(true);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.message.payload.message.tokenIds).toEqual(["t2"]);

		// 过时的 #1 返回失败或成功都不得影响 #2 的活跃标记
		resolvers[0]!({ allowed: false, publicTokenIds: [] });
		expect(await p1).toBe(false);
		expect(sent).toHaveLength(1);

		// 2. 请求 #3 挂起期间用户主动关闭分享（[]），过时的 #3 必须不能重建标记
		now += 300;
		const p3 = channel.handle(conn, {
			type: "map:targets",
			sceneId: "scene-1",
			tokenIds: ["t3"],
		});
		now += 10;
		const pClear = channel.handle(conn, {
			type: "map:targets",
			sceneId: "scene-1",
			tokenIds: [],
		});
		expect(resolvers).toHaveLength(4);
		resolvers[3]!({ allowed: true, publicTokenIds: [] });
		expect(await pClear).toBe(true);
		expect(sent).toHaveLength(2);
		expect(sent[1]?.message.payload.message.tokenIds).toEqual([]);

		resolvers[2]!({ allowed: true, publicTokenIds: ["t3"] });
		expect(await p3).toBe(false);
		expect(sent).toHaveLength(2);

		// 断线后不应再触发幽灵清空（证明 #3 没有重建 activeTargets）
		channel.forgetConnection(conn.connectionId);
		expect(sent).toHaveLength(2);

		// 3. 请求 #4 挂起期间连接直接断开（forgetConnection），过时的 #4 必须不能复活标记
		now += 300;
		const p4 = channel.handle(conn, {
			type: "map:targets",
			sceneId: "scene-1",
			tokenIds: ["t4"],
		});
		expect(resolvers).toHaveLength(5);
		channel.forgetConnection(conn.connectionId);
		resolvers[4]!({ allowed: true, publicTokenIds: ["t4"] });
		expect(await p4).toBe(false);
		expect(sent).toHaveLength(2);

		// 再次 forgetConnection 依然无幽灵残留
		channel.forgetConnection(conn.connectionId);
		expect(sent).toHaveLength(2);
	});
});

describe("Shared targets WS contract and server-authoritative filtering", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			characters: [
				{ id: "pc-1", name: "侦探甲", kind: "pc" },
				{ id: "pc-2", name: "侦探乙", kind: "pc" },
			],
			players: ["ob1"],
			claims: [
				{ player: "p1", role: "pc", characterId: "pc-1" },
				{ player: "p2", role: "pc", characterId: "pc-2" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
		await setSessionPhase(ctx, "free_discussion");
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("服务端按真实团/当前地图/有效席位权威过滤，防 OB 发送、隐藏 token 泄露、跨场伪造、权限撤回与断线残留，且不写历史", async () => {
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.plTokens.get("p1")!);
		const pc2 = await connectWs(wsUrl(), ctx.plTokens.get("p2")!);
		const ob = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
			pc2.waitFor((m) => m.type === "snapshot"),
			ob.waitFor((m) => m.type === "snapshot"),
		]);

		// 创建两张团内地图（map1 活动，map2 非活动）
		const createMap1 = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-map:create",
			{ name: "作战室", activate: true },
			createMap1,
		);
		const map1Reply = await gm.waitFor((m) => m.commandId === createMap1);
		const map1Id = map1Reply.payload.sessionSceneId as string;
		await pc1.waitFor(
			(m) => m.type === "scene:changed" && m.payload.sessionSceneId === map1Id,
		);

		const createMap2 = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-map:create",
			{ name: "仓库", activate: false },
			createMap2,
		);
		const map2Reply = await gm.waitFor((m) => m.commandId === createMap2);
		const map2Id = map2Reply.payload.sessionSceneId as string;

		// 在 map1 放置 1 个公开棋子 + 1 个隐藏棋子
		const createTokens = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-doc:create",
			{
				sceneId: map1Id,
				collection: "tokens",
				docs: [
					{ x: 100, y: 100, name: "公开敌人", hidden: false },
					{ x: 200, y: 200, name: "隐藏刺客", hidden: true },
				],
			},
			createTokens,
		);
		const tokenReply = await gm.waitFor((m) => m.commandId === createTokens);
		const [publicTokenId, hiddenTokenId] = tokenReply.payload.ids as [
			string,
			string,
		];
		await pc1.waitFor((m) => m.type === "scene-doc:created");

		const historyBefore = await ctx.container.db
			.select()
			.from(sessionHistoryEvents)
			.where(eq(sessionHistoryEvents.sessionId, ctx.sessionId));

		// 1. OB 发送 map:targets 必须被服务端丢弃
		ob.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map1Id,
				tokenIds: [publicTokenId],
			}),
		);
		await Bun.sleep(60);
		expect(gm.messages.some((m) => m.type === "map:targets")).toBe(false);
		expect(pc1.messages.some((m) => m.type === "map:targets")).toBe(false);

		// 2. 跨场伪造（发送非活动地图 map2Id）被服务端丢弃
		pc1.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map2Id,
				tokenIds: [publicTokenId],
			}),
		);
		await Bun.sleep(60);
		expect(gm.messages.some((m) => m.type === "map:targets")).toBe(false);

		// 3. PC1 尝试猜测隐藏棋子 ID：静默过滤，绝不广播或回显
		pc1.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map1Id,
				tokenIds: [hiddenTokenId],
			}),
		);
		await Bun.sleep(60);
		expect(gm.messages.some((m) => m.type === "map:targets")).toBe(false);
		expect(pc2.messages.some((m) => m.type === "map:targets")).toBe(false);

		// 4. PC1 共享 [publicTokenId, hiddenTokenId, "fake-id"]：服务端仅保留公开棋子并转发给其他成员
		await Bun.sleep(220);
		pc1.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map1Id,
				tokenIds: [publicTokenId, hiddenTokenId, "fake-id"],
			}),
		);
		const pc2Seen = await pc2.waitFor((m) => m.type === "map:targets");
		const gmSeen = await gm.waitFor((m) => m.type === "map:targets");
		const obSeen = await ob.waitFor((m) => m.type === "map:targets");
		expect(pc2Seen.payload.message.tokenIds).toEqual([publicTokenId]);
		expect(gmSeen.payload.message.tokenIds).toEqual([publicTokenId]);
		expect(obSeen.payload.message.tokenIds).toEqual([publicTokenId]);
		expect(pc2Seen.payload.from.isGm).toBe(false);
		// 发送者不回显
		expect(pc1.messages.some((m) => m.type === "map:targets")).toBe(false);

		// 5. GM 共享同时含公开与隐藏棋子：玩家端只能收到公开棋子，绝不泄露隐藏目标
		gm.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map1Id,
				tokenIds: [publicTokenId, hiddenTokenId],
			}),
		);
		const pc1FromGm = await pc1.waitFor(
			(m) => m.type === "map:targets" && m.payload.from.isGm === true,
		);
		expect(pc1FromGm.payload.message.tokenIds).toEqual([publicTokenId]);

		// 6. GM 明确关闭共享（发送 []）：队友立即收到清空消息
		gm.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map1Id,
				tokenIds: [],
			}),
		);
		const gmCleared = await pc1.waitFor(
			(m) =>
				m.type === "map:targets" &&
				m.payload.from.isGm === true &&
				m.payload.message.tokenIds.length === 0,
		);
		expect(gmCleared.payload.message.tokenIds).toEqual([]);

		// 7. PC1 断线：服务端自动向队友广播清空，杜绝陈旧残留
		await closeWs(pc1);
		const pc1DisconnectClear = await pc2.waitFor(
			(m) =>
				m.type === "map:targets" &&
				m.payload.from.holderKey === pc2Seen.payload.from.holderKey &&
				m.payload.message.tokenIds.length === 0,
		);
		expect(pc1DisconnectClear.payload.message.tokenIds).toEqual([]);

		// 8. PC2 席位被撤回后，无法再发送共享目标
		await ctx.container.db
			.update(sessionClaims)
			.set({ releasedAt: Date.now() })
			.where(
				and(
					eq(sessionClaims.sessionId, ctx.sessionId),
					eq(sessionClaims.characterId, "pc-2"),
					isNull(sessionClaims.releasedAt),
				),
			);
		const gmTargetCountBefore = gm.messages.filter(
			(m) => m.type === "map:targets",
		).length;
		pc2.send(
			JSON.stringify({
				type: "map:targets",
				sceneId: map1Id,
				tokenIds: [publicTokenId],
			}),
		);
		await Bun.sleep(60);
		expect(gm.messages.filter((m) => m.type === "map:targets")).toHaveLength(
			gmTargetCountBefore,
		);

		// 9. 全程不得写入任何团历史事件
		const historyAfter = await ctx.container.db
			.select()
			.from(sessionHistoryEvents)
			.where(eq(sessionHistoryEvents.sessionId, ctx.sessionId));
		expect(historyAfter).toHaveLength(historyBefore.length);

		await closeWs(gm);
		await closeWs(pc2);
		await closeWs(ob);
	});

	test("正常关闭与强制踢出断开均通过 connectionRegistry.onUnregister 恰好执行一次 forgetConnection 并立即清空目标", async () => {
		// 恢复 pc-2 有效席位以便测强制断开
		const existingP2 = ctx.plIds.get("p2")!;
		await ctx.container.db
			.update(sessionClaims)
			.set({ releasedAt: null })
			.where(
				and(
					eq(sessionClaims.sessionId, ctx.sessionId),
					eq(sessionClaims.characterId, "pc-2"),
				),
			);

		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.plTokens.get("p1")!);
		const pc2 = await connectWs(wsUrl(), ctx.plTokens.get("p2")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
			pc2.waitFor((m) => m.type === "snapshot"),
		]);

		const createMap = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-map:create",
			{ name: "强制断开地图", activate: true },
			createMap,
		);
		const mapReply = await gm.waitFor((m) => m.commandId === createMap);
		const mapId = mapReply.payload.sessionSceneId as string;
		await Promise.all([
			pc1.waitFor((m) => m.type === "scene:changed" && m.payload.sessionSceneId === mapId),
			pc2.waitFor((m) => m.type === "scene:changed" && m.payload.sessionSceneId === mapId),
		]);

		const createTok = crypto.randomUUID();
		sendCommand(
			gm,
			"scene-doc:create",
			{
				sceneId: mapId,
				collection: "tokens",
				docs: [{ x: 100, y: 100, name: "靶子", hidden: false }],
			},
			createTok,
		);
		const tokReply = await gm.waitFor((m) => m.commandId === createTok);
		const tokenId = (tokReply.payload.ids as string[])[0]!;
		await pc1.waitFor((m) => m.type === "scene-doc:created");

		const forgetCounts = new Map<string, number>();
		const originalForget = ctx.container.mapTempChannel.forgetConnection.bind(
			ctx.container.mapTempChannel,
		);
		ctx.container.mapTempChannel.forgetConnection = (connectionId: string) => {
			forgetCounts.set(connectionId, (forgetCounts.get(connectionId) ?? 0) + 1);
			originalForget(connectionId);
		};

		try {
			// PC1 共享目标，然后正常 close：只触发一次 forgetConnection
			pc1.send(
				JSON.stringify({
					type: "map:targets",
					sceneId: mapId,
					tokenIds: [tokenId],
				}),
			);
			const gmSawPc1 = await gm.waitFor(
				(m) => m.type === "map:targets" && m.payload.message.tokenIds.length === 1,
			);
			const pc1ConnId = ctx.container.connectionRegistry
				.getConnectionsBySession(ctx.sessionId)
				.find((c) => c.userId === ctx.plIds.get("p1"))?.connectionId;
			expect(pc1ConnId).toBeTruthy();

			await closeWs(pc1);
			await gm.waitFor(
				(m) =>
					m.type === "map:targets" &&
					m.payload.from.holderKey === gmSawPc1.payload.from.holderKey &&
					m.payload.message.tokenIds.length === 0,
			);
			await Bun.sleep(40);
			expect(forgetCounts.get(pc1ConnId!)).toBe(1);

			// PC2 共享目标，然后服务端强制断开（模拟踢出/拉黑/禁用）：立刻清空且即使底层 close 回调到来也只 forget 一次
			pc2.send(
				JSON.stringify({
					type: "map:targets",
					sceneId: mapId,
					tokenIds: [tokenId],
				}),
			);
			const gmSawPc2 = await gm.waitFor(
				(m) =>
					m.type === "map:targets" &&
					m.payload.from.holderKey === `user:${existingP2}` &&
					m.payload.message.tokenIds.length === 1,
			);
			const pc2ConnId = ctx.container.connectionRegistry
				.getConnectionsBySession(ctx.sessionId)
				.find((c) => c.userId === existingP2)?.connectionId;
			expect(pc2ConnId).toBeTruthy();

			ctx.container.connectionRegistry.closeUserConnections(
				existingP2,
				ctx.sessionId,
				4000,
				"kicked",
			);
			await gm.waitFor(
				(m) =>
					m.type === "map:targets" &&
					m.payload.from.holderKey === gmSawPc2.payload.from.holderKey &&
					m.payload.message.tokenIds.length === 0,
			);
			await Bun.sleep(60);
			expect(forgetCounts.get(pc2ConnId!)).toBe(1);
		} finally {
			ctx.container.mapTempChannel.forgetConnection = originalForget;
			await closeWs(gm);
		}
	});
});
