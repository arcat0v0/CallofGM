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

function rangedSheet(skill = 95, ammo = 6) {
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
			luck: 60,
		},
		skills: { "射击(手枪)": skill },
		weapons: [
			{
				name: "左轮手枪",
				skillKey: "射击(手枪)",
				damage: "1d8",
				range: "15m",
				attacks: "1(3)",
				ammo,
				malfunction: 100,
				impale: true,
				applyDamageBonus: false,
			},
		],
		armor: { name: "防弹背心", value: 2, locations: "", penalty: 0 },
	};
}

describe("CoC 7e ranged combat over WebSocket", () => {
	let ctx: TestContext;
	let server: ReturnType<TestContext["app"]["listen"]>;
	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["pc1", "ob1"],
			characters: [
				{
					id: "char-pc1",
					name: "神枪手",
					kind: "pc",
					sheet: rangedSheet(95, 6),
				},
				{
					id: "char-npc1",
					name: "教徒",
					kind: "npc",
					sheet: rangedSheet(60, 6),
				},
			],
			claims: [
				{ player: "pc1", role: "pc", characterId: "char-pc1" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await server.stop(true);
		ctx.container.dbContext.sqlite.close();
	});

	test("ammo persists in session state across reconnect, reload syncs, and permissions are enforced", async () => {
		await setSessionPhase(ctx, "free_performance");
		const gm = await connectWs(wsUrl(), ctx.gmToken);
		const pc1 = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const ob1 = await connectWs(wsUrl(), ctx.playerTokens.get("ob1")!);
		await Promise.all([
			gm.waitFor((m) => m.type === "snapshot"),
			pc1.waitFor((m) => m.type === "snapshot"),
			ob1.waitFor((m) => m.type === "snapshot"),
		]);

		// OB cannot fire
		sendCommand(
			ob1,
			"rule:action",
			{
				action: "attack-start",
				characterId: "char-pc1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "char-npc1",
				},
			},
			"ob-fire",
		);
		const obDenied = await ob1.waitFor((m) => m.commandId === "ob-fire");
		expect(obDenied.type).toBe("command:rejected");

		// 1(3) revolver cannot fire full_auto or burst
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "attack-start",
				characterId: "char-pc1",
				input: {
					mode: "ranged",
					fireMode: "full_auto",
					weaponIndex: 0,
					targetCharacterId: "char-npc1",
				},
			},
			"pc1-revolver-full-auto",
		);
		const invalidModeAck = await pc1.waitFor(
			(m) => m.commandId === "pc1-revolver-full-auto",
		);
		expect(invalidModeAck.type).toBe("command:rejected");

		// PC1 fires multi_shot (3 shots) with 1(3) revolver -> ammo 6 -> 3
		sendCommand(
			pc1,
			"rule:action",
			{
				action: "attack-start",
				characterId: "char-pc1",
				input: {
					mode: "ranged",
					fireMode: "multi_shot",
					shotCount: 3,
					weaponIndex: 0,
					targetCharacterId: "char-npc1",
					distanceMeters: 5,
				},
			},
			"pc1-multi",
		);
		const burstAck = await pc1.waitFor((m) => m.commandId === "pc1-multi");
		expect(burstAck.type).toBe("command:accepted");
		expect(burstAck.payload.ammoSpent).toBe(3);
		expect(burstAck.payload.ammoAfter).toBe(3);
		const attackId = burstAck.payload.attackId as string;

		// Reconnect PC1 -> snapshot persists weaponAmmo=3 and ranged attack card
		await closeWs(pc1);
		const pc1Rejoined = await connectWs(wsUrl(), ctx.playerTokens.get("pc1")!);
		const snap = await pc1Rejoined.waitFor((m) => m.type === "snapshot");
		const pcChar = snap.payload.characters.find(
			(c: { characterId: string }) => c.characterId === "char-pc1",
		);
		expect(pcChar.state.weaponAmmo["0"]).toBe(3);
		const snapCard = coc7e
			.readCoc7eRuleState(snap.payload.ruleState)
			.attacks.find((a) => a.id === attackId);
		expect(snapCard?.mode).toBe("ranged");
		expect(snapCard?.ranged?.ammoSpent).toBe(3);
		// Non-GM ruleState projection redacts raw ammoBefore/ammoAfter (player reads own weaponAmmo from character state)
		expect(snapCard?.ranged?.ammoAfter).toBeUndefined();

		// PC1 reloads -> ammo 3 -> 6, and public rule:event to OB does NOT leak ammo numbers
		sendCommand(
			pc1Rejoined,
			"rule:action",
			{
				action: "attack-reload",
				characterId: "char-pc1",
				input: { weaponIndex: 0 },
			},
			"pc1-reload",
		);
		const reloadAck = await pc1Rejoined.waitFor(
			(m) => m.commandId === "pc1-reload",
		);
		expect(reloadAck.type).toBe("command:accepted");
		expect(reloadAck.payload.ammoAfter).toBe(6);

		const obReloadEvent = await ob1.waitFor(
			(m) =>
				m.type === "rule:event" &&
				m.payload.kind === coc7e.COC7E_WEAPON_RELOADED_EVENT_KIND,
		);
		expect(obReloadEvent.payload.payload.weaponName).toBe("左轮手枪");
		expect(obReloadEvent.payload.payload.ammoBefore).toBeUndefined();
		expect(obReloadEvent.payload.payload.ammoAfter).toBeUndefined();
		expect(obReloadEvent.payload.payload.capacity).toBeUndefined();

		await Promise.all([closeWs(gm), closeWs(pc1Rejoined), closeWs(ob1)]);
	});
});
