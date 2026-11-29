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

test("players submit private rest choices and the GM resolves them once for the enrolled PCs", async () => {
	const random = new ScriptedRandomSource([]);
	const ctx = await setupTestApp({
		ruleId: "daggerheart",
		randomSource: random,
		players: ["scout"],
		characters: [
			{
				id: "scout",
				name: "Scout",
				kind: "pc",
				sheet: { hpSlots: 5, damageThresholds: { major: 3, severe: 6 } },
			},
			{ id: "ally", name: "Ally", kind: "pc", sheet: {} },
			{ id: "foe", name: "Foe", kind: "npc", sheet: {} },
		],
		claims: [{ player: "scout", role: "pc", characterId: "scout" }],
	});
	const server = listenTestApp(ctx.app);
	const url = `ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;
	const gm = await connectWs(url, ctx.gmToken);
	const player = await connectWs(url, ctx.playerTokens.get("scout")!);
	try {
		await setSessionPhase(ctx, "free_performance");
		sendCommand(
			player,
			"rule:action",
			{
				action: "apply-damage",
				characterId: "scout",
				input: { amount: 3, type: "physical" },
			},
			"damage",
		);
		const applied = await player.waitFor(
			(msg) =>
				msg.type === "rule:event" && msg.payload.kind === "damage-applied",
		);
		expect(applied.payload.payload).toMatchObject({ hpMarked: 2, severity: 2 });

		const input = {
			kind: "long",
			moves: [{ move: "heal" }, { move: "prepare" }],
		};
		sendCommand(
			player,
			"rule:action",
			{ action: "rest-plan", characterId: "scout", input },
			"rest-plan",
		);
		expect(
			(await player.waitFor((msg) => msg.commandId === "rest-plan")).type,
		).toBe("command:accepted");
		const publicState = await player.waitFor(
			(msg) => msg.type === "rule:state-changed",
		);
		expect(publicState.payload.state).not.toHaveProperty("restPlans");
		sendCommand(
			gm,
			"rule:action",
			{ action: "rest-plan", characterId: "ally", input },
			"ally-plan",
		);
		expect(
			(await gm.waitFor((msg) => msg.commandId === "ally-plan")).type,
		).toBe("command:accepted");

		random.push(3);
		sendCommand(
			gm,
			"rule:action",
			{ action: "rest-resolve", input: { kind: "long" } },
			"rest",
		);
		const event = await player.waitFor(
			(msg) =>
				msg.type === "rule:event" && msg.payload.kind === "rest-resolved",
		);
		expect(event.payload.payload).toMatchObject({
			kind: "long",
			fearDie: 3,
			fearGained: 5,
		});
		const changed = await player.waitFor(
			(msg) =>
				msg.type === "state:changed" &&
				msg.payload.characterId === "scout" &&
				msg.payload.state.hpMarked === 0,
		);
		expect(changed.payload.state.hope).toBe(3);
		const [row] = await ctx.container.db
			.select({ state: sessions.ruleStateJson })
			.from(sessions)
			.where(eq(sessions.id, ctx.sessionId));
		expect(JSON.parse(row?.state ?? "null")).toMatchObject({
			restPlans: {},
			fear: { current: 5 },
		});
		sendCommand(gm, "rule:action", {
			action: "fear-visibility", input: { visibility: "gm" },
		}, "hide-fear");
		await gm.waitFor(msg => msg.commandId === "hide-fear");
		for (const characterId of ["scout", "ally"]) {
			const commandId = `short-plan-${characterId}`;
			sendCommand(gm, "rule:action", {
				action: "rest-plan", characterId,
				input: { kind: "short", moves: [{ move: "prepare" }, { move: "clearStress" }] },
			}, commandId);
			expect((await gm.waitFor(msg => msg.commandId === commandId)).type).toBe("command:accepted");
		}
		random.push(1, 1, 2);
		sendCommand(gm, "rule:action", {
			action: "rest-resolve", input: { kind: "short" },
		}, "hidden-rest");
		const hiddenRest = await player.waitFor(msg =>
			msg.type === "rule:event" && msg.payload.kind === "rest-resolved" &&
			msg.payload.payload.kind === "short",
		);
		expect(hiddenRest.payload.payload).toMatchObject({ fearHidden: true, fearGained: 0 });
		expect(hiddenRest.payload.payload).not.toHaveProperty("fearDie");
		const [hiddenRow] = await ctx.container.db.select({ state: sessions.ruleStateJson })
			.from(sessions).where(eq(sessions.id, ctx.sessionId));
		expect(JSON.parse(hiddenRow?.state ?? "null")).toMatchObject({
			fear: { current: 7, visibility: "gm" },
		});
	} finally {
		await closeWs(player);
		await closeWs(gm);
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	}
});
