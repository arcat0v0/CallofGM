/** Run with Bun. Tests the built-in catalogue against the real CoC action handler. */
import assert from "node:assert/strict";
import { coc7e } from "@cogm/shared";
import { Coc7eRuleSystem } from "@/rules/coc7e";

const rule = new Coc7eRuleSystem();
const summary = { weapons: 0, supported: 0, rejected: 0, fixedBurstRejections: 0, trials: 0 };
const attributes = { str: 70, con: 60, siz: 60, dex: 50, app: 50, int: 50, pow: 50, edu: 50, luck: 50 };
const flags = ["aiming", "largeTarget", "pointBlank", "cover", "movingTarget", "firingIntoMelee"] as const;
const presets = Array.from({ length: 2 ** flags.length }, (_, mask) =>
	coc7e.Coc7eRangedModifiers.parse(Object.fromEntries(flags.map((key, i) => [key, !!(mask & (1 << i))]))),
);

for (const entry of coc7e.COC7E_WEAPONS) {
	const weapon = coc7e.coc7eWeaponFromCatalog(entry);
	const caps = coc7e.coc7eWeaponCapabilities(weapon);
	assert(!caps.isCustomFallback, weapon.name);
	if (weapon.attacks === "1or3连射") assert.deepEqual(caps.allowedFireModes, ["single", "burst"]);
	if (["布置", "一次使用", "N/A"].includes(weapon.attacks)) assert.deepEqual(caps.allowedFireModes, ["single"]);
	const sheet = coc7e.normalizeCoc7eSheet({
		attributes, skills: { [weapon.skillKey]: 75 }, weapons: [weapon],
	});
	const actors = ["pc", "target"].map((id) => ({
		id, name: id, kind: "pc" as const, sheet,
		state: rule.initializeSessionState(sheet, { sessionId: "audit", characterId: id }),
	}));
	summary.weapons++;
	for (const fireMode of coc7e.Coc7eFireMode.options) {
		const context = weapon.name + " / " + fireMode;
		const issue = (options: Record<string, unknown>) => rule.applyRuleAction({
			action: "attack-start", characterId: "pc",
			input: { mode: "ranged", weaponIndex: 0, fireMode, targetCharacterId: "target", ...options },
		}, {
			isGm: false, requested: false, hidden: false, ruleState: null, now: 1000,
			random: { random: () => 0.3, randomInt: (lo, hi) => Math.min(hi, Math.max(lo, 3)) },
			newId: () => "audit",
			findCharacter: async (id) => actors.find((actor) => actor.id === id) ?? null,
			recentCheckEvents: async () => [],
		});
		if (!caps.allowedFireModes.includes(fireMode)) {
			await assert.rejects(async () => issue({}), { code: "FIRE_MODE_NOT_ALLOWED" }, context);
			summary.rejected++;
			continue;
		}
		summary.supported++;
		if (fireMode === "burst" && caps.fixedBurstRounds === 3) {
			await assert.rejects(async () => issue({ burstRounds: 2 }), { code: "FIRE_RATE_EXCEEDED" }, context);
			summary.fixedBurstRejections++;
		}
		const shotCount = fireMode === "multi_shot" ? caps.maxMultiShot : 1;
		const rounds = fireMode === "burst" ? caps.defaultBurstRounds : fireMode === "full_auto" ? 7 : 1;
		const expectedAmmo = weapon.ammo === null ? null : weapon.ammo - shotCount * rounds;
		await assert.rejects(async () => issue({ rangeBand: "out_of_range" }), { code: "OUT_OF_RANGE" }, context);
		for (const rangeBand of ["point_blank", "normal", "long", "extreme"] as const) {
			for (const modifiers of presets) {
				const score = Number(modifiers.aiming) + Number(modifiers.largeTarget)
					+ Number((rangeBand === "point_blank" || modifiers.pointBlank) && fireMode !== "thrown")
					- Number(modifiers.cover) - Number(modifiers.movingTarget) - Number(modifiers.firingIntoMelee)
					- Number(fireMode === "multi_shot");
				for (let adjustment = -2; adjustment <= 2; adjustment++) {
					const response = await issue({
						rangeBand, modifiers, shotCount,
						bonusDice: Math.max(0, adjustment), penaltyDice: Math.max(0, -adjustment),
					});
					const ranged = coc7e.readCoc7eRuleState(response.ruleState).attacks[0]?.ranged;
					assert(ranged, context);
					assert.equal(ranged.shots.length, shotCount, context);
					assert.equal(ranged.ammoAfter, expectedAmmo, context);
					if (expectedAmmo !== null) {
						assert.equal(response.mutations?.[0]?.state.weaponAmmo?.["0"], expectedAmmo, context);
					}
					for (const shot of ranged.shots) {
						assert.equal(shot.rangeBand, rangeBand, context);
						assert.equal(shot.roll.bonusDice - shot.roll.penaltyDice, Math.max(-2, Math.min(2, score + adjustment)), context);
					}
					summary.trials++;
				}
			}
		}
	}
}
console.log(JSON.stringify(summary));
