import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestContext,
} from "../helpers/setup";

function combatSheet(options: {
	brawl: number;
	dodge: number;
	luck: number;
	armor?: number;
}) {
	return {
		attributes: {
			str: 60,
			con: 60,
			siz: 60,
			dex: 50,
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: options.luck,
		},
		skills: {
			"格斗(斗殴)": options.brawl,
			闪避: options.dodge,
		},
		weapons: [
			{
				name: "短棍",
				skillKey: "格斗(斗殴)",
				damage: "1d6",
				range: "接触",
				attacks: "1",
				ammo: null,
				malfunction: null,
				impale: false,
				applyDamageBonus: false,
			},
		],
		armor: {
			name: options.armor ? "厚大衣" : "",
			value: options.armor ?? 0,
			locations: "",
			penalty: 0,
		},
	};
}

describe("CoC 7e multi-stage combat over WebSocket", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["pc1", "pc2", "ob1"],
			characters: [
				{
					id: "char-pc1",
					name: "阿葵",
					kind: "pc",
					sheet: combatSheet({ brawl: 95, dodge: 90, luck: 60, armor: 1 }),
				},
				{
					id: "char-pc2",
					name: "鲁本",
					kind: "pc",
					sheet: combatSheet({ brawl: 75, dodge: 60, luck: 50 }),
				},
				{
					id: "char-npc1",
					name: "教徒",
					kind: "npc",
					sheet: combatSheet({ brawl: 95, dodge: 50, luck: 40, armor: 2 }),
				},
			],
			claims: [
				{ player: "pc1", role: "pc", characterId: "char-pc1" },
				{ player: "pc2", role: "pc", characterId: "char-pc2" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("hidden attack isolation, reveal, permission boundaries, damage apply & reconnect snapshot", async () => {
		await setSessionPhase(ctx, "free_performance");
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const pc2 = await connectWs(wsUrl(), ctx.playerTokens.get("pc2")!);
		const ob1 = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
			pc2.waitFor((m) => m.type === "snapshot"),
			ob1.waitFor((m) => m.type === "snapshot"),
		]);

		// 1. GM starts a HIDDEN melee attack: NPC -> PC1
		sendCommand(
			gm,
			"rule:action",
			{
				action: "attack-start",
				characterId: "char-npc1",
				input: {
					mode: "melee",
					weaponIndex: 0,
					targetCharacterId: "char-pc1",
					hidden: true,
				},
			},
			"atk-hidden-start",
		);
		const startAck = await gm.waitFor(
			(m) => m.commandId === "atk-hidden-start",
		);
		expect(startAck.type).toBe("command:accepted");
		const attackId = startAck.payload.attackId as string;

		// GM sees hidden card in rule:state-changed
		const gmHiddenState = await gm.waitFor(
			(m) =>
				m.type === "rule:state-changed" &&
				coc7e
					.readCoc7eRuleState(m.payload.state)
					.attacks.some((a) => a.id === attackId),
		);
		expect(
			coc7e.readCoc7eRuleState(gmHiddenState.payload.state).attacks[0]?.hidden,
		).toBe(true);

		// PC1 receives rule:state-changed WITHOUT the hidden attack card
		const pc1HiddenState = await pc1.waitFor(
			(m) => m.type === "rule:state-changed",
		);
		expect(JSON.stringify(pc1HiddenState.payload)).not.toContain(attackId);

		// Reconnecting PC1 does NOT see hidden attack in snapshot
		await closeWs(pc1);
		const pc1Rejoined = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const pc1Snap = await pc1Rejoined.waitFor((m) => m.type === "snapshot");
		expect(JSON.stringify(pc1Snap.payload.ruleState)).not.toContain(attackId);

		// 2. GM reveals the hidden attack -> players now receive public rule:event & rule:state-changed
		sendCommand(
			gm,
			"rule:action",
			{
				action: "attack-reveal",
				characterId: "char-npc1",
				input: { attackId },
			},
			"atk-reveal",
		);
		const pc1RevealEvent = await pc1Rejoined.waitFor(
			(m) =>
				m.type === "rule:event" &&
				m.payload.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND &&
				m.payload.payload?.attackId === attackId,
		);
		expect(pc1RevealEvent.payload.payload.snapshot.phase).toBe(
			"awaiting_defense",
		);

		// 3. Permission checks: PC2 (not target) and OB cannot defend PC1's attack
		sendCommand(
			pc2,
			"rule:action",
			{
				action: "attack-defend",
				characterId: "char-pc2",
				input: { attackId, choice: "none" },
			},
			"def-pc2-forbidden",
		);
		const pc2Denied = await pc2.waitFor(
			(m) => m.commandId === "def-pc2-forbidden",
		);
		expect(pc2Denied.type).toBe("command:rejected");

		sendCommand(
			ob1,
			"rule:action",
			{
				action: "attack-defend",
				characterId: "char-pc1",
				input: { attackId, choice: "none" },
			},
			"def-ob-forbidden",
		);
		const obDenied = await ob1.waitFor(
			(m) => m.commandId === "def-ob-forbidden",
		);
		expect(obDenied.type).toBe("command:rejected");

		// 4. PC1 defends with "none"
		sendCommand(
			pc1Rejoined,
			"rule:action",
			{
				action: "attack-defend",
				characterId: "char-pc1",
				input: { attackId, choice: "none" },
			},
			"def-pc1-none",
		);
		const defAck = await pc1Rejoined.waitFor(
			(m) => m.commandId === "def-pc1-none",
		);
		expect(defAck.type).toBe("command:accepted");

		// If NPC succeeded (95% chance, or if missed it's resolved), verify phase & damage flow
		const afterDefPhase = defAck.payload.phase as string;
		if (afterDefPhase === "damage_pending") {
			// Roll damage as GM (NPC)
			sendCommand(
				gm,
				"rule:action",
				{
					action: "attack-roll-damage",
					characterId: "char-npc1",
					input: { attackId },
				},
				"dmg-roll",
			);
			const rollAck = await gm.waitFor((m) => m.commandId === "dmg-roll");
			expect(rollAck.type).toBe("command:accepted");
			expect(rollAck.payload.phase).toBe("damage_rolled");

			// PC1 cannot apply damage
			sendCommand(
				pc1Rejoined,
				"rule:action",
				{
					action: "attack-apply-damage",
					characterId: "char-pc1",
					input: { attackId },
				},
				"dmg-apply-pc1",
			);
			const applyDenied = await pc1Rejoined.waitFor(
				(m) => m.commandId === "dmg-apply-pc1",
			);
			expect(applyDenied.type).toBe("command:rejected");

			// GM applies damage
			sendCommand(
				gm,
				"rule:action",
				{
					action: "attack-apply-damage",
					input: { attackId },
				},
				"dmg-apply-gm",
			);
			const applyAck = await gm.waitFor((m) => m.commandId === "dmg-apply-gm");
			expect(applyAck.type).toBe("command:accepted");
			expect(applyAck.payload.phase).toBe("damage_applied");
			expect(applyAck.payload.effectiveArmor).toBe(1);

			// Duplicate apply is rejected
			sendCommand(
				gm,
				"rule:action",
				{
					action: "attack-apply-damage",
					input: { attackId },
				},
				"dmg-apply-dup",
			);
			const dupAck = await gm.waitFor((m) => m.commandId === "dmg-apply-dup");
			expect(dupAck.type).toBe("command:rejected");

			// Reconnect snapshot preserves applied attack card & updated HP
			await closeWs(pc1Rejoined);
			const pc1Final = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
			const finalSnap = await pc1Final.waitFor((m) => m.type === "snapshot");
			const snapCard = coc7e
				.readCoc7eRuleState(finalSnap.payload.ruleState)
				.attacks.find((a) => a.id === attackId);
			expect(snapCard?.phase).toBe("damage_applied");
			expect(snapCard?.damage?.applied).toBe(true);
			await closeWs(pc1Final);
		} else {
			expect(afterDefPhase).toBe("resolved");
			await closeWs(pc1Rejoined);
		}

		await Promise.all([closeWs(gm), closeWs(pc2), closeWs(ob1)]);
	});
});
