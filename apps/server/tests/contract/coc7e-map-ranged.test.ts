import { describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	type TestWebSocket,
} from "../helpers/setup";

function shooterSheet() {
	return {
		attributes: {
			str: 50,
			con: 50,
			siz: 50,
			dex: 50, // point-blank limit = floor(50/5)*0.3 = 3m
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: 60,
		},
		skills: {
			"射击(手枪)": 80,
			"射击(霰弹枪)": 80,
		},
		weapons: [
			{
				name: ".38左轮",
				skillKey: "射击(手枪)",
				damage: "1d10",
				range: "15m",
				attacks: "1(3)",
				ammo: 6,
				malfunction: null,
			},
			{
				name: "12号霰弹枪",
				skillKey: "射击(霰弹枪)",
				damage: "4d6/2d6/1d6",
				range: "10/20/50m",
				attacks: "1(2)",
				ammo: 6,
				malfunction: null,
			},
		],
	};
}

async function sendAndWait(
	ws: TestWebSocket,
	type: string,
	payload: unknown,
): Promise<{ type: string; payload: Record<string, any> }> {
	const commandId = crypto.randomUUID();
	sendCommand(ws, type, payload, commandId);
	return ws.waitFor((m) => m.commandId === commandId);
}

describe("CoC 7e server-authoritative map ranged distance", () => {
	test("auto-measures per-target distance in meters, blocks client spoofing, handles mixed near/far targets, and preserves no-map/unbound fallbacks", async () => {
		const ctx = await setupTestApp({
			ruleId: "coc7e",
			characters: [
				{ id: "pc-1", name: "侦探", kind: "pc", sheet: shooterSheet() },
				{ id: "npc-near", name: "近敌", kind: "npc", sheet: shooterSheet() },
				{ id: "npc-far", name: "远敌", kind: "npc", sheet: shooterSheet() },
				{ id: "npc-oos", name: "超距敌", kind: "npc", sheet: shooterSheet() },
				{ id: "npc-dup", name: "多棋子敌", kind: "npc", sheet: shooterSheet() },
				{ id: "npc-hidden", name: "隐藏敌", kind: "npc", sheet: shooterSheet() },
			],
			claims: [{ player: "p1", role: "pc", characterId: "pc-1" }],
		});
		const server = listenTestApp(ctx.app);
		const url = `ws://localhost:${server.server.port}/api/v1/sessions/${ctx.sessionId}/ws`;
		const sockets: TestWebSocket[] = [];
		try {
			await setSessionPhase(ctx, "free_performance");
			const gm = await connectWs(url, ctx.gmToken);
			const player = await connectWs(url, ctx.playerTokens.get("p1")!);
			sockets.push(gm, player);
			await Promise.all([
				gm.waitFor((m) => m.type === "snapshot"),
				player.waitFor((m) => m.type === "snapshot"),
			]);

			// 1) No map open: fallback honors manual distanceMeters & rangeBand
			const noMap = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "single",
					targetCharacterId: "npc-near",
					distanceMeters: 25,
				},
			});
			expect(noMap.type).toBe("command:accepted");
			const noMapEv = await player.waitFor(
				(m) => m.type === "rule:event" && m.payload.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND,
			);
			const noMapShot = noMapEv.payload.payload.snapshot.ranged.shots[0];
			expect(noMapShot.distanceMeters).toBe(25);
			expect(noMapShot.rangeBand).toBe("long");
			expect(noMapShot.difficulty).toBe("hard");

			// 2) Create metric map (100px = 1m, exact distance)
			const mapRes = await sendAndWait(gm, "scene-map:create", {
				name: "CoC7 Ranged Map",
				map: {
					grid: { type: "square", size: 100, distance: 1, units: "m" },
					canvas: { width: 10000, height: 2000 },
				},
			});
			expect(mapRes.type).toBe("command:accepted");
			const sceneId = mapRes.payload.sessionSceneId as string;

			// Place tokens:
			// - pc-1 at (0, 0)
			// - npc-near at (200, 0) -> 2m (<= 3m point-blank!)
			// - npc-far at (2500, 0) -> 25m (15m handgun -> long/hard; 10/20/50m shotgun -> extreme/1d6)
			// - npc-oos at (7000, 0) -> 70m (> 60m max for 15m handgun -> OUT_OF_RANGE)
			// - npc-dup has 2 visible tokens -> ambiguous, must fall back to manual
			// - npc-hidden has 1 hidden token -> non-GM rejected with FORBIDDEN
			const tokRes = await sendAndWait(gm, "scene-doc:create", {
				sceneId,
				collection: "tokens",
				docs: [
					{ x: 0, y: 0, width: 1, height: 1, characterId: "pc-1", name: "侦探" },
					{ x: 200, y: 0, width: 1, height: 1, characterId: "npc-near", name: "近敌" },
					{ x: 2500, y: 0, width: 1, height: 1, characterId: "npc-far", name: "远敌" },
					{ x: 7000, y: 0, width: 1, height: 1, characterId: "npc-oos", name: "超距敌" },
					{ x: 500, y: 0, width: 1, height: 1, characterId: "npc-dup", name: "多棋子1" },
					{ x: 900, y: 0, width: 1, height: 1, characterId: "npc-dup", name: "多棋子2" },
					{ x: 300, y: 0, width: 1, height: 1, characterId: "npc-hidden", name: "隐藏敌", hidden: true },
				],
			});
			expect(tokRes.type).toBe("command:accepted");

			// 3) Mixed near + far targets in one attack, while player tries to spoof distanceMeters, targetDistances, rangeBand, AND modifiers.pointBlank
			const illegalSingle = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "single",
					targetCharacterIds: ["npc-near", "npc-far"],
				},
			});
			expect(illegalSingle.type).toBe("command:rejected");
			expect(illegalSingle.payload.code).toBe("TOO_MANY_TARGETS");
			const mixed = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "multi_shot",
					targetCharacterIds: ["npc-near", "npc-far"],
					distanceMeters: 1,
					targetDistances: { "npc-far": 1 },
					rangeBand: "point_blank",
					modifiers: { pointBlank: true },
				},
			});
			expect(mixed.type).toBe("command:accepted");
			const mixedEv = await player.waitFor(
				(m) =>
					m.type === "rule:event" &&
					m.payload.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND &&
					m.eventId > noMapEv.eventId,
			);
			const [nearShot, farShot] = mixedEv.payload.payload.snapshot.ranged.shots;
			expect(nearShot.distanceMeters).toBe(2);
			expect(nearShot.rangeBand).toBe("point_blank");
			expect(nearShot.difficulty).toBe("regular");
			// The point-blank bonus cancels the multi-shot penalty only at 2m.
			expect(nearShot.roll.bonusDice).toBe(0);
			expect(nearShot.roll.penaltyDice).toBe(0);

			expect(farShot.distanceMeters).toBe(25);
			expect(farShot.rangeBand).toBe("long");
			expect(farShot.difficulty).toBe("hard");
			// Client's spoofed modifiers.pointBlank / rangeBand / targetDistances MUST NOT grant point-blank bonus at 25m!
			expect(farShot.roll.bonusDice).toBe(0);
			expect(farShot.roll.penaltyDice).toBe(1);

			// 4) Shotgun mixed targets: 2m -> 4d6 (point_blank), 25m -> 1d6 (extreme tier)
			const shotgun = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 1,
					fireMode: "multi_shot",
					targetCharacterIds: ["npc-near", "npc-far"],
					distanceMeters: 2,
				},
			});
			expect(shotgun.type).toBe("command:accepted");
			const shotgunEv = await player.waitFor(
				(m) =>
					m.type === "rule:event" &&
					m.payload.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND &&
					m.eventId > mixedEv.eventId,
			);
			const [sgNear, sgFar] = shotgunEv.payload.payload.snapshot.ranged.shots;
			expect(sgNear.damageExpression).toBe("4d6");
			expect(sgFar.damageExpression).toBe("1d6");
			expect(sgFar.rangeBand).toBe("extreme");

			// 5) Out-of-range target (70m > 60m max): rejected even when player spoofs distanceMeters: 5 & rangeBand: "normal"
			const oos = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "single",
					targetCharacterId: "npc-oos",
					distanceMeters: 5,
					rangeBand: "normal",
				},
			});
			expect(oos.type).toBe("command:rejected");
			expect(oos.payload.code).toBe("OUT_OF_RANGE");

			// 6) Duplicate bound tokens fall back to manual distanceMeters
			const dupRes = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "single",
					targetCharacterId: "npc-dup",
					distanceMeters: 40,
				},
			});
			expect(dupRes.type).toBe("command:accepted");
			const dupEv = await player.waitFor(
				(m) =>
					m.type === "rule:event" &&
					m.payload.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND &&
					m.eventId > shotgunEv.eventId,
			);
			expect(dupEv.payload.payload.snapshot.ranged.shots[0].distanceMeters).toBe(40);
			expect(dupEv.payload.payload.snapshot.ranged.shots[0].rangeBand).toBe("extreme");

			// 7) Hidden token target rejected with FORBIDDEN (no hidden object leak)
			const hiddenRes = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "single",
					targetCharacterId: "npc-hidden",
				},
			});
			expect(hiddenRes.type).toBe("command:rejected");
			expect(hiddenRes.payload.code).toBe("FORBIDDEN");

			// 8) Imperial feet map (100px = 5 ft): 10 cells = 50 ft = 15.24 m (> 15m -> long/hard)
			const ftMap = await sendAndWait(gm, "scene-map:create", {
				name: "CoC7 Feet Map",
				map: {
					grid: { type: "square", size: 100, distance: 5, units: "ft" },
					canvas: { width: 4000, height: 2000 },
				},
			});
			expect(ftMap.type).toBe("command:accepted");
			const ftSceneId = ftMap.payload.sessionSceneId as string;
			await sendAndWait(gm, "scene-doc:create", {
				sceneId: ftSceneId,
				collection: "tokens",
				docs: [
					{ x: 0, y: 0, width: 1, height: 1, characterId: "pc-1", name: "侦探" },
					{ x: 1000, y: 0, width: 1, height: 1, characterId: "npc-far", name: "远敌" },
				],
			});
			// Reload handgun first so ammo is full
			await sendAndWait(player, "rule:action", {
				action: "attack-reload",
				characterId: "pc-1",
				input: { weaponIndex: 0 },
			});
			const ftShotRes = await sendAndWait(player, "rule:action", {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					weaponIndex: 0,
					fireMode: "single",
					targetCharacterId: "npc-far",
					distanceMeters: 1,
				},
			});
			expect(ftShotRes.type).toBe("command:accepted");
			const ftEv = await player.waitFor(
				(m) =>
					m.type === "rule:event" &&
					m.payload.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND &&
					m.eventId > dupEv.eventId,
			);
			const ftShot = ftEv.payload.payload.snapshot.ranged.shots[0];
			expect(ftShot.distanceMeters).toBeCloseTo(15.24, 2);
			expect(ftShot.rangeBand).toBe("long");
			expect(ftShot.difficulty).toBe("hard");
		} finally {
			await Promise.all(sockets.map(closeWs));
			await server.stop(true);
			ctx.container.dbContext.sqlite.close();
		}
	});
});
