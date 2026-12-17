import { expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import { resolveWeaponSnapshot, rollCoc7eWeaponDamage } from "@/rules/coc7e/combat";

const random = { random: () => 0.5, randomInt: (min: number) => min };
const system = new Coc7eRuleSystem();

test("CoC catalogue damage rolls for every range tier, including manual effects", () => {
	for (const definition of coc7e.COC7E_WEAPONS) {
		const sheet = coc7e.normalizeCoc7eSheet({
			attributes: { str: 70, con: 60, siz: 60, dex: 50, app: 50, int: 50, pow: 50, edu: 50, luck: 50 },
			skills: {},
			weapons: [coc7e.coc7eWeaponFromCatalog(definition)],
		});
		const actor = {
			id: "actor", name: "Tester", kind: "pc" as const, sheet,
			state: system.initializeSessionState(sheet, { sessionId: "test", characterId: "actor" }),
		};
		expect(sheet.weapons[0]?.ammo).toBe(definition.ammo);
		const snapshot = resolveWeaponSnapshot(actor, 0);
		const { bands, isShotgun } = coc7e.parseCoc7eWeaponRanges(snapshot.range, 70);
		const parts = isShotgun ? coc7e.parseCoc7eShotgunDamages(snapshot.damage) : [snapshot.damage];
		if (isShotgun) expect(parts).toHaveLength(bands.length);
		for (const damage of parts) {
			for (const extreme of [false, true]) {
				const rolled = rollCoc7eWeaponDamage(
					{ ...snapshot, damage }, "+1d4", { extreme, impale: extreme && snapshot.impale }, random,
				);
				expect(rolled.rawTotal).toBeGreaterThanOrEqual(0);
				if (damage === "眩晕") expect(rolled.rawTotal).toBe(0);
				if (/眩晕|燃烧|码/.test(damage)) expect(rolled.detail).toContain("主持人裁定");
			}
		}
	}
});

test("explicit weapon units and two-tier shotgun boundaries use map meters", () => {
	expect(coc7e.parseCoc7eWeaponRanges("STR英尺", 60).bands).toEqual([18.29]);
	expect(coc7e.parseCoc7eWeaponRanges("STR码", 60).bands).toEqual([54.86]);
	expect(coc7e.parseCoc7eWeaponRanges("STR/5米", 60).bands).toEqual([12]);
	expect(coc7e.parseCoc7eWeaponRanges("15 码").bands).toEqual([13.72]);
	const band = (distanceMeters: number) => coc7e.evaluateCoc7eRangedBand({
		weaponRange: "5/10", weaponDamage: "4D6/1D6", fireMode: "single",
		attackerStr: 60, attackerDex: 50, distanceMeters,
	});
	expect(band(5).damageExpression).toBe("4D6");
	expect(band(5.01).damageExpression).toBe("1D6");
	expect(band(10).difficulty).toBe("regular");
	expect(band(10.01).outOfRange).toBe(true);
});
