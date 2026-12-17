import { expect, test } from "bun:test";
import { dnd5e, dnd5r } from "@cogm/shared";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestWebSocket,
} from "../helpers/setup";

for (const rule of [dnd5r, dnd5e]) {
	const ruleId = rule === dnd5r ? "dnd5r" : "dnd5e";
	test(`${ruleId} token HP edits accumulate before the first reply and persist on reconnect`, async () => {
		const characterId = "pc-hp";
		const sheet = { ...rule.createBlankSheet(), maxHpOverride: 20 };
		const ctx = await setupTestApp({
			ruleId,
			characters: [{ id: characterId, name: "阿葵", kind: "pc", sheet }],
			claims: [{ player: "p1", role: "pc", characterId }],
		});
		const server = listenTestApp(ctx.app);
		const url = `ws://localhost:${server.server.port}/api/v1/sessions/${ctx.sessionId}/ws`;
		const sockets: TestWebSocket[] = [];
		async function open(token: string) {
			const ws = await connectWs(url, token);
			sockets.push(ws);
			const message = await ws.waitFor((m) => m.type === "snapshot");
			return { ws, hp: message.payload.characters[0].state.hp };
		}
		try {
			await setSessionPhase(ctx, "free_performance");
			const { ws: gm, hp } = await open(ctx.gmToken);
			const token = ctx.playerTokens.get("p1")!;
			const { ws: player } = await open(token);
			expect(hp).toBe(20);
			sendCommand(
				player,
				"state:edit",
				{ characterId, edit: { hpDelta: -1 } },
				"denied",
			);
			expect((await player.waitFor((m) => m.commandId === "denied")).type).toBe(
				"command:rejected",
			);
			sendCommand(
				gm,
				"state:edit",
				{ characterId, edit: { hpDelta: -3 } },
				"first",
			);
			sendCommand(
				gm,
				"state:edit",
				{ characterId, edit: { hpDelta: -2 } },
				"second",
			);
			for (const id of ["first", "second"]) {
				expect((await gm.waitFor((m) => m.commandId === id)).type).toBe(
					"command:accepted",
				);
			}
			await player.waitFor(
				(m) => m.type === "state:changed" && m.payload.state.hp === 15,
			);
			expect(
				player.messages
					.filter((m) => m.type === "state:changed")
					.map((m) => m.payload.state.hp),
			).toEqual([17, 15]);
			await closeWs(player);
			expect((await open(token)).hp).toBe(15);
		} finally {
			await Promise.all(sockets.map(closeWs));
			await server.stop(true);
			ctx.container.dbContext.sqlite.close();
		}
	});
}
