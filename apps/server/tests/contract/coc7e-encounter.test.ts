import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";

function sheetWithDex(dex: number) {
	return {
		attributes: {
			str: 50,
			con: 50,
			siz: 50,
			dex,
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: 50,
		},
		skills: {},
	};
}

describe("CoC 7e DEX-order encounter over the wire", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["pc1"],
			characters: [
				{ id: "char-pc1", name: "艾琳", kind: "pc", sheet: sheetWithDex(60) },
				{ id: "char-npc1", name: "枪手", kind: "npc", sheet: sheetWithDex(45) },
			],
			claims: [{ player: "pc1", role: "pc", characterId: "char-pc1" }],
		});
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("GM and players receive audience-specific views; hidden combatants never reach players", async () => {
		await setSessionPhase(ctx, "free_performance");
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
		]);

		sendCommand(
			gm,
			"rule:action",
			{
				action: "encounter-start",
				input: {
					characterIds: ["char-pc1", "char-npc1"],
					readiedFirearmIds: ["char-npc1"],
					hiddenCharacterIds: ["char-npc1"],
				},
			},
			"enc-start",
		);
		const gmEvent = await gm.waitFor(
			(m) => m.type === "rule:state-changed" && m.payload.state !== null,
		);
		expect(gmEvent.payload.turnTracker).toMatchObject({
			mode: "dex-order",
			round: 1,
			combatants: [
				{ id: "char-npc1", order: 95, hidden: true, acting: true },
				{ id: "char-pc1", order: 60, hidden: false, acting: false },
			],
		});
		const playerEvent = await pc1.waitFor(
			(m) => m.type === "rule:state-changed" && m.payload.state !== null,
		);
		expect(playerEvent.payload.turnTracker.combatants).toMatchObject([
			{ id: "char-pc1", acting: false },
		]);
		expect(JSON.stringify(playerEvent.payload)).not.toContain("char-npc1");
		expect(JSON.stringify(playerEvent.payload)).not.toContain("枪手");

		// a player may not manage the encounter
		sendCommand(
			pc1,
			"rule:action",
			{ action: "encounter-next" },
			"enc-next-player",
		);
		const denied = await pc1.waitFor((m) => m.commandId === "enc-next-player");
		expect(denied.type).toBe("command:rejected");

		// reconnecting players get the filtered view in the snapshot
		await closeWs(pc1);
		const rejoined = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const snapshot = await rejoined.waitFor((m) => m.type === "snapshot");
		expect(snapshot.payload.turnTracker.combatants).toHaveLength(1);
		expect(JSON.stringify(snapshot.payload.ruleState)).not.toContain(
			"char-npc1",
		);

		sendCommand(
			gm,
			"rule:action",
			{ action: "encounter-hide", characterId: "char-npc1", input: { hidden: false } },
			"enc-reveal",
		);
		const revealed = await rejoined.waitFor(
			(m) =>
				m.type === "rule:state-changed" &&
				m.payload.turnTracker?.combatants.length === 2,
		);
		expect(revealed.payload.turnTracker.combatants[0]).toMatchObject({
			id: "char-npc1",
			acting: true,
		});

		sendCommand(gm, "rule:action", { action: "encounter-end" }, "enc-end");
		const ended = await rejoined.waitFor(
			(m) => m.type === "rule:state-changed" && m.payload.state === null,
		);
		expect(ended.payload.turnTracker).toBeNull();

		await closeWs(gm);
		await closeWs(rejoined);
	});
});
