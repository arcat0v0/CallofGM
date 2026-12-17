export * from "./content";
export * from "./catalog";
export * from "./derive";
export * from "./gameplay";
export * from "./sheet";
export * from "./state";
export * from "./measurement";
export * from "./senses";
export * from "./progression";
export * from "./runtime-activities";
export * from "./runtime-effects";
export * from "./projectiles";
export * from "./catalog-refs";
export type { CatalogRow, DndCatalog } from "./content-catalog";
export { createCatalog, emptyCatalog } from "./content-catalog";
export * from "./spell-slots";

export const automationLevels = [
	{
		id: "full",
		label: "全自动",
		description: "自动结算攻击、豁免、伤害和专注。",
	},
];
