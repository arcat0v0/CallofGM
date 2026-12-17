import { describe, expect, test } from "bun:test";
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

interface RuleSpec {
	ruleId: "dnd5r" | "dnd5e";
	packId: string;
	longbowEntryId: string;
	longbowActivityId: string;
	fireBoltEntryId: string;
	fireBoltActivityId: string;
	fireballEntryId: string;
	fireballActivityId: string;
	createSheet: (overrides?: Record<string, unknown>) => unknown;
	parseCheckResult: (raw: unknown) => {
		mode: string;
		distanceFeet?: number;
		cover?: string;
		rangeBand?: string;
		outcome: string;
	};
	parseActivityCard: (raw: unknown) => {
		distanceFeet?: number;
		cover?: string;
		rangeBand?: string;
		attacks: Array<{
			characterId?: string;
			mode?: string;
			cover?: string;
			rangeBand?: string;
		}>;
		requests: Array<{
			id: string;
			characterId: string;
			skillKey: string;
		}>;
	};
}

const SPECS: RuleSpec[] = [
	{
		ruleId: "dnd5r",
		packId: dnd5r.SRD_PACK_ID,
		longbowEntryId: "phbwepLongbow000",
		longbowActivityId: "b04WToYLVtgE03Dm",
		fireBoltEntryId: "phbsplFireBolt00",
		fireBoltActivityId: "23hcoYMwc0GUIB6V",
		fireballEntryId: "phbsplFireball00",
		fireballActivityId: "dnd5eactivity000",
		createSheet: (overrides = {}) => ({
			...dnd5r.createBlankSheet(),
			level: 5,
			abilities: { str: 14, dex: 16, con: 14, int: 16, wis: 12, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			spellcastingAbility: "int",
			spellSlotsOverride: [4, 3, 2],
			weaponIds: ["longbow", "longsword"],
			spellIds: [
				"dnd5r-srd/phbsplFireBolt00",
				"dnd5r-srd/phbsplFireball00",
			],
			inventory: [{ name: "Arrows", quantity: 20 }],
			...overrides,
		}),
		parseCheckResult: (raw) => dnd5r.CheckResult.parse(raw),
		parseActivityCard: (raw) => dnd5r.ActivityCard.parse(raw),
	},
	{
		ruleId: "dnd5e",
		packId: dnd5e.SRD_PACK_ID,
		longbowEntryId: "3cymOVja8jXbzrdT",
		longbowActivityId: "dnd5eactivity000",
		fireBoltEntryId: "EOmsUcFQJTfG2oio",
		fireBoltActivityId: "dnd5eactivity000",
		fireballEntryId: "ztgcdrWPshKRpFd0",
		fireballActivityId: "dnd5eactivity000",
		createSheet: (overrides = {}) => ({
			...dnd5e.createBlankSheet(),
			level: 5,
			abilities: { str: 14, dex: 16, con: 14, int: 16, wis: 12, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			spellcastingAbility: "int",
			spellSlotsOverride: [4, 3, 2],
			weaponIds: ["longbow", "longsword"],
			spellIds: ["fire-bolt", "fireball"],
			inventory: [{ name: "Arrows", quantity: 20 }],
			...overrides,
		}),
		parseCheckResult: (raw) => dnd5e.CheckResult.parse(raw),
		parseActivityCard: (raw) => dnd5e.ActivityCard.parse(raw),
	},
];

async function sendAndWait(
	ws: TestWebSocket,
	type: string,
	payload: unknown,
): Promise<{ type: string; payload: Record<string, any> }> {
	const commandId = crypto.randomUUID();
	sendCommand(ws, type, payload, commandId);
	return ws.waitFor((m) => m.commandId === commandId);
}

for (const spec of SPECS) {
	describe(`${spec.ruleId} server-authoritative map range & wall cover`, () => {
		test("enforces server-measured range & wall cover on attacks, blocking client spoofing and hidden-object leaks", async () => {
			const ctx = await setupTestApp({
				ruleId: spec.ruleId,
				characters: [
					{ id: "archer", name: "Archer", kind: "pc", sheet: spec.createSheet() },
					{ id: "goblin-far", name: "Goblin Far", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 15 }) },
					{ id: "goblin-wall", name: "Goblin Wall", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 15 }) },
					{ id: "goblin-hidden-tok", name: "Goblin Hidden Token", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 15 }) },
					{ id: "goblin-secret", name: "Goblin Secret", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 15 }) },
				],
				claims: [{ player: "p1", role: "pc", characterId: "archer" }],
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

				// Start encounter with visible targets + 1 hidden combatant ("goblin-secret")
				const encRes = await sendAndWait(gm, "rule:action", {
					action: "encounter-start",
					input: {
						characterIds: [
							"archer",
							"goblin-far",
							"goblin-wall",
							"goblin-hidden-tok",
							"goblin-secret",
						],
						hiddenCharacterIds: ["goblin-secret"],
					},
				});
				expect(encRes.type).toBe("command:accepted");

				// 1) Before opening any map: old flow honors manual distanceFeet & cover
				const noMapCheck = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-far", distanceFeet: 200, cover: "half" },
				});
				expect(noMapCheck.type).toBe("command:accepted");
				const noMapEv = await player.waitFor((m) => m.type === "check:resolved");
				const noMapResult = spec.parseCheckResult(noMapEv.payload.result);
				expect(noMapResult.distanceFeet).toBe(200);
				expect(noMapResult.rangeBand).toBe("long");
				expect(noMapResult.mode).toBe("disadvantage");
				expect(noMapResult.cover).toBe("half");

				// 2) Create & switch to a map (square, 100px = 5 ft)
				const mapRes = await sendAndWait(gm, "scene-map:create", {
					name: "Range Test Map",
					map: {
						grid: { type: "square", size: 100, distance: 5, units: "ft" },
						canvas: { width: 20000, height: 4000 },
					},
				});
				expect(mapRes.type).toBe("command:accepted");
				const sceneId = mapRes.payload.sessionSceneId as string;

				// Place tokens:
				// - archer at (100, 200) -> cell (2, 1)
				// - goblin-far at (4100, 200) -> 40 cells away = 200 ft (long range for 150/600 longbow)
				// - goblin-wall at (700, 200) -> 6 cells away = 30 ft
				// - goblin-hidden-tok: hidden token at (15000, 200) -> 745 ft (out of range if leaked!)
				// - goblin-secret: hidden combatant token at (700, 200)
				const tokRes = await sendAndWait(gm, "scene-doc:create", {
					sceneId,
					collection: "tokens",
					docs: [
						{ x: 100, y: 200, width: 1, height: 1, characterId: "archer", name: "Archer" },
						{ x: 4100, y: 200, width: 1, height: 1, characterId: "goblin-far", name: "Goblin Far" },
						{ x: 700, y: 200, width: 1, height: 1, characterId: "goblin-wall", name: "Goblin Wall" },
						{ x: 15000, y: 200, width: 1, height: 1, characterId: "goblin-hidden-tok", name: "Hidden Tok", hidden: true },
						{ x: 700, y: 200, width: 1, height: 1, characterId: "goblin-secret", name: "Secret" },
					],
				});
				expect(tokRes.type).toBe("command:accepted");
				const [, farTokenId] = tokRes.payload.ids as string[];

				// Player tries to spoof distanceFeet: 30 against goblin-far (actually 200 ft away on map)
				const spoofDist = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-far", distanceFeet: 30 },
				});
				expect(spoofDist.type).toBe("command:accepted");
				const spoofEv = await player.waitFor(
					(m) => m.type === "check:resolved" && m.eventId > noMapEv.eventId,
				);
				const spoofRes = spec.parseCheckResult(spoofEv.payload.result);
				expect(spoofRes.distanceFeet).toBe(200);
				expect(spoofRes.rangeBand).toBe("long");
				expect(spoofRes.mode).toBe("disadvantage");

				// Move goblin-far to 650 ft (13100px = 130 cells -> 650 ft > 600 ft max):
				// Player spoofing distanceFeet: 30 MUST be rejected!
				const moveFar = await sendAndWait(gm, "scene-doc:update", {
					sceneId,
					collection: "tokens",
					docs: [{ id: farTokenId, x: 13100, y: 200 }],
				});
				expect(moveFar.type).toBe("command:accepted");
				const outOfRange = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-far", distanceFeet: 30 },
				});
				expect(outOfRange.type).toBe("command:rejected");
				expect(outOfRange.payload.message).toContain("out of weapon range");

				// Place a solid blocking wall at x=500 from y=0..600 between archer (100,200) and goblin-wall (700,200)
				const wallCreate = await sendAndWait(gm, "scene-doc:create", {
					sceneId,
					collection: "walls",
					docs: [{ c: [500, 0, 500, 600], move: "normal", sight: "normal" }],
				});
				expect(wallCreate.type).toBe("command:accepted");
				const wallId = (wallCreate.payload.ids as string[])[0]!;

				// Player spoofing cover: "none" MUST be rejected for total cover!
				const totalBlocked = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-wall", cover: "none" },
				});
				expect(totalBlocked.type).toBe("command:rejected");
				expect(totalBlocked.payload.message).toContain("Total cover");

				// Shorten wall to y=0..250 -> half cover (2 corners blocked). Player spoofing cover: "none" still gets "half"!
				const shortenWall = await sendAndWait(gm, "scene-doc:update", {
					sceneId,
					collection: "walls",
					docs: [{ id: wallId, c: [500, 0, 500, 250] }],
				});
				expect(shortenWall.type).toBe("command:accepted");
				const halfBlocked = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-wall", cover: "none" },
				});
				expect(halfBlocked.type).toBe("command:accepted");
				const halfEv = await player.waitFor(
					(m) => m.type === "check:resolved" && m.eventId > spoofEv.eventId,
				);
				const halfRes = spec.parseCheckResult(halfEv.payload.result);
				expect(halfRes.distanceFeet).toBe(30);
				expect(halfRes.cover).toBe("half");

				// Change wall to a HIDDEN full wall (hidden: true):
				// - Non-GM player MUST NOT be blocked or receive cover (no hidden wall leak!)
				// - GM shooting through the hidden wall IS blocked by total cover
				const hideWall = await sendAndWait(gm, "scene-doc:update", {
					sceneId,
					collection: "walls",
					docs: [{ id: wallId, hidden: true, c: [500, 0, 500, 600] }],
				});
				expect(hideWall.type).toBe("command:accepted");
				const playerHiddenWall = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-wall" },
				});
				expect(playerHiddenWall.type).toBe("command:accepted");
				const playerHiddenEv = await player.waitFor(
					(m) => m.type === "check:resolved" && m.eventId > halfEv.eventId,
				);
				expect(spec.parseCheckResult(playerHiddenEv.payload.result).cover).toBeUndefined();

				const gmHiddenWall = await sendAndWait(gm, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-wall" },
				});
				expect(gmHiddenWall.type).toBe("command:rejected");
				expect(gmHiddenWall.payload.message).toContain("Total cover");

				// Hidden token non-leakage:
				// goblin-hidden-tok's ONLY token is hidden at 745 ft (out of range).
				// Non-GM player sees no bound token -> falls back to manual distanceFeet: 30 without leaking hidden token!
				const hiddenTokShot = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-hidden-tok", distanceFeet: 30 },
				});
				expect(hiddenTokShot.type).toBe("command:accepted");
				const hiddenTokEv = await player.waitFor(
					(m) => m.type === "check:resolved" && m.eventId > playerHiddenEv.eventId,
				);
				expect(spec.parseCheckResult(hiddenTokEv.payload.result).distanceFeet).toBe(30);

				// Hidden encounter combatant: rejected with FORBIDDEN before spatial check!
				const secretTarget = await sendAndWait(player, "check:perform", {
					characterId: "archer",
					skillKey: "attack:longbow",
					options: { targetId: "goblin-secret" },
				});
				expect(secretTarget.type).toBe("command:rejected");
				expect(secretTarget.payload.code).toBe("FORBIDDEN");
			} finally {
				await Promise.all(sockets.map(closeWs));
				await server.stop(true);
				ctx.container.dbContext.sqlite.close();
			}
		});

		test("enforces per-target range/cover on multi-target activities, templates, metric Large tokens, and fallback boundaries", async () => {
			const ctx = await setupTestApp({
				ruleId: spec.ruleId,
				characters: [
					{ id: "hero", name: "Hero", kind: "pc", sheet: spec.createSheet() },
					{ id: "t-open", name: "Open Target", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 12 }) },
					{ id: "t-covered", name: "Covered Target", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 12 }) },
					{ id: "t-dup", name: "Duplicate Target", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 12 }) },
					{ id: "t-upper", name: "Upper Floor Target", kind: "npc", sheet: spec.createSheet({ armorClassOverride: 12 }) },
				],
				claims: [{ player: "p1", role: "pc", characterId: "hero" }],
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

				await sendAndWait(gm, "rule:action", {
					action: "encounter-start",
					input: {
						characterIds: ["hero", "t-open", "t-covered", "t-dup", "t-upper"],
					},
				});

				// Map with 2 levels (ground + floor-2), 100px = 5 ft
				const mapRes = await sendAndWait(gm, "scene-map:create", {
					name: "Activity Spatial Map",
					map: {
						grid: { type: "square", size: 100, distance: 5, units: "ft" },
						canvas: { width: 10000, height: 4000 },
						levels: [{ id: "floor-2", name: "2F", bottom: 10, top: 20 }],
					},
				});
				expect(mapRes.type).toBe("command:accepted");
				const sceneId = mapRes.payload.sessionSceneId as string;

				// Tokens:
				// - hero at (100, 200)
				// - t-open at (700, 200) -> 30 ft, clear
				// - t-covered at (4100, 200) -> 200 ft (long range for longbow), behind partial wall at x=3900
				// - t-dup has TWO visible tokens -> ambiguous, must fall back to manual
				// - t-upper on floor-2 -> cross-level, must fall back to manual
				await sendAndWait(gm, "scene-doc:create", {
					sceneId,
					collection: "tokens",
					docs: [
						{ x: 100, y: 200, width: 1, height: 1, characterId: "hero", name: "Hero" },
						{ x: 700, y: 200, width: 1, height: 1, characterId: "t-open", name: "Open" },
						{ x: 4100, y: 200, width: 1, height: 1, characterId: "t-covered", name: "Covered" },
						{ x: 900, y: 200, width: 1, height: 1, characterId: "t-dup", name: "Dup1" },
						{ x: 1100, y: 200, width: 1, height: 1, characterId: "t-dup", name: "Dup2" },
						{ x: 100, y: 200, width: 1, height: 1, levelId: "floor-2", characterId: "t-upper", name: "Upper" },
					],
				});

				// Partial wall right in front of t-covered at x=3900, y=0..250 -> half cover
				await sendAndWait(gm, "scene-doc:create", {
					sceneId,
					collection: "walls",
					docs: [{ c: [3900, 0, 3900, 250], move: "normal", sight: "normal" }],
				});

				// 1) Multi-target longbow activity-use with client spoofing distanceFeet: 30, cover: "none"
				const bowRes = await sendAndWait(player, "rule:action", {
					action: "activity-use",
					characterId: "hero",
					input: {
						source: { packId: spec.packId, entryId: spec.longbowEntryId },
						activityId: spec.longbowActivityId,
						targetIds: ["t-open", "t-covered"],
						distanceFeet: 30,
						cover: "none",
					},
				});
				expect(bowRes.type).toBe("command:accepted");
				const bowEv = await player.waitFor(
					(m) => m.type === "rule:event" && m.payload.kind === "activity-used",
				);
				const bowCard = spec.parseActivityCard(bowEv.payload.payload);
				const openAtk = bowCard.attacks.find((a) => a.characterId === "t-open");
				const covAtk = bowCard.attacks.find((a) => a.characterId === "t-covered");
				expect(openAtk?.rangeBand).toBe("normal");
				expect(openAtk?.cover).toBeUndefined();
				expect(covAtk?.rangeBand).toBe("long");
				expect(covAtk?.mode).toBe("disadvantage");
				expect(covAtk?.cover).toBe("half");

				// 2) Fire Bolt (range 120 ft) against t-covered (200 ft away) rejected even when spoofing distanceFeet: 30!
				const boltTooFar = await sendAndWait(player, "rule:action", {
					action: "activity-use",
					characterId: "hero",
					input: {
						source: { packId: spec.packId, entryId: spec.fireBoltEntryId },
						activityId: spec.fireBoltActivityId,
						targetIds: ["t-covered"],
						distanceFeet: 30,
					},
				});
				expect(boltTooFar.type).toBe("command:rejected");
				expect(boltTooFar.payload.message).toContain("out of activity range");

				// 3) Fireball template placed at 200 ft (> 150 ft range): rejected even if client sends distanceFeet: 30!
				const farTpl = await sendAndWait(player, "scene-doc:create", {
					sceneId,
					collection: "templates",
					docs: [{ x: 4150, y: 250, shape: "circle", distance: 20 }],
				});
				expect(farTpl.type).toBe("command:accepted");
				const fireballFar = await sendAndWait(player, "rule:action", {
					action: "activity-use",
					characterId: "hero",
					input: {
						source: { packId: spec.packId, entryId: spec.fireballEntryId },
						activityId: spec.fireballActivityId,
						templateId: (farTpl.payload.ids as string[])[0],
						distanceFeet: 30,
					},
				});
				expect(fireballFar.type).toBe("command:rejected");
				expect(fireballFar.payload.message).toContain("out of activity range");

				// 4) Duplicate bound tokens & cross-level targets fall back to manual distanceFeet
				const dupCheck = await sendAndWait(player, "check:perform", {
					characterId: "hero",
					skillKey: "attack:longbow",
					options: { targetId: "t-dup", distanceFeet: 250 },
				});
				expect(dupCheck.type).toBe("command:accepted");
				const dupEv = await player.waitFor((m) => m.type === "check:resolved");
				expect(spec.parseCheckResult(dupEv.payload.result).distanceFeet).toBe(250);

				const upperCheck = await sendAndWait(player, "check:perform", {
					characterId: "hero",
					skillKey: "attack:longbow",
					options: { targetId: "t-upper", distanceFeet: 180 },
				});
				expect(upperCheck.type).toBe("command:accepted");
				const upperEv = await player.waitFor(
					(m) => m.type === "check:resolved" && m.eventId > dupEv.eventId,
				);
				expect(spec.parseCheckResult(upperEv.payload.result).distanceFeet).toBe(180);

				// 5) Metric map (1.5m/cell) + adjacent Large (2x2) token: melee longsword succeeds (4.92 ft <= 5 ft)
				const metricMap = await sendAndWait(gm, "scene-map:create", {
					name: "Metric Large Map",
					map: {
						grid: { type: "square", size: 70, distance: 1.5, units: "m" },
						canvas: { width: 4000, height: 2000 },
					},
				});
				expect(metricMap.type).toBe("command:accepted");
				const metricSceneId = metricMap.payload.sessionSceneId as string;
				await sendAndWait(gm, "scene-doc:create", {
					sceneId: metricSceneId,
					collection: "tokens",
					docs: [
						{ x: 0, y: 0, width: 1, height: 1, characterId: "hero", name: "Hero" },
						{ x: 70, y: 0, width: 2, height: 2, characterId: "t-open", name: "Large Ogre" },
					],
				});
				const meleeLarge = await sendAndWait(player, "check:perform", {
					characterId: "hero",
					skillKey: "attack:longsword",
					options: { targetId: "t-open" },
				});
				expect(meleeLarge.type).toBe("command:accepted");
				const meleeEv = await player.waitFor(
					(m) => m.type === "check:resolved" && m.eventId > upperEv.eventId,
				);
				const meleeRes = spec.parseCheckResult(meleeEv.payload.result);
				expect(meleeRes.distanceFeet).toBeCloseTo(4.92, 2);
			} finally {
				await Promise.all(sockets.map(closeWs));
				await server.stop(true);
				ctx.container.dbContext.sqlite.close();
			}
		});
	});
}
