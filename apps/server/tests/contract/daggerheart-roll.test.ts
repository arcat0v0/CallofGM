import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { sessions } from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	listenTestApp,
	ScriptedRandomSource,
	sendCommand,
	setSessionPhase,
	setupTestApp,
} from "../helpers/setup";

test("a Daggerheart check persists Fear and consumes the spotlight-pass flag in a real session", async () => {
	const random = new ScriptedRandomSource([]);
	const ctx = await setupTestApp({
		ruleId: "daggerheart",
		randomSource: random,
		players: ["scout"],
		characters: [{ id: "scout", name: "Scout", kind: "pc", sheet: {} }],
		claims: [{ player: "scout", role: "pc", characterId: "scout" }],
	});
	const server = listenTestApp(ctx.app);
	const url = `ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;
	const gm = await connectWs(url, ctx.gmToken);
	const pc = await connectWs(url, ctx.playerTokens.get("scout")!);
	try {
		await setSessionPhase(ctx, "free_performance");
		random.push(3, 8);
		sendCommand(
			pc,
			"check:perform",
			{ characterId: "scout", skillKey: "action", options: { difficulty: 10 } },
			"check",
		);
		const result = await gm.waitFor((msg) => msg.type === "check:resolved");
		expect(result.payload).toMatchObject({
			ruleId: "daggerheart",
			result: {
				hopeDie: 3,
				fearDie: 8,
				outcome: "fear",
				success: true,
				spotlightPass: true,
			},
		});
		const update = await pc.waitFor((msg) => msg.type === "rule:state-changed");
		expect(update.payload.state).toMatchObject({
			fear: { current: 1 },
			spotlightPass: null,
			spotlight: { side: "gm", cause: "fear" },
		});
		const [row] = await ctx.container.db
			.select({ value: sessions.ruleStateJson })
			.from(sessions)
			.where(eq(sessions.id, ctx.sessionId));
		expect(JSON.parse(row?.value ?? "null")).toMatchObject({
			fear: { current: 1 },
			spotlightPass: null,
			spotlight: { side: "gm", cause: "fear" },
		});
		random.push(4, 6);
		sendCommand(
			pc,
			"rule:action",
			{
				characterId: "scout",
				action: "damage-roll",
				input: { count: 2, faces: 6, modifier: 1 },
			},
			"damage",
		);
		const damage = await gm.waitFor((msg) => msg.type === "rule:event");
		expect(damage.payload).toMatchObject({
			kind: "damage-rolled",
			payload: { total: 11 },
		});
	} finally {
		await closeWs(pc);
		await closeWs(gm);
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	}
});
