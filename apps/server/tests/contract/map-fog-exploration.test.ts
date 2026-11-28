import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	FOG_EXPLORATION_MAX_RUNS,
	FogExplorationSnapshot,
	type ClientCommandType,
	type FogExplorationUpload,
} from "@cogm/shared";
import { and, eq } from "drizzle-orm";
import { createApp } from "@/app";
import { sceneFogExplorations, sessionMessages } from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	listenTestApp,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";

describe("Map exploration storage", () => {
	let ctx: TestContext;
	let app: ReturnType<typeof createApp>;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const pc = (n: 1 | 2) => ctx.plTokens.get(`pc${n}`)!;
	const path = (id: string) => `/api/v1/sessions/${ctx.sessionId}/scenes/${id}/fog-exploration`;
	const request = (method: string, url: string, token?: string, body?: unknown) =>
		app.handle(new Request(`http://localhost${url}`, {
			method,
			headers: {
				...(token ? { Authorization: `Bearer ${token}` } : {}),
				...(body !== undefined ? { "Content-Type": "application/json" } : {}),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		}));
	const read = async (url: string, token: string) => {
		const response = await request("GET", url, token);
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("private, no-store");
		return FogExplorationSnapshot.parse(await response.json());
	};
	const payload = (snapshot: FogExplorationSnapshot, runs: number[]): FogExplorationUpload => ({
		width: snapshot.width,
		height: snapshot.height,
		revision: snapshot.revision,
		format: "rle-v1",
		runs,
	});
	const command = (type: ClientCommandType, data: unknown) =>
		ctx.container.sessionCommandExecutor.execute(
			ctx.sessionId,
			{ type: "user", role: "gm", userId: ctx.gmUserId, loginSessionId: "gm", username: "gm" },
			{
				protocolVersion: 1,
				commandId: crypto.randomUUID(),
				type,
				payload: data,
			},
			"test",
		);
	async function map(fogExploration = true, width = 2000, height = 1000): Promise<string> {
		const reply = await command("scene-map:create", {
			name: "遗迹",
			map: { canvas: { width, height }, fogExploration },
		});
		expect(reply.type).toBe("command:accepted");
		return (reply.payload as { sessionSceneId: string }).sessionSceneId;
	}

	beforeAll(async () => {
		ctx = await setupTestApp({
			characters: [
				{ id: "player-1", name: "调查员一号", kind: "pc" },
				{ id: "player-2", name: "调查员二号", kind: "pc" },
			],
			plAccounts: ["pc1", "pc2", "outsider"],
			players: ["observer"],
			claims: [
				{ player: "pc1", role: "pc", characterId: "player-1" },
				{ player: "pc2", role: "pc", characterId: "player-2" },
				{ player: "observer", role: "ob" },
			],
		});
		await setSessionPhase(ctx, "free_discussion");
		app = createApp(ctx.container);
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("roundtrip uses per-user and per-map rows, with atomic 10-second throttling", async () => {
		const id = await map();
		const url = path(id);
		const before = await read(url, pc(1));
		expect(before).toEqual({
			width: 250, height: 125, revision: { scene: 0, user: 0 }, bitmap: null,
		});
		const runs = [0, 250, 31_000];
		const upload = payload(before, runs);
		const results = await Promise.all([
			request("PUT", url, pc(1), upload), request("PUT", url, pc(1), upload),
		]);
		expect(results.map((r) => r.status).sort()).toEqual([204, 429]);
		const limited = results.find((r) => r.status === 429)!;
		expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
		expect(await limited.json()).toMatchObject({ code: "FOG_EXPLORATION_THROTTLED" });
		expect(await read(url, pc(1))).toEqual({ ...before, bitmap: { format: "rle-v1", runs } });
		expect(await read(`${url}?userId=${ctx.plIds.get("pc1")!}`, pc(2))).toEqual(before);
		expect(await read(url, ctx.gmToken)).toEqual(before);
		const alternate = await map();
		expect(await read(path(alternate), pc(1))).toEqual(before);
		expect((await request("PUT", path(alternate), pc(1), upload)).status).toBe(204);
		await ctx.container.db.update(sceneFogExplorations).set({
			uploadedAt: ctx.container.clock.nowEpochMs() - 10_000,
		}).where(and(
			eq(sceneFogExplorations.sceneId, id),
			eq(sceneFogExplorations.userId, ctx.plIds.get("pc1")!),
		));
		const replacement = [31_000, 250];
		expect((await request("PUT", url, pc(1), payload(before, replacement))).status).toBe(204);
		expect((await read(url, pc(1))).bitmap?.runs).toEqual(replacement);
	});

	test("rejects invalid encodings, dimensions, oversized data and unauthorized requests", async () => {
		const url = path(await map(true, 8192, 4096));
		const before = await read(url, pc(1));
		expect(before).toMatchObject({ width: 512, height: 256 });
		const valid = payload(before, [512 * 256]);
		const put = (data: unknown, token = pc(1)) => request("PUT", url, token, data);
		const wrongSize = await put({ ...valid, width: 1, height: 1, runs: [1] });
		expect(wrongSize.status).toBe(400);
		expect(await wrongSize.json()).toMatchObject({ code: "FOG_EXPLORATION_DIMENSIONS" });
		expect((await put({ ...valid, format: "png" })).status).toBe(400);
		expect((await put({ ...valid, runs: [2, 0, 131070] })).status).toBe(400);
		expect((await put({ ...valid, runs: [2, 1] })).status).toBe(400);
		expect((await put({ ...valid, runs: Array(FOG_EXPLORATION_MAX_RUNS + 1).fill(1) })).status).toBe(413);
		const form = new FormData();
		form.set("runs", "1");
		expect((await app.handle(new Request(`http://localhost${url}`, {
			method: "PUT", headers: { Authorization: `Bearer ${pc(1)}` }, body: form,
		}))).status).toBe(400);
		expect((await put({ ...valid, userId: ctx.plIds.get("pc2")! })).status).toBe(400);
		expect((await put(valid, ctx.plTokens.get("outsider")!)).status).toBe(403);
		expect((await request("GET", url, ctx.plTokens.get("outsider"))).status).toBe(403);
		expect((await request("GET", url, ctx.playerTokens.get("observer"))).status).toBe(401);
		expect((await request("GET", url)).status).toBe(401);
		expect((await request("DELETE", url, pc(1))).status).toBe(403);
		expect(await read(url, pc(1))).toEqual(before);

		const disabled = path(await map(false));
		const denied = await request("GET", disabled, pc(1));
		expect(denied.status).toBe(403);
		expect(await denied.json()).toMatchObject({ code: "FOG_EXPLORATION_DISABLED" });
		expect((await request("PUT", disabled, pc(1), valid)).status).toBe(403);
		expect((await request("DELETE", disabled, ctx.gmToken)).status).toBe(403);
	});

	test("GM can reset one user or all, with scoped WS delivery and stale upload protection", async () => {
		const id = await map();
		const url = path(id);
		const wsUrl = `ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;
		const sockets = await Promise.all([connectWs(wsUrl, pc(1)), connectWs(wsUrl, pc(2))]);
		try {
			await Promise.all(sockets.map((ws) => ws.waitFor((m) => m.type === "snapshot")));
			const before = await read(url, pc(1));
			const upload = payload(before, [0, 31_250]);
			expect((await request("PUT", url, pc(1), upload)).status).toBe(204);
			expect((await request("PUT", url, pc(2), upload)).status).toBe(204);
			const reset = (userId?: string) =>
				request("DELETE", userId ? `${url}?userId=${userId}` : url, ctx.gmToken);
			const isReset = (m: any) => m.type === "fog-exploration:reset" && m.payload.sceneId === id;
			expect((await reset(ctx.plIds.get("outsider")!)).status).toBe(404);
			expect((await reset(ctx.plIds.get("pc1")!)).status).toBe(204);
			await sockets[0]!.waitFor(isReset);
			const own = await read(url, pc(1));
			expect(own).toMatchObject({ revision: { scene: 0, user: 1 }, bitmap: null });
			expect((await read(url, pc(2))).bitmap?.runs).toEqual(upload.runs);
			const stale = await request("PUT", url, pc(1), upload);
			expect(stale.status).toBe(409);
			expect(await stale.json()).toMatchObject({ code: "FOG_EXPLORATION_STALE" });
			expect((await request("PUT", url, pc(1), payload(own, upload.runs))).status).toBe(429);

			const head = (await ctx.container.sessionsRepo.findSessionById(ctx.sessionId))!.lastEventId;
			expect((await reset()).status).toBe(204);
			await sockets[1]!.waitFor(isReset);
			await sockets[0]!.waitFor(() => sockets[0]!.messages.filter(isReset).length === 2);
			expect(sockets[1]!.messages.filter(isReset)).toHaveLength(1);
			expect((await read(url, pc(2)))).toMatchObject({ revision: { scene: 1, user: 0 }, bitmap: null });
			expect((await request("PUT", url, pc(2), upload)).status).toBe(409);
			expect((await ctx.container.sessionsRepo.findSessionById(ctx.sessionId))!.lastEventId).toBe(head);
		} finally {
			await Promise.all(sockets.map(closeWs));
		}
	});

	test("rewind retains exploration uploaded after its anchor", async () => {
		const url = path(await map());
		const anchor = await command("chat:send", { channel: "ooc", content: "探索前" });
		expect(anchor.type).toBe("command:accepted");
		const { messageId } = anchor.payload as { messageId: string };
		const [row] = await ctx.container.db.select({ eventId: sessionMessages.eventId })
			.from(sessionMessages).where(eq(sessionMessages.id, messageId));
		const data = payload(await read(url, pc(1)), [0, 31_250]);
		expect((await request("PUT", url, pc(1), data)).status).toBe(204);
		expect((await command("history:rewind", { anchorEventId: row!.eventId })).type).toBe("command:accepted");
		expect((await read(url, pc(1))).bitmap?.runs).toEqual(data.runs);
	});
});
