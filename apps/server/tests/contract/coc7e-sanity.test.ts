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

function sheetWithSan() {
	return {
		attributes: {
			str: 50,
			con: 60,
			siz: 60,
			dex: 50,
			app: 50,
			int: 99,
			pow: 60,
			edu: 50,
			luck: 50,
		},
		skills: {},
	};
}

describe("CoC 7e sanity-to-madness over WebSocket", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["pc1"],
			characters: [
				{ id: "char-pc1", name: "艾琳", kind: "pc", sheet: sheetWithSan() },
			],
			claims: [{ player: "pc1", role: "pc", characterId: "char-pc1" }],
		});
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("full visible sanity -> INT -> bout -> end bout -> mythos -> reset & double-settle guard", async () => {
		await setSessionPhase(ctx, "performance_time");
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
		]);

		// Deterministic SAN loss of 5 regardless of success/failure
		sendCommand(
			gm,
			"rule:action",
			{
				action: "san-check",
				characterId: "char-pc1",
				input: { sanLossExpression: "5/5", reason: "目睹异界裂隙" },
			},
			"san-1",
		);
		const afterSanState = await pc1.waitFor(
			(m) =>
				m.type === "state:changed" &&
				m.payload.characterId === "char-pc1" &&
				m.payload.state?.sanity?.activeFlow?.phase === "pending_int",
		);
		const flowId = afterSanState.payload.state.sanity.activeFlow.id as string;
		expect(afterSanState.payload.state.san).toBe(55);
		expect(afterSanState.payload.state.sanity.dailyLoss).toBe(5);

		// Player can resolve their own visible INT check even in roleplay phase
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "san-int-check",
				characterId: "char-pc1",
				input: { flowId },
			},
			"san-int-1",
		);
		const intAccepted = await pc1.waitFor((m) => m.commandId === "san-int-1");
		expect(intAccepted.type).toBe("command:accepted");

		// Duplicate INT check is rejected with SANITY_FLOW_CONFLICT
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "san-int-check",
				characterId: "char-pc1",
				input: { flowId },
			},
			"san-int-dup",
		);
		const intDup = await pc1.waitFor((m) => m.commandId === "san-int-dup");
		expect(intDup.type).toBe("command:rejected");
		expect(intDup.payload.code).toBe("SANITY_FLOW_CONFLICT");

		// Player cannot start a bout (GM-only)
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "san-start-bout",
				characterId: "char-pc1",
				input: { flowId, mode: "realtime", duration: 4 },
			},
			"san-bout-player",
		);
		const boutDenied = await pc1.waitFor(
			(m) => m.commandId === "san-bout-player",
		);
		expect(boutDenied.type).toBe("command:rejected");

		// If INT succeeded (99% chance; handle 100 gracefully by checking phase)
		if (intAccepted.payload.success) {
			sendCommand(
				gm,
				"rule:action",
				{
					action: "san-start-bout",
					characterId: "char-pc1",
					input: { flowId, mode: "realtime", duration: 4, symptom: "惊恐尖叫" },
				},
				"san-bout-gm",
			);
			await pc1.waitFor(
				(m) =>
					m.type === "rule:event" &&
					m.payload.kind === "san-flow" &&
					m.payload.payload.step === "bout-started",
			);

			sendCommand(
				gm,
				"rule:action",
				{
					action: "san-end-bout",
					characterId: "char-pc1",
					input: { flowId },
				},
				"san-end-gm",
			);
			await pc1.waitFor(
				(m) =>
					m.type === "rule:event" &&
					m.payload.kind === "san-flow" &&
					m.payload.payload.step === "bout-ended",
			);

			sendCommand(
				gm,
				"rule:action",
				{
					action: "san-resolve-mythos",
					characterId: "char-pc1",
					input: { flowId, gain: 5, keepHistory: true },
				},
				"san-mythos-gm",
			);
			const afterMythos = await pc1.waitFor(
				(m) =>
					m.type === "state:changed" &&
					m.payload.characterId === "char-pc1" &&
					m.payload.state?.maxSan === 94,
			);
			expect(afterMythos.payload.state.sanity.mythosGain).toBe(5);
			expect(afterMythos.payload.state.sanity.activeFlow).toBeNull();
			expect(afterMythos.payload.state.sanity.history.length).toBeGreaterThan(0);
		}

		// Hidden SAN check must not leak activeFlow or history on reconnect snapshot
		sendCommand(
			gm,
			"rule:action",
			{
				action: "san-check",
				characterId: "char-pc1",
				input: {
					sanLossExpression: "5/5",
					reason: "绝密暗骰恐怖",
					hidden: true,
				},
			},
			"san-hidden",
		);
		await gm.waitFor(
			(m) =>
				m.type === "state:changed" &&
				m.payload.characterId === "char-pc1" &&
				m.payload.state?.sanity?.activeFlow?.hidden === true,
		);

		await closeWs(pc1);
		const rejoined = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const snap = await rejoined.waitFor((m) => m.type === "snapshot");
		const pcChar = snap.payload.characters.find(
			(c: { characterId: string }) => c.characterId === "char-pc1",
		);
		expect(pcChar.state.sanity.activeFlow).toBeNull();
		expect(JSON.stringify(pcChar.state)).not.toContain("绝密暗骰恐怖");

		await closeWs(gm);
		await closeWs(rejoined);
	});
});
