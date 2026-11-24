import { describe, expect, test } from "bun:test";
import {
	findCharacterCreationCapability,
	findSkillGrowthCapability,
} from "@/rules/capabilities";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";

describe("optional rule capabilities", () => {
	test("skill growth is only exposed by rules that implement it", () => {
		expect(findSkillGrowthCapability(new Coc7eRuleSystem())).not.toBeNull();
		expect(findSkillGrowthCapability(new Dnd5rRuleSystem())).toBeNull();
	});

	test("character creation rolls are only exposed by rules that implement them", () => {
		expect(findCharacterCreationCapability(new Coc7eRuleSystem())).not.toBeNull();
		expect(findCharacterCreationCapability(new Dnd5rRuleSystem())).toBeNull();
	});

	test("rule actions of the other rule are unsupported rather than invalid", async () => {
		const runtime = {
			isGm: true,
			requested: false,
			hidden: false,
			random: { random: () => 0.5, randomInt: (min: number) => min },
			ruleState: null,
			findCharacter: async () => null,
			recentCheckEvents: async () => [],
		};
		for (const rule of [new Coc7eRuleSystem(), new Dnd5rRuleSystem()]) {
			await expect(
				rule.applyRuleAction({ action: "no-such-action" }, runtime as never),
			).rejects.toMatchObject({ code: "RULE_ACTION_UNSUPPORTED" });
		}
	});
});
