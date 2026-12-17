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

function sheetWithSpells() {
	return {
		attributes: {
			str: 50,
			con: 60,
			siz: 60,
			dex: 50,
			app: 50,
			int: 60,
			pow: 60,
			edu: 50,
			luck: 50,
		},
		skills: {},
		spells: [
			{
				name: "测试光球术",
				mpCost: "3",
				sanCost: "5",
				castingTime: "1 轮",
				effect: "照明测试",
			},
		],
	};
}

describe("CoC 7e spell casting & revert over WebSocket", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["pc1"],
			characters: [
				{ id: "char-pc1", name: "艾琳", kind: "pc", sheet: sheetWithSpells() },
			],
			claims: [{ player: "pc1", role: "pc", characterId: "char-pc1" }],
		});
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("player casts card without deducting, GM resolves (with sanity), safe-reverts, and hidden cast stays GM-only", async () => {
		await setSessionPhase(ctx, "free_performance");
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
		]);

		// Player casts learned spell publicly
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "spell-cast",
				characterId: "char-pc1",
				input: { spellIndex: 0 },
			},
			"sp-cast-1",
		);
		const castEvent = await pc1.waitFor(
			(m) =>
				m.type === "rule:event" &&
				m.payload.kind === "spell-cast" &&
				m.payload.payload.step === "cast",
		);
		const castId = castEvent.payload.payload.record.id as string;

		// Player cannot resolve
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "spell-resolve",
				characterId: "char-pc1",
				input: { castId },
			},
			"sp-res-player",
		);
		const denied = await pc1.waitFor((m) => m.commandId === "sp-res-player");
		expect(denied.type).toBe("command:rejected");

		// GM resolves -> MP 12->9, SAN 60->55, triggers pending_int
		sendCommand(
			gm,
			"rule:action",
			{
				action: "spell-resolve",
				characterId: "char-pc1",
				input: { castId },
			},
			"sp-res-gm",
		);
		const resolvedState = await pc1.waitFor(
			(m) =>
				m.type === "state:changed" &&
				m.payload.characterId === "char-pc1" &&
				m.payload.state?.mp === 9,
		);
		expect(resolvedState.payload.state.san).toBe(55);
		expect(resolvedState.payload.state.sanity.dailyLoss).toBe(5);
		expect(resolvedState.payload.state.sanity.activeFlow.phase).toBe(
			"pending_int",
		);

		// Duplicate resolve rejected
		sendCommand(
			gm,
			"rule:action",
			{
				action: "spell-resolve",
				characterId: "char-pc1",
				input: { castId },
			},
			"sp-res-dup",
		);
		const dup = await gm.waitFor((m) => m.commandId === "sp-res-dup");
		expect(dup.type).toBe("command:rejected");
		expect(dup.payload.code).toBe("SPELL_CAST_CONFLICT");

		// GM safe-reverts -> MP 9->12, SAN 55->60, dailyLoss 5->0
		sendCommand(
			gm,
			"rule:action",
			{
				action: "spell-revert",
				characterId: "char-pc1",
				input: {
					castId,
					mode: "safe",
					scope: { mp: true, san: true, hp: true },
				},
			},
			"sp-rev-1",
		);
		const revertedState = await pc1.waitFor(
			(m) =>
				m.type === "state:changed" &&
				m.payload.characterId === "char-pc1" &&
				m.payload.state?.mp === 12,
		);
		expect(revertedState.payload.state.san).toBe(60);
		expect(revertedState.payload.state.sanity.dailyLoss).toBe(0);

		// Hidden cast stays GM-only across reconnect snapshot
		sendCommand(
			gm,
			"rule:action",
			{
				action: "spell-cast",
				characterId: "char-pc1",
				input: { spellIndex: 0, note: "绝密暗卡施法", hidden: true },
			},
			"sp-hidden-1",
		);
		await gm.waitFor(
			(m) =>
				m.type === "rule:event" &&
				m.payload.kind === "spell-cast" &&
				m.payload.payload.record.note === "绝密暗卡施法",
		);

		await closeWs(pc1);
		const rejoined = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const snap = await rejoined.waitFor((m) => m.type === "snapshot");
		const pcChar = snap.payload.characters.find(
			(c: { characterId: string }) => c.characterId === "char-pc1",
		);
		expect(JSON.stringify(pcChar.state)).not.toContain("绝密暗卡施法");

		await closeWs(gm);
		await closeWs(rejoined);
	});
});
