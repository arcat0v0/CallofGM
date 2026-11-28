import { expect, test } from "bun:test";
import {
	AUTOMATION_PROMPT_MS,
	AUTOMATION_RESPONSE_ACTION,
	dnd5e,
	dnd5r,
	SessionSettingsDefaults,
} from "@cogm/shared";
import { and, eq } from "drizzle-orm";
import { sessionCharacters } from "@/platform/db/schema";
import {
	closeWs,
	connectWs,
	listenTestApp,
	ScriptedRandomSource,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestWebSocket,
} from "../helpers/setup";

async function command(client: TestWebSocket, type: string, payload: unknown) {
	const commandId = crypto.randomUUID();
	sendCommand(client, type, payload, commandId);
	return client.waitFor((message) => message.commandId === commandId);
}

for (const ruleId of ["dnd5r", "dnd5e"] as const) {
	test(
		ruleId + " restricts the switch and resolves Shield on response or timeout",
		async () => {
			const edition = ruleId === "dnd5e" ? dnd5e : dnd5r;
			const random = new ScriptedRandomSource([]);
			const sheet = {
				...edition.createBlankSheet(),
				maxHpOverride: 30,
				armorId: null,
				shield: false,
			};
			const defense = {
				...sheet,
				armorClassOverride: 12,
				spellSlotsOverride: [2],
				spellIds: ["shield"],
			};
			const ctx = await setupTestApp({
				ruleId,
				randomSource: random,
				characters: [
					{ id: "striker", name: "Striker", kind: "pc", sheet },
					{ id: "ward", name: "Ward", kind: "pc", sheet: defense },
				],
				claims: [
					{ player: "striker", role: "pc", characterId: "striker" },
					{ player: "ward", role: "pc", characterId: "ward" },
				],
			});
			await setSessionPhase(ctx, "free_discussion");
			const server = listenTestApp(ctx.app);
			const url = `ws://127.0.0.1:${server.server.port}/api/v1/sessions/${ctx.sessionId}/ws`;
			const gm = await connectWs(url, ctx.gmToken);
			const ward = await connectWs(url, ctx.playerTokens.get("ward")!);
			const striker = await connectWs(url, ctx.playerTokens.get("striker")!);
			try {
				const snapshot = await gm.waitFor(({ type }) => type === "snapshot");
				expect(snapshot.payload.session.settings.automationLevel).toBe("off");
				const settings = {
					...SessionSettingsDefaults,
					automationLevel: "full",
				};
				expect((await command(ward, "session:settings", settings)).type).toBe(
					"command:rejected",
				);
				expect(
					(
						await command(gm, "session:settings", {
							...settings,
							automationLevel: "invalid-level",
						})
					).type,
				).toBe("command:rejected");
				expect((await command(gm, "session:settings", settings)).type).toBe(
					"command:accepted",
				);

				const attack = async (prior?: string) => {
					random.push(10);
					const result = await command(gm, "check:perform", {
						characterId: "striker",
						skillKey: "attack:unarmed",
						options: { targetId: "ward" },
					});
					expect(result.type).toBe("command:accepted");
					const event = await ward.waitFor(
						(message) =>
							message.type === "rule:event" &&
							message.payload.kind === "automation-window" &&
							message.payload.payload.id !== prior,
					);
					return event.payload.payload as { id: string; expiresAt: number };
				};
				const respond = (client: TestWebSocket, id: string, accept: boolean) =>
					command(client, "rule:action", {
						action: AUTOMATION_RESPONSE_ACTION,
						characterId: "ward",
						input: { id, accept },
					});
				const state = async () => {
					const [row] = await ctx.container.db
						.select({ json: sessionCharacters.stateJson })
						.from(sessionCharacters)
						.where(
							and(
								eq(sessionCharacters.sessionId, ctx.sessionId),
								eq(sessionCharacters.characterId, "ward"),
							),
						);
					return edition.SessionState.parse(JSON.parse(row!.json));
				};
				const first = await attack();
				expect((await state()).hp).toBe(30);
				expect((await respond(striker, first.id, true)).type).toBe(
					"command:rejected",
				);
				expect((await respond(ward, first.id, true)).type).toBe(
					"command:accepted",
				);
				expect(await state()).toMatchObject({
					hp: 30,
					spellSlots: [1],
					effects: [{ name: "护盾术" }],
				});
				expect((await respond(ward, first.id, true)).type).toBe(
					"command:rejected",
				);

				const wardState = await state();
				await ctx.container.db
					.update(sessionCharacters)
					.set({ stateJson: JSON.stringify({ ...wardState, effects: [] }) })
					.where(
						and(
							eq(sessionCharacters.sessionId, ctx.sessionId),
							eq(sessionCharacters.characterId, "ward"),
						),
					);
				const second = await attack(first.id);
				expect((await state()).hp).toBe(30);
				await ward.waitFor(
					(message) =>
						message.type === "rule:event" &&
						message.payload.kind === "automation-window-closed" &&
						message.payload.payload.id === second.id,
					AUTOMATION_PROMPT_MS + 3500,
				);
				expect((await state()).hp).toBeLessThan(30);
				expect((await state()).spellSlots).toEqual([1]);
			} finally {
				await Promise.all([closeWs(gm), closeWs(ward), closeWs(striker)]);
				await server.stop(true);
				ctx.container.dbContext.sqlite.close();
			}
		},
		20_000,
	);
}
