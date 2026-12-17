import { getDndCatalog } from "./content-catalog";
import { dnd5r } from "@cogm/shared";
import { t, translateOr } from "@/i18n";

export type DndSheet = dnd5r.CharacterSheet;
export type DndAbility = dnd5r.Ability;
export type DndSkill = dnd5r.Skill;

export const ABILITIES = dnd5r.ABILITIES;
export const SKILLS = Object.keys(dnd5r.SKILLS) as DndSkill[];

export function abilityLabel(ability: string): string {
	return t(`dnd5r.ability.${ability}`);
}

export function skillLabel(skill: string): string {
	return t(`dnd5r.skill.${skill}`);
}

export function classLabel(sheet: DndSheet): string {
	return sheet.classId === "custom"
		? (sheet.className ?? t("dnd5r.custom.class"))
		: (getDndCatalog().classes[sheet.classId]?.name ?? sheet.className ?? unavailableEntry());
}

export function speciesLabel(sheet: DndSheet): string {
	return sheet.speciesId === "custom"
		? (sheet.speciesName ?? t("dnd5r.custom.species"))
		: (getDndCatalog().species[sheet.speciesId]?.name ?? sheet.speciesName ?? unavailableEntry());
}

export function backgroundLabel(sheet: DndSheet): string {
	return sheet.backgroundId === "custom"
		? (sheet.backgroundName ?? t("dnd5r.custom.background"))
		: (getDndCatalog().backgrounds[sheet.backgroundId]?.name ?? sheet.backgroundName ?? unavailableEntry());
}

export function conditionLabel(condition: string): string {
	return t(`dnd5r.condition.${condition}`);
}

export function damageLabel(damage: string): string {
	return t(`dnd5r.damage.${damage}`);
}

export function checkLabel(key: string): string {
	if (key === "initiative") {
		return t("dnd5r.check.initiative");
	}
	if (key === "death") {
		return t("dnd5r.check.death");
	}
	const separator = key.indexOf(":");
	const kind = key.slice(0, separator);
	const id = separator >= 0 ? key.slice(separator + 1) : "";
	if (kind === "ability" && dnd5r.Ability.safeParse(id).success) {
		return t("dnd5r.check.ability", { name: abilityLabel(id) });
	}
	if (kind === "skill" && dnd5r.Skill.safeParse(id).success) {
		return skillLabel(id);
	}
	if (kind === "save" && dnd5r.Ability.safeParse(id).success) {
		return t("dnd5r.check.save", { name: abilityLabel(id) });
	}
	if (kind === "attack" && id) {
		return getDndCatalog().weapons[id]?.name ?? t("dnd5r.check.kind.attack");
	}
	return t("dnd5r.check.d20");
}

export function signed(value: number): string {
	return value >= 0 ? `+${value}` : String(value);
}

export function rechargeLabel(recharge: string): string {
	return t(`dnd5r.recharge.${recharge}`);
}

export function sourceTitle(url: string): string {
	return url === dnd5r.SRD_URL
		? t("dnd5r.source.srd")
		: t("dnd5r.source.basicRules");
}

export function unavailableEntry(): string {
	return t("contentPacks.unknownEntry");
}

const bundledToolIds: Readonly<Record<string, string>> = {
	"art:calligrapher": "phbtulCalligraph",
	herb: "phbtulHerbalismK",
	thief: "phbtulThievesToo",
};

export function toolProficiencyLabel(id: string, catalog: dnd5r.DndCatalog, packId?: string): string {
	const local = catalog.entries.get(id) ?? (packId && catalog.entries.get(packId + "/" + id));
	const bundledId = bundledToolIds[id];
	const bundled = bundledId && catalog.entries.get(dnd5r.SRD_PACK_ID + "/" + bundledId);
	if (local && local.type === "tool") return local.name;
	return bundled && bundled.type === "tool" ? bundled.name : t("dnd5r.guide.unknownTool");
}

export function spellDetails(spell: dnd5r.DndCatalog["spells"][string] | undefined): string | null {
	if (!spell) return null;
	return t("dnd5r.spells.level", { level: spell.level }) + " · " + t("dnd5r.school." + spell.school);
}

export function weaponDetails(weapon: dnd5r.WeaponEntry): string {
	const properties = weapon.properties.map((property) =>
		translateOr("dnd5r.weapon.property." + property, "")).filter(Boolean).join(t("common.listSeparator"));
	return [
		t("dnd5r.weapon.category." + weapon.category),
		t("dnd5r.weapon.kind." + weapon.kind),
		weapon.damage.count + "d" + weapon.damage.sides + " " + damageLabel(weapon.damage.type),
		properties || (weapon.mastery && translateOr("dnd5r.weapon.mastery." + weapon.mastery, "")),
	].filter(Boolean).join(" · ");
}

export function activityLabel(type: string, name = type): string {
	if (name === "GM Adjudication") return t("dndManualCast.adjudication");
	if (name === "Deflect Attack") return t("dndManualCast.deflectAttack");
	return name === type ? t("dnd5r.activity." + type) : name;
}
