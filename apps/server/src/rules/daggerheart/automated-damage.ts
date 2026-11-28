import { AUTOMATION_PROMPT_MS, daggerheart as dh, type AutomationWindow } from "@cogm/shared";
import { z } from "zod";
import type { RuleActionResult } from "../rule-system";
import { applyDamage, terminal } from "./resources";
import type { Character, Runtime } from "./roll";

const Input = z.object({ amount: z.number().int().nonnegative(), type: z.enum(["physical", "magic"]) });
type Damage = z.infer<typeof Input>;
const ARMOR = "daggerheart-armor";

export function automateDamage(
	target: Character, damage: Damage, runtime: Runtime,
	thresholds: Parameters<typeof applyDamage>[2] = target.sheet.damageThresholds,
): RuleActionResult<dh.SessionState> {
	if (runtime.automationLevel !== "auto-damage" || damage.amount === 0) return {};
	if (!runtime.hidden && target.kind === "pc" && armorAvailable(target, damage)) {
		return { automationWindows: [{
			id: runtime.newId?.() ?? crypto.randomUUID(), characterId: target.id,
			kind: ARMOR, label: "消耗 1 格护甲", expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS, data: damage,
		}] };
	}
	return apply(target, damage, false, runtime, thresholds);
}

export async function resolveArmorWindow(window: AutomationWindow, accepted: boolean, runtime: Runtime) {
	if (window.kind !== ARMOR) return {};
	const target = await runtime.findCharacter(window.characterId);
	if (!target || terminal(target.state)) return {};
	const damage = Input.parse(window.data);
	return apply(target, damage, accepted && armorAvailable(target, damage), runtime);
}

function armorAvailable(target: Character, damage: Damage) {
	return target.state.defenses[damage.type] !== "immune" &&
		target.state.armorSlotsUsed < target.state.armorSlots;
}

function apply(target: Character, damage: Damage, armor: boolean, runtime: Runtime, thresholds: Parameters<typeof applyDamage>[2] = target.sheet.damageThresholds): RuleActionResult<dh.SessionState> {
	const massive = dh.RuleState.safeParse(runtime.ruleState ?? {}).data?.massiveDamage === true;
	const outcome = applyDamage(target, { ...damage, direct: false, armor }, thresholds, massive && target.kind === "pc");
	return {
		mutations: [{ characterId: target.id, state: outcome.state, hints: [] }],
		events: [{ kind: "rule", ruleKind: "damage-applied", characterId: target.id, payload: outcome.result }],
	};
}
