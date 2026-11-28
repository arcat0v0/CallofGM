import { expect, test } from "bun:test";
import { dnd5r } from "@cogm/shared";
import { activityCost } from "@/rules/dnd5r/activity-panel";
import { dnd5rComponent } from "@/rules/dnd5r/component";
import { classLabel, spellDetails, weaponDetails } from "@/rules/dnd5r/labels";

test("sheet metadata localizes categories and hides unavailable references", () => {
	expect(spellDetails({ name: "Light", level: 0, school: "evocation", classes: [] })).toContain("塑能");
	expect(spellDetails(undefined)).toBeNull();
	expect(weaponDetails({
		name: "Longsword", category: "martial", kind: "melee",
		damage: { count: 1, sides: 8, type: "slashing" },
		properties: ["versatile", "unknown-flag"], mastery: "sap", flatDamage: 0,
	})).toBe("军用武器 · 近战 · 1d8 挥砍 · 两用");
	expect(classLabel(dnd5r.CharacterSheet.parse({ ...dnd5r.createBlankSheet(), classId: "unknown-class-id" })))
		.toBe("（无法识别的条目）");
});

test("activity costs use resource names and unnamed event activities use localized types", () => {
	const choice = {
		activity: dnd5r.Activity.parse({
			id: "start", type: "utility", consumption: [{ type: "resource", resourceId: "rage-pool", amount: 1 }],
		}),
	} as dnd5r.ActivityChoice;
	expect(activityCost(choice, undefined, { "rage-pool": { name: "Rage" } })).toBe("1 × Rage");
	expect(activityCost(choice)).toBe("1 × 资源");
	const card = {
		kind: "activity-used",
		payload: { actor: "Caster", entry: "Sacred Flame", type: "save", activity: "save", attacks: [], rolls: [], requests: [] },
	} as Parameters<NonNullable<typeof dnd5rComponent.formatRuleEvent>>[0];
	expect(dnd5rComponent.formatRuleEvent?.(card)?.body).toBe("Sacred Flame · 豁免");
	expect(dnd5rComponent.formatRuleEvent?.({
		...card, kind: "effect-applied", payload: { name: "Caster", effects: ["prone", "Bless"] },
	})?.body).toContain("倒地、Bless");
});
