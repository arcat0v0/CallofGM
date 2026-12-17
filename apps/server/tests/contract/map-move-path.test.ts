import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MAX_TOKEN_MOVE_WAYPOINTS } from "@cogm/shared";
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

const MAP_CONFIG = {
	grid: { type: "square", size: 100, distance: 5, units: "ft" },
	background: null,
	canvas: { width: 1200, height: 1000 },
	padding: 0,
};

describe("Map multi-segment movePath contract", () => {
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
		await ctx.container.db.insert(scenes).values([
			{
				id: "scene-map",
				moduleId: "module-test",
				name: "绕墙测试图",
				sortOrder: 1,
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

	test("legal multi-segment detour succeeds without persisting movePath, while wall phasing and bad inputs are rejected", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (
				await command(gm, "scene-map:create", {
					name: "绕墙校验",
					map: MAP_CONFIG,
				})
			).payload.sessionSceneId as string;
			const create = async (collection: string, docs: unknown[]) => {
				const reply = await command(gm, "scene-doc:create", {
					sceneId,
					collection,
					docs,
				});
				expect(reply.type).toBe("command:accepted");
				return reply.payload.ids as string[];
			};
			// Vertical wall from y=50 to y=250 at x=200 (blocks direct center path (150,150)->(350,150))
			await create("walls", [{ c: [200, 50, 200, 250] }]);
			const [pc1Token, lockedToken, pc2Token] = await create("tokens", [
				{ x: 100, y: 100, characterId: "char-pc1" },
				{ x: 100, y: 500, characterId: "char-pc1", locked: true },
				{ x: 500, y: 100, characterId: "char-pc2" },
			]);
			const move = (ws: TestWebSocket, docs: unknown[]) =>
				command(ws, "scene-doc:update", {
					sceneId,
					collection: "tokens",
					docs,
				});

			// Direct move across wall fails
			expect(
				(await move(pc1, [{ id: pc1Token, x: 300, y: 100 }])).payload.code,
			).toBe("TOKEN_MOVEMENT_BLOCKED");

			// Trying to fake start on the other side of the wall still fails because server starts from real (100, 100)
			expect(
				(
					await move(pc1, [
						{
							id: pc1Token,
							x: 300,
							y: 100,
							movePath: [{ x: 250, y: 100 }],
						},
					])
				).payload.code,
			).toBe("TOKEN_MOVEMENT_BLOCKED");

			// Trying to pass wall on second segment fails
			expect(
				(
					await move(pc1, [
						{
							id: pc1Token,
							x: 300,
							y: 100,
							movePath: [{ x: 100, y: 200 }],
						},
					])
				).payload.code,
			).toBe("TOKEN_MOVEMENT_BLOCKED");

			// Out-of-bounds waypoint fails
			expect(
				(
					await move(pc1, [
						{
							id: pc1Token,
							x: 300,
							y: 100,
							movePath: [{ x: -10, y: 300 }, { x: 300, y: 300 }],
						},
					])
				).payload.code,
			).toBe("SCENE_DOC_OUT_OF_BOUNDS");

			// Excess waypoints and malformed movePath fail validation
			const tooMany = Array.from(
				{ length: MAX_TOKEN_MOVE_WAYPOINTS + 1 },
				() => ({ x: 100, y: 300 }),
			);
			expect(
				(
					await move(pc1, [
						{ id: pc1Token, x: 100, y: 300, movePath: tooMany },
					])
				).payload.code,
			).toBe("VALIDATION_FAILED");
			expect(
				(
					await move(pc1, [
						{ id: pc1Token, x: 100, y: 300, movePath: "not-an-array" },
					])
				).payload.code,
			).toBe("VALIDATION_FAILED");

			// Permissions enforced even if only movePath is sent (no x/y)
			expect(
				(
					await move(pc1, [
						{ id: lockedToken, movePath: [{ x: 100, y: 400 }] },
					])
				).payload.code,
			).toBe("SCENE_DOC_FORBIDDEN");
			expect(
				(
					await move(pc1, [{ id: pc2Token, movePath: [{ x: 500, y: 200 }] }])
				).payload.code,
			).toBe("SCENE_DOC_FORBIDDEN");
			expect(
				(
					await move(ob, [{ id: pc1Token, movePath: [{ x: 100, y: 300 }] }])
				).payload.code,
			).toBe("SCENE_DOC_FORBIDDEN");

			// Non-token collection rejects movePath
			const [drawingId] = (
				await command(pc1, "scene-doc:create", {
					sceneId,
					collection: "drawings",
					docs: [{ type: "rect", points: [0, 0, 50, 50] }],
				})
			).payload.ids as string[];
			expect(
				(
					await command(pc1, "scene-doc:update", {
						sceneId,
						collection: "drawings",
						docs: [{ id: drawingId, movePath: [{ x: 10, y: 10 }] }],
					})
				).payload.code,
			).toBe("VALIDATION_FAILED");

			// Legal detour below the wall succeeds
			const accepted = await move(pc1, [
				{
					id: pc1Token,
					x: 300,
					y: 100,
					movePath: [
						{ x: 100, y: 300 },
						{ x: 300, y: 300 },
					],
				},
			]);
			expect(accepted.type).toBe("command:accepted");
			const updatedEvent = await pc1.waitFor(
				(m) =>
					m.type === "scene-doc:updated" &&
					m.payload.collection === "tokens" &&
					m.payload.docs?.[0]?.id === pc1Token,
			);
			expect(updatedEvent.payload.docs[0]).toMatchObject({ x: 300, y: 100 });
			expect("movePath" in updatedEvent.payload.docs[0]).toBe(false);

			const persisted = await readToken(sceneId, pc1Token!);
			expect(persisted?.data).toMatchObject({ x: 300, y: 100 });
			expect("movePath" in (persisted?.data ?? {})).toBe(false);

			// Plain drag without movePath remains compatible
			const plain = await move(pc1, [{ id: pc1Token, x: 400, y: 100 }]);
			expect(plain.type).toBe("command:accepted");
			expect((await readToken(sceneId, pc1Token!))?.data).toMatchObject({
				x: 400,
				y: 100,
			});
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("hidden walls are never sent to players yet still block multi-segment movement without leaking wall IDs", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (
				await command(gm, "scene-map:create", {
					name: "隐藏墙校验",
					map: MAP_CONFIG,
				})
			).payload.sessionSceneId as string;
			const [hiddenWallId] = (
				await command(gm, "scene-doc:create", {
					sceneId,
					collection: "walls",
					docs: [{ c: [250, 250, 250, 450], hidden: true }],
				})
			).payload.ids as string[];
			const [tokenId] = (
				await command(gm, "scene-doc:create", {
					sceneId,
					collection: "tokens",
					docs: [{ x: 100, y: 100, characterId: "char-pc1" }],
				})
			).payload.ids as string[];

			// Confirm pc1 never saw the hidden wall in live events or snapshot
			const fresh = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
			const snapshot = await fresh.waitFor((m) => m.type === "snapshot");
			expect(snapshot.payload.sceneDocs.docs.walls).toEqual([]);
			await closeWs(fresh);
			expect(
				pc1.messages.some((m) => JSON.stringify(m).includes(hiddenWallId!)),
			).toBe(false);

			// Multi-segment detour whose second leg crosses the hidden wall at x=250, y=350
			const blocked = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [
					{
						id: tokenId,
						x: 300,
						y: 300,
						movePath: [{ x: 100, y: 300 }],
					},
				],
			});
			expect(blocked.type).toBe("command:rejected");
			expect(blocked.payload.code).toBe("TOKEN_MOVEMENT_BLOCKED");
			expect(JSON.stringify(blocked.payload)).not.toContain(hiddenWallId!);
			expect((await readToken(sceneId, tokenId!))?.data).toMatchObject({
				x: 100,
				y: 100,
			});
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("multi-token batch movePath is validated atomically for every token", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (
				await command(gm, "scene-map:create", {
					name: "多选原子校验",
					map: MAP_CONFIG,
				})
			).payload.sessionSceneId as string;
			// Wall blocking only the second token's corridor (y=250..450 at x=400)
			await command(gm, "scene-doc:create", {
				sceneId,
				collection: "walls",
				docs: [{ c: [400, 250, 400, 450] }],
			});
			const [t1, t2] = (
				await command(gm, "scene-doc:create", {
					sceneId,
					collection: "tokens",
					docs: [
						{ x: 100, y: 100, characterId: "char-pc1" },
						{ x: 300, y: 100, characterId: "char-pc1" },
					],
				})
			).payload.ids as [string, string];

			// Both shift down +200 then right +200: t1 is clear, t2 crosses x=400 on leg 2 -> whole batch rejected
			const blocked = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [
					{ id: t1, x: 300, y: 300, movePath: [{ x: 100, y: 300 }] },
					{ id: t2, x: 500, y: 300, movePath: [{ x: 300, y: 300 }] },
				],
			});
			expect(blocked.type).toBe("command:rejected");
			expect(blocked.payload.code).toBe("TOKEN_MOVEMENT_BLOCKED");
			expect((await readToken(sceneId, t1))?.data).toMatchObject({
				x: 100,
				y: 100,
			});
			expect((await readToken(sceneId, t2))?.data).toMatchObject({
				x: 300,
				y: 100,
			});

			// Detouring further down (+400) clears the wall for both tokens
			const ok = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [
					{ id: t1, x: 300, y: 500, movePath: [{ x: 100, y: 500 }] },
					{ id: t2, x: 500, y: 500, movePath: [{ x: 300, y: 500 }] },
				],
			});
			expect(ok.type).toBe("command:accepted");
			expect((await readToken(sceneId, t1))?.data).toMatchObject({
				x: 300,
				y: 500,
			});
			expect((await readToken(sceneId, t2))?.data).toMatchObject({
				x: 500,
				y: 500,
			});
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});

	test("multi-segment path triggers regions in enter/leave order and stops immediately on teleport", async () => {
		const { gm, pc1, pc2, ob } = await openAll();
		try {
			const sceneId = (
				await command(gm, "scene-map:create", {
					name: "多段区域顺序与传送打断",
					map: MAP_CONFIG,
				})
			).payload.sessionSceneId as string;
			const create = async (collection: string, docs: unknown[]) => {
				const reply = await command(gm, "scene-doc:create", {
					sceneId,
					collection,
					docs,
				});
				expect(reply.type).toBe("command:accepted");
				return reply.payload.ids as string[];
			};
			const [noteA, noteC] = await create("notes", [
				{ x: 150, y: 350, label: "线索 A", hidden: true },
				{ x: 550, y: 350, label: "线索 C", hidden: true },
			]);
			const [regionA, regionTeleport, regionC] = await create("regions", [
				{
					// Covers center (150, 350)
					shapes: [{ type: "rect", x: 100, y: 300, width: 100, height: 100 }],
					behaviors: [
						{
							type: "trigger",
							events: ["enter", "leave"],
							action: { type: "showNote", noteId: noteA },
						},
					],
				},
				{
					// Covers center (350, 350) — teleports to center (950, 850) -> top-left (900, 800)
					shapes: [{ type: "rect", x: 300, y: 300, width: 100, height: 100 }],
					behaviors: [
						{
							type: "trigger",
							events: ["enter"],
							action: { type: "teleport", x: 950, y: 850 },
						},
					],
				},
				{
					// Covers center (550, 350) — must NOT trigger after teleport
					shapes: [{ type: "rect", x: 500, y: 300, width: 100, height: 100 }],
					behaviors: [
						{
							type: "trigger",
							events: ["enter"],
							action: { type: "showNote", noteId: noteC },
						},
					],
				},
			]);
			const [tokenId] = await create("tokens", [
				{ x: 100, y: 100, characterId: "char-pc1" },
			]);

			// Path: (100,100) -> wp1 (100,300)[inside A] -> wp2 (300,300)[inside Teleport] -> end (500,300)[inside C]
			const reply = await command(pc1, "scene-doc:update", {
				sceneId,
				collection: "tokens",
				docs: [
					{
						id: tokenId,
						x: 500,
						y: 300,
						movePath: [
							{ x: 100, y: 300 },
							{ x: 300, y: 300 },
						],
					},
				],
			});
			expect(reply.type).toBe("command:accepted");

			await gm.waitFor(
				(m) =>
					m.type === "region:triggered" &&
					m.payload.regionId === regionTeleport,
			);
			const regionEvents = gm.messages
				.filter((m) => m.type === "region:triggered")
				.map((m) => [m.payload.regionId, m.payload.event, m.payload.action]);

			expect(regionEvents).toEqual([
				[regionA, "enter", "showNote"],
				[regionA, "leave", "showNote"],
				[regionTeleport, "enter", "teleport"],
			]);
			expect(
				regionEvents.some(([id]) => id === regionC),
			).toBe(false);
			expect((await readToken(sceneId, tokenId!))?.data).toMatchObject({
				x: 900,
				y: 800,
			});
		} finally {
			await closeAll(gm, pc1, pc2, ob);
		}
	});
});
