import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { scenes } from "@/platform/db/schema";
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

const LIVE_PLAYTEST_MAP = {
	grid: { type: "square", size: 100, distance: 1, units: "m" },
	measurement: { diagonals: "equidistant" },
	background: null,
	canvas: { width: 1800, height: 1200 },
	padding: 0,
};

describe("Map movementMode & difficult terrain cost contract", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["ob1"],
			characters: [
				{ id: "char-pc1", name: "侦察员", kind: "pc" },
				{ id: "char-pc2", name: "同伴", kind: "pc" },
			],
			claims: [
				{ player: "pc1", role: "pc", characterId: "char-pc1" },
				{ player: "pc2", role: "pc", characterId: "char-pc2" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
		await ctx.container.db.insert(scenes).values([
			{
				id: "scene-terrain",
				moduleId: "module-test",
				name: "困难地形实测图",
				sortOrder: 1,
				bgAssetId: null,
				kind: "map",
				mapJson: JSON.stringify(LIVE_PLAYTEST_MAP),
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
			[gm, pc1, pc2, ob].map((ws) => ws.waitFor((m) => m.type === "snapshot")),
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

	async function readToken(sceneId: string, tokenId: string) {
		const [doc] = await ctx.container
			.mapsRepoFactory(ctx.container.db)
			.findDocs({ kind: "session", id: sceneId }, "tokens", [tokenId]);
		return doc;
	}

	test("persists movementMode, reports 4m walk=7 / fly=4 cost without mutating character state, and enforces permissions", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const switched = await command(gm, "scene:switch", { sceneId: "scene-terrain" });
			expect(switched.type).toBe("command:accepted");
			const snap = await gm.waitFor((m) => m.type === "scene-doc:snapshot");
			const sceneId = snap.payload.sceneId as string;
			await Promise.all(
				[pc1, pc2, ob].map((ws) => ws.waitFor((m) => m.type === "scene-doc:snapshot")),
			);

			// Create PC1 token at (800, 600), PC2 token at (200, 200), locked PC1 token at (200, 400)
			const createdTokens = await command(gm, "scene-doc:create", {
				sceneId,
				collection: "tokens",
				docs: [
					{ x: 800, y: 600, characterId: "char-pc1" },
					{ x: 200, y: 200, characterId: "char-pc2" },
					{ x: 200, y: 400, locked: true, characterId: "char-pc1" },
				],
			});
			expect(createdTokens.type).toBe("command:accepted");
			const [pc1Token, pc2Token, lockedToken] = createdTokens.payload.ids as string[];

			// Create live-playtest difficult terrain: x=400..700, y=600..700, walk=2, fly=1
			const createdRegion = await command(gm, "scene-doc:create", {
				sceneId,
				collection: "regions",
				docs: [
					{
						shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
						behaviors: [
							{
								type: "difficultTerrain",
								multiplier: 2,
								modeMultipliers: { walk: 2, fly: 1 },
							},
						],
					},
				],
			});
			expect(createdRegion.type).toBe("command:accepted");

			// Walk from (800, 600) to (400, 600): distance 4m, cost 7m (1+2+2+2)
			const walkRes = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, x: 400, y: 600 }],
			});
			expect(walkRes.type).toBe("command:accepted");
			expect(walkRes.payload.movements).toEqual([
				{
					tokenId: pc1Token,
					movementMode: "walk",
					distance: 4,
					cost: 7,
					units: "m",
					segments: [{ distance: 4, cost: 7 }],
				},
			]);

			// PC1 switches own token to fly -> persisted and broadcast
			const gmFlyEventPromise = gm.waitFor(
				(m) =>
					m.type === "scene-doc:updated" &&
					m.payload.collection === "tokens" &&
					m.payload.docs[0]?.id === pc1Token &&
					m.payload.docs[0]?.movementMode === "fly",
			);
			const switchFly = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, movementMode: "fly" }],
			});
			expect(switchFly.type).toBe("command:accepted");
			await gmFlyEventPromise;
			expect((await readToken(sceneId, pc1Token!))?.data.movementMode).toBe("fly");

			// Fly back from (400, 600) to (800, 600): distance 4m, cost 4m
			const flyRes = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, x: 800, y: 600 }],
			});
			expect(flyRes.type).toBe("command:accepted");
			expect(flyRes.payload.movements).toEqual([
				{
					tokenId: pc1Token,
					movementMode: "fly",
					distance: 4,
					cost: 4,
					units: "m",
					segments: [{ distance: 4, cost: 4 }],
				},
			]);

			// Multi-segment walk with waypoint at (600, 600) -> segments (2m->3m) + (2m->4m) = 4m / 7m
			const multiRes = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [
					{
						id: pc1Token,
						movementMode: "walk",
						x: 400,
						y: 600,
						movePath: [{ x: 600, y: 600 }],
					},
				],
			});
			expect(multiRes.type).toBe("command:accepted");
			expect(multiRes.payload.movements).toEqual([
				{
					tokenId: pc1Token,
					movementMode: "walk",
					distance: 4,
					cost: 7,
					units: "m",
					segments: [
						{ distance: 2, cost: 3 },
						{ distance: 2, cost: 4 },
					],
				},
			]);

			// Permission checks: PC1 cannot change PC2's or locked token's movementMode, OB cannot change any, PC1 cannot edit regions
			const badOther = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc2Token, movementMode: "fly" }],
			});
			expect(badOther.type).toBe("command:rejected");
			expect(badOther.payload.code).toBe("SCENE_DOC_FORBIDDEN");

			const badLocked = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: lockedToken, movementMode: "fly" }],
			});
			expect(badLocked.type).toBe("command:rejected");
			expect(badLocked.payload.code).toBe("SCENE_DOC_FORBIDDEN");

			const badOb = await command(ob, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, movementMode: "fly" }],
			});
			expect(badOb.type).toBe("command:rejected");
			expect(badOb.payload.code).toBe("SCENE_DOC_FORBIDDEN");

			const badInvalid = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, movementMode: "teleport" }],
			});
			expect(badInvalid.type).toBe("command:rejected");
			expect(badInvalid.payload.code).toBe("VALIDATION_FAILED");

			const badRegion = await command(pc1, "scene-doc:create", {
				sceneId,
				collection: "regions",
				docs: [
					{
						shapes: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }],
						behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
					},
				],
			});
			expect(badRegion.type).toBe("command:rejected");
			expect(badRegion.payload.code).toBe("SCENE_DOC_FORBIDDEN");
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("flying cannot phase through walls and hidden difficult terrain never leaks cost to players", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const createdMap = await command(gm, "scene-map:create", {
				name: "飞行墙体与隐藏区测试",
				map: LIVE_PLAYTEST_MAP,
				activate: true,
			});
			expect(createdMap.type).toBe("command:accepted");
			const snap = await gm.waitFor((m) => m.type === "scene-doc:snapshot");
			const sceneId = snap.payload.sceneId as string;
			await Promise.all(
				[pc1, pc2, ob].map((ws) => ws.waitFor((m) => m.type === "scene-doc:snapshot")),
			);

			const createdTokens = await command(gm, "scene-doc:create", {
				sceneId,
				collection: "tokens",
				docs: [
					{
						x: 100,
						y: 100,
						movementMode: "fly",
						characterId: "char-pc1",
					},
				],
			});
			const [pc1Token] = createdTokens.payload.ids as string[];

			// Wall at x = 300 blocking movement between x=100 and x=400
			await command(gm, "scene-doc:create", {
				sceneId,
				collection: "walls",
				docs: [{ c: [300, 0, 300, 400], move: "normal", sight: "normal" }],
			});

			// Flying token MUST still be blocked by wall
			const flyThroughWall = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, x: 400, y: 100 }],
			});
			expect(flyThroughWall.type).toBe("command:rejected");
			expect(flyThroughWall.payload.code).toBe("TOKEN_MOVEMENT_BLOCKED");

			// GM adds a HIDDEN difficult terrain region covering (100..200, 200..400) with 3x cost for both walk and fly
			const hiddenRegion = await command(gm, "scene-doc:create", {
				sceneId,
				collection: "regions",
				docs: [
					{
						hidden: true,
						shapes: [{ type: "rect", x: 100, y: 200, width: 100, height: 200 }],
						behaviors: [
							{
								type: "difficultTerrain",
								multiplier: 3,
								modeMultipliers: { walk: 3, fly: 3 },
							},
						],
					},
				],
			});
			expect(hiddenRegion.type).toBe("command:accepted");

			// Player moves through the hidden region: (100,100) -> (100,300) (2m)
			// Server MUST NOT leak the hidden region's 3x cost to the player!
			const playerMove = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, x: 100, y: 300 }],
			});
			expect(playerMove.type).toBe("command:accepted");
			expect(playerMove.payload.movements).toEqual([
				{
					tokenId: pc1Token,
					movementMode: "fly",
					distance: 2,
					cost: 2,
					units: "m",
					segments: [{ distance: 2, cost: 2 }],
				},
			]);

			// GM moves the same token back (100,300) -> (100,100): GM sees hidden region (y=200..300 is 3x, y=100..200 is 1x) => cost 4m
			const gmMove = await command(gm, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [{ id: pc1Token, x: 100, y: 100 }],
			});
			expect(gmMove.type).toBe("command:accepted");
			expect(gmMove.payload.movements).toEqual([
				{
					tokenId: pc1Token,
					movementMode: "fly",
					distance: 2,
					cost: 4,
					units: "m",
					segments: [{ distance: 2, cost: 4 }],
				},
			]);
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});
});
