import { dnd5e } from "@cogm/shared";
import { t } from "@/i18n";

export type DndSheet = dnd5e.CharacterSheet;
export function activityLabel(type: string, name = type): string {
	if (name === "GM Adjudication") return t("dndManualCast.adjudication");
	return name === type ? t("dnd5e.activity." + type) : name;
}
export type DndAbility = dnd5e.Ability;
export type DndSkill = dnd5e.Skill;

export const ABILITIES = dnd5e.ABILITIES;
export const SKILLS = Object.keys(dnd5e.SKILLS) as DndSkill[];

export function abilityLabel(ability: string): string {
	return t(`dnd5e.ability.${ability}`);
}

export function skillLabel(skill: string): string {
	return t(`dnd5e.skill.${skill}`);
}

export function classLabel(sheet: DndSheet): string {
	return sheet.classId === "custom"
		? (sheet.className ?? t("dnd5e.custom.class"))
		: (dnd5e.CLASSES[sheet.classId]?.name ?? sheet.classId);
}

export function raceLabel(sheet: DndSheet): string {
	return sheet.raceId === "custom"
		? (sheet.raceName ?? t("dnd5e.custom.race"))
		: (dnd5e.RACES[sheet.raceId]?.name ?? sheet.raceId);
}

export function backgroundLabel(sheet: DndSheet): string {
	return sheet.backgroundId === "custom"
		? (sheet.backgroundName ?? t("dnd5e.custom.background"))
		: (dnd5e.BACKGROUNDS[sheet.backgroundId]?.name ?? sheet.backgroundId);
}

export function conditionLabel(condition: string): string {
	return t(`dnd5e.condition.${condition}`);
}

export function damageLabel(damage: string): string {
	return t(`dnd5e.damage.${damage}`);
}

export function checkLabel(key: string): string {
	if (key === "initiative") {
		return t("dnd5e.check.initiative");
	}
	if (key === "death") {
		return t("dnd5e.check.death");
	}
	const [kind, id] = key.split(":");
	if (kind === "ability" && id) {
		return t("dnd5e.check.ability", { name: abilityLabel(id) });
	}
	if (kind === "skill" && id) {
		return skillLabel(id);
	}
	if (kind === "save" && id) {
		return t("dnd5e.check.save", { name: abilityLabel(id) });
	}
	if (kind === "attack" && id) {
		return dnd5e.WEAPONS[id]?.name ?? id;
	}
	return key;
}

export function signed(value: number): string {
	return value >= 0 ? `+${value}` : String(value);
}

export function rechargeLabel(recharge: string): string {
	return t(`dnd5e.recharge.${recharge}`);
}
