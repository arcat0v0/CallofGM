import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ClientCommandType, CommandReply } from "@cogm/shared";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { ActorContext } from "@/modules/identity";
import {
	sceneTiles,
	sceneTokens,
	sceneTemplates,
	sceneWalls,
	scenes,
	sessionCharacters,
	sessionMessages,
	sessionRuntimeCheckpoints,
} from "@/platform/db/schema";
import {
	gmUserIdRef,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";
import {
	parseRuntimeSnapshot,
	resolveCheckpointMaps,
} from "@/modules/realtime/application/runtime-snapshot";

const GM: ActorContext = {
	type: "user",
	userId: "test-gm",
	role: "gm",
	loginSessionId: "s",
	username: "gm",
};

describe("Map history and rewind", () => {
	let ctx: TestContext;
	let sessionSceneId = "";

	const execute = (
		type: ClientCommandType,
		payload: unknown,
	): Promise<CommandReply> =>
		ctx.container.sessionCommandExecutor.execute(
			ctx.sessionId,
			{ ...GM, userId: gmUserIdRef(ctx.container.db) },
			{
				protocolVersion: 1,
				commandId: `cmd-${crypto.randomUUID()}`,
				type,
				payload,
			},
			"conn",
		);

	const accepted = (reply: CommandReply) => {
		if (reply.type !== "command:accepted") {
			throw new Error(JSON.stringify(reply.payload));
		}
		return reply.payload as Record<string, any>;
	};

	const liveTokens = async () =>
		(
			await ctx.container.db
				.select()
				.from(sceneTokens)
				.where(
					and(
						eq(sceneTokens.sessionSceneId, sessionSceneId),
						isNull(sceneTokens.deletedAt),
					),
				)
		).map((row) => ({ id: row.id, ...JSON.parse(row.dataJson) }));

	beforeAll(async () => {
		ctx = await setupTestApp({
			characters: [
				{ id: "char-pc1", name: "调查员", kind: "pc" },
				{ id: "npc-bat", name: "蝙蝠", kind: "npc" },
			],
			claims: [{ player: "pc1", role: "pc", characterId: "char-pc1" }],
		});
		await ctx.container.db.insert(scenes).values({
			id: "scene-map",
			moduleId: "module-test",
			name: "地窖",
			sortOrder: 1,
			bgAssetId: null,
			kind: "map",
			mapJson: JSON.stringify({ canvas: { width: 3000, height: 3000 }, padding: 0 }),
			createdAt: Date.now(),
			deletedAt: null,
		});
		await setSessionPhase(ctx, "free_discussion");
	});

	afterAll(() => {
		ctx.container.dbContext.sqlite.close();
	});

	test("回滚恢复 token 位置、被删除的怪物实例与测量模板，tiles 不回滚", async () => {
		sessionSceneId = accepted(
			await execute("scene:switch", { sceneId: "scene-map" }),
		).sessionSceneId;
		const created = accepted(
			await execute("scene-doc:create", {
				sceneId: sessionSceneId,
				collection: "tokens",
				docs: [
					{ x: 100, y: 100, name: "调查员", characterId: "char-pc1" },
					{ x: 300, y: 100, spawn: { characterId: "npc-bat" } },
				],
			}),
		);
		const [pcToken, batToken] = created.ids as string[];
		const template = accepted(
			await execute("scene-doc:create", {
				sceneId: sessionSceneId,
				collection: "templates",
				docs: [{ shape: "circle", x: 500, y: 500, distance: 10 }],
			}),
		).ids[0];

		const anchorId = accepted(
			await execute("chat:send", { channel: "ooc", content: "锚点" }),
		).messageId;
		const [anchorRow] = await ctx.container.db
			.select({ eventId: sessionMessages.eventId })
			.from(sessionMessages)
			.where(eq(sessionMessages.id, String(anchorId)));
		const anchorEventId = anchorRow!.eventId!;

		// 锚点之后：移动 token、删除怪物、删模板、新增 tile
		accepted(
			await execute("scene-doc:update", {
				sceneId: sessionSceneId,
				collection: "tokens",
				docs: [{ id: pcToken, x: 900, y: 900 }],
			}),
		);
		accepted(
			await execute("scene-doc:delete", {
				sceneId: sessionSceneId,
				collection: "tokens",
				docs: [{ id: batToken }],
			}),
		);
		accepted(
			await execute("scene-doc:delete", {
				sceneId: sessionSceneId,
				collection: "templates",
				docs: [{ id: template }],
			}),
		);
		accepted(
			await execute("scene-doc:create", {
				sceneId: sessionSceneId,
				collection: "tiles",
				docs: [{ x: 0, y: 0, width: 100, height: 100, img: "asset-x" }],
			}),
		);
		expect((await liveTokens()).map((t) => t.id)).toEqual([pcToken]);

		accepted(await execute("history:rewind", { anchorEventId }));

		const tokens = await liveTokens();
		expect(tokens.map((t) => t.id).sort()).toEqual([pcToken, batToken].sort());
		expect(tokens.find((t) => t.id === pcToken)).toMatchObject({ x: 100, y: 100 });
		const templates = await ctx.container.db
			.select()
			.from(sceneTemplates)
			.where(
				and(
					eq(sceneTemplates.sessionSceneId, sessionSceneId),
					isNull(sceneTemplates.deletedAt),
				),
			);
		expect(templates.map((row) => row.id)).toEqual([template]);
		// tiles 不回滚
		const tiles = await ctx.container.db
			.select()
			.from(sceneTiles)
			.where(
				and(
					eq(sceneTiles.sessionSceneId, sessionSceneId),
					isNull(sceneTiles.deletedAt),
				),
			);
		expect(tiles).toHaveLength(1);
		// 被删除的怪物实例随 token 一并回来
		const batData = tokens.find((t) => t.id === batToken)!;
		const instance = await ctx.container.db
			.select()
			.from(sessionCharacters)
			.where(
				and(
					eq(sessionCharacters.sessionId, ctx.sessionId),
					eq(sessionCharacters.characterId, batData.characterId),
				),
			);
		expect(instance[0]?.deletedAt).toBeNull();

	});

	test("大场景的检查点改存差量，回滚仍能还原", async () => {
		// 补足 token 数量让地图部分超过体积阈值
		const docs = Array.from({ length: 60 }, (_, index) => ({
			x: 50 + (index % 20) * 100,
			y: 1000 + Math.floor(index / 20) * 100,
			name: `杂兵${index + 1}`,
		}));
		const ids = accepted(
			await execute("scene-doc:create", {
				sceneId: sessionSceneId,
				collection: "tokens",
				docs,
			}),
		).ids as string[];
		const anchorId = accepted(
			await execute("chat:send", { channel: "ooc", content: "差量锚点" }),
		).messageId;
		const [anchorRow] = await ctx.container.db
			.select({ eventId: sessionMessages.eventId })
			.from(sessionMessages)
			.where(eq(sessionMessages.id, String(anchorId)));
		const anchorEventId = anchorRow!.eventId!;
		accepted(
			await execute("scene-doc:update", {
				sceneId: sessionSceneId,
				collection: "tokens",
				docs: [{ id: ids[0], x: 2000 }],
			}),
		);
		accepted(
			await execute("scene-doc:update", {
				sceneId: sessionSceneId,
				collection: "tokens",
				docs: [{ id: ids[1], x: 2100 }],
			}),
		);

		const checkpoints = (
			await ctx.container.db
				.select()
				.from(sessionRuntimeCheckpoints)
				.where(eq(sessionRuntimeCheckpoints.sessionId, ctx.sessionId))
				.orderBy(desc(sessionRuntimeCheckpoints.eventId))
				.limit(2)
		).map((row) => ({ size: row.stateJson.length, snapshot: parseRuntimeSnapshot(row.stateJson) }));
		expect(checkpoints.every((cp) => cp.snapshot.mapsDelta)).toBe(true);
		expect(checkpoints[0]!.snapshot.maps).toBeUndefined();
		// 差量检查点远小于其展开后的全量
		const resolved = await resolveCheckpointMaps(
			ctx.container.db,
			ctx.sessionId,
			checkpoints[0]!.snapshot,
		);
		expect(checkpoints[0]!.size).toBeLessThan(JSON.stringify(resolved).length / 2);

		accepted(await execute("history:rewind", { anchorEventId }));
		const tokens = await liveTokens();
		expect(tokens.find((t) => t.id === ids[0])!.x).toBe(50);
		expect(tokens.find((t) => t.id === ids[1])!.x).toBe(150);
		expect(tokens.filter((t) => t.name?.startsWith("杂兵"))).toHaveLength(60);
	});

	test("rewind restores a region teleport while retaining the region document", async () => {
		const create = async (collection: string, docs: Record<string, unknown>[]) =>
			accepted(await execute("scene-doc:create", { sceneId: sessionSceneId, collection, docs })).ids as string[];
		const [token] = await create("tokens", [{ x: 100, y: 700 }]);
		const [region] = await create("regions", [{
			shapes: [{ type: "rect", x: 250, y: 700, width: 200, height: 200 }],
			behaviors: [{ type: "trigger", events: ["enter"], action: { type: "teleport", x: 600, y: 750 } }],
		}]);
		const anchorId = accepted(await execute("chat:send", { channel: "ooc", content: "region anchor" })).messageId;
		const [anchor] = await ctx.container.db.select({ eventId: sessionMessages.eventId }).from(sessionMessages)
			.where(eq(sessionMessages.id, String(anchorId)));
		accepted(await execute("scene-doc:update", { sceneId: sessionSceneId, collection: "tokens", docs: [{ id: token, x: 270 }] }));
		expect((await liveTokens()).find(({ id }) => id === token)?.x).toBe(550);
		accepted(await execute("history:rewind", { anchorEventId: anchor!.eventId }));
		expect((await liveTokens()).find(({ id }) => id === token)?.x).toBe(100);
		const repo = ctx.container.mapsRepoFactory(ctx.container.db);
		expect(await repo.findDocs({ kind: "session", id: sessionSceneId }, "regions", [region!])).toHaveLength(1);
		await execute("scene-doc:delete", { sceneId: sessionSceneId, collection: "regions", docs: [{ id: region }] });
		await execute("scene-doc:delete", { sceneId: sessionSceneId, collection: "tokens", docs: [{ id: token }] });
	});

	test("回滚和撤销回滚只恢复门状态，其余 P4 文档和墙体编辑保留", async () => {
		const add = async (collection: string, docs: Record<string, unknown>[]) =>
			accepted(await execute("scene-doc:create", { sceneId: sessionSceneId, collection, docs })).ids as string[];
		const [doorId, deletedDoorId] = await add("walls", [
			{ c: [30, 0, 30, 60], door: "door", ds: "closed" },
			{ c: [50, 0, 50, 60], door: "secret", ds: "locked" },
		]);
		const anchorId = accepted(await execute("chat:send", { channel: "ooc", content: "门状态锚点" })).messageId;
		const [anchor] = await ctx.container.db
			.select({ eventId: sessionMessages.eventId })
			.from(sessionMessages)
			.where(eq(sessionMessages.id, String(anchorId)));
		const updatedCoords = [40, 0, 40, 60];
		accepted(await execute("scene-doc:update", {
			sceneId: sessionSceneId, collection: "walls", docs: [{ id: doorId, c: updatedCoords }],
		}));
		accepted(await execute("door:toggle", { sceneId: sessionSceneId, wallId: doorId }));
		accepted(await execute("scene-doc:delete", {
			sceneId: sessionSceneId, collection: "walls", docs: [{ id: deletedDoorId }],
		}));
		const [newDoorId] = await add("walls", [{ c: [70, 0, 70, 60], door: "door", ds: "open" }]);
		const [lightId] = await add("lights", [{ x: 1, y: 2, bright: 20 }]);
		const [regionId] = await add("regions", [{ shapes: [{ type: "rect", x: 1, y: 2, width: 3, height: 4 }] }]);
		const [soundId] = await add("ambientSounds", [{ x: 12, y: 30, radius: 15, assetId: "rain" }]);

		const rewind = accepted(await execute("history:rewind", { anchorEventId: anchor!.eventId }));
		const repo = ctx.container.mapsRepoFactory(ctx.container.db);
		const load = () => repo.listAllDocs({ kind: "session", id: sessionSceneId });
		const restored = await load();
		expect(restored.walls.map((doc) => doc.id)).toEqual([doorId!, newDoorId!]);
		expect(restored.walls[0]!.data).toMatchObject({ ds: "closed", c: updatedCoords });
		expect(restored.walls[1]!.data.ds).toBe("open");
		expect(restored.lights.map((doc) => doc.id)).toEqual([lightId!]);
		expect(restored.regions.map((doc) => doc.id)).toEqual([regionId!]);
		expect(restored.ambientSounds.map((doc) => doc.id)).toEqual([soundId!]);
		const [deleted] = await ctx.container.db.select().from(sceneWalls).where(eq(sceneWalls.id, deletedDoorId!));
		expect(deleted?.deletedAt).not.toBeNull();
		accepted(await execute("history:undo-rewind", { rewindId: rewind.rewindId }));
		expect((await load()).walls[0]!.data).toMatchObject({ ds: "open", c: updatedCoords });
	});
});
