import { catalogNameAlt } from "./content-catalog";
import { dnd5r } from "@cogm/shared";
import { t } from "@/i18n";
import type { CatalogPickerItem } from "./catalog-picker";

export const FEAT_CATEGORIES = [
	"origin",
	"general",
	"fighting-style",
	"epic-boon",
].map((value) => ({
	value,
	label: t(`dnd5r.reference.featCategory.${value}`),
}));

export function featItems(
	catalog: dnd5r.DndCatalog,
	level: number,
): CatalogPickerItem[] {
	return [
		...new Map(catalog.feats.map((entry) => [entry.originalName ?? entry.name, entry])).values(),
	]
		.filter(({ category }) =>
			FEAT_CATEGORIES.some(({ value }) => value === category),
		)
		.map(({ name, originalName, nameAlt, category, level: minimumLevel, prerequisite }) => ({
			id: originalName ?? name,
			alias: nameAlt,
			name,
			category,
			disabled: level < minimumLevel,
			badge:
				level < minimumLevel
					? t("dnd5r.reference.levelRequired", { level: minimumLevel })
					: undefined,
			meta: `${t(`dnd5r.reference.featCategory.${category}`)} · ${t("dnd5r.reference.minimumLevel", { level: minimumLevel })}${prerequisite ? ` · ${prerequisite}` : ""}`,
		}));
}

export function gearItems(catalog: dnd5r.DndCatalog): CatalogPickerItem[] {
	return [
		...new Map(catalog.gear.map((entry) => [entry.originalName ?? entry.name, entry])).values(),
	].map(({ name, originalName, nameAlt, weight, priceGp }) => ({
		id: originalName ?? name,
			alias: nameAlt,
		name,
		meta: `${t("dnd5r.reference.weight", { value: weight ?? "—" })} · ${t("dnd5r.reference.cost", { value: priceGp === undefined ? "—" : Math.round(priceGp * 100) })}`,
	}));
}

export function creatureItems(catalog: dnd5r.DndCatalog): CatalogPickerItem[] {
	return Object.entries(catalog.creatures).map(([id, creature]) => {
		const importable = Boolean(creature.abilities && creature.maxHp);
		return {
			id,
			name: creature.name,
			alias: catalogNameAlt(catalog, "creatureId", id),
			meta: creature.cr ? `CR ${creature.cr}` : "CR —",
			disabled: !importable,
			badge: importable
				? t("dnd5r.reference.importable")
				: t("dnd5r.reference.referenceOnly"),
		};
	});
}
