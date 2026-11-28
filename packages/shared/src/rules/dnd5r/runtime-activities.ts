import { z } from "zod";
import type { TemplateShape } from "../../map/template";
import { Activity, type Activity as ActivityData } from "./content/activities";
import { contentEntrySchemas } from "./content";
import { type DndCatalog, type CatalogRow } from "./content-catalog";
import { catalogRef, type SheetCatalogRef } from "./catalog-refs";
import { type CharacterSheet } from "./sheet";
import { classProfiles } from "./multiclass";
import { DamageType } from "./gameplay";

export const ActivityCard = z.object({
	actor: z.string(),
	targets: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
	entry: z.string(),
	activity: z.string(),
	entryKey: z.string().optional(),
	activityId: z.string().optional(),
	type: z.enum(["attack", "damage", "heal", "save", "check", "utility"]),
	description: z.string().optional(),
	slotLevel: z.number().int().optional(),
	onSave: z.enum(["none", "half", "full"]).optional(),
	automated: z.boolean().optional(),
	resolved: z.array(z.object({
		characterId: z.string(),
		name: z.string(),
		damage: z.number().optional(),
		save: z.object({ total: z.number(), success: z.boolean(), dc: z.number().optional() }).optional(),
		pending: z.boolean().optional(),
		reaction: z.string().optional(),
	})).optional(),
	attacks: z.array(
		z.object({
			characterId: z.string().optional(),
			name: z.string().optional(),
			rolls: z.array(z.number()),
			total: z.number(),
			hit: z.boolean().optional(),
			critical: z.boolean(),
		}),
	),
	rolls: z.array(
		z.object({
			type: z.union([DamageType, z.enum(["hp", "tempHp", "utility"])]),
			dice: z.array(z.number()),
			total: z.number(),
			critical: z.boolean().optional(),
		}),
	),
	requests: z.array(
		z.object({
			id: z.string(),
			characterId: z.string(),
			name: z.string(),
			skillKey: z.string(),
			dc: z.number().optional(),
		}),
	),
});
export type ActivityCard = z.infer<typeof ActivityCard>;

export interface ActivityChoice {
	row: CatalogRow;
	id: string;
	activity: ActivityData;
	spellLevel?: number;
}

export function entryActivities(row: CatalogRow): ActivityChoice[] {
	const object =
		row.data && typeof row.data === "object"
			? (row.data as Record<string, unknown>)
			: {};
	const raw = Activity.array().safeParse(object.activities ?? []);
	const spell =
		row.type === "spell"
			? contentEntrySchemas.spell.safeParse(row.data).data
			: undefined;
	const activity = (value: ActivityData) => ({
		...value,
		target: value.target ?? spell?.target,
		range: value.range ?? spell?.range,
		activation: value.activation ?? spell?.activation,
		duration: value.duration ?? spell?.duration,
	});
	const choices: ActivityChoice[] = (raw.data ?? []).map((value) => ({
		row,
		id: value.id,
		activity: activity(value),
		spellLevel: spell?.level,
	}));
	if (row.type === "monster") {
		const monster = contentEntrySchemas.monster.safeParse(row.data).data;
		if (monster) {
			for (const [group, actions] of Object.entries({
				actions: monster.actions,
				bonus: monster.bonusActions,
				reactions: monster.reactions,
				legendary: monster.legendaryActions,
				lair: monster.lairActions,
				traits: monster.traits,
			}))
				for (const action of actions ?? [])
					for (const value of action.activities ?? []) {
						choices.push({
							row,
							id: group + ":" + action.id + ":" + value.id,
							activity: { ...value, name: value.name ?? action.name },
							spellLevel: undefined,
						});
					}
		}
	}
	return choices.filter(({ activity }) => activity.type !== "summon");
}

export function sheetActivities(sheet: CharacterSheet, catalog: DndCatalog) {
	const rows = new Map<string, CatalogRow>();
	const add = (ref: SheetCatalogRef | undefined) => {
		if (!ref || !("packId" in ref)) return;
		const key = ref.packId + "/" + ref.entryId;
		const row = catalog.entries.get(key);
		if (row) rows.set(key, row);
		return row;
	};
	const addWithin = (
		row: CatalogRow,
		ref: { packId?: string; entryId: string },
	) => add({ packId: ref.packId ?? row.packId, entryId: ref.entryId });
	for (const id of sheet.spellIds) add(catalogRef("spellIds", id));
	for (const id of sheet.weaponIds) add(catalogRef("weaponIds", id));
	if (sheet.armorId) add(catalogRef("armorId", sheet.armorId));
	if (sheet.creatureId) add(catalogRef("creatureId", sheet.creatureId));
	const cls = add(catalogRef("classId", sheet.classId));
	for (const { row, selection, data, subclass } of classProfiles(sheet, catalog)) {
		for (const level of [...data.levels, ...subclass?.levels ?? []])
			if (level.level <= selection.level)
				for (const ref of level.features ?? []) addWithin(row, ref);
		if (selection.subclass) add(selection.subclass);
	}
	const species = add(catalogRef("speciesId", sheet.speciesId));
	const background = add(catalogRef("backgroundId", sheet.backgroundId));
	if (cls && !sheet.classLevels) {
		const parsed = contentEntrySchemas.class.safeParse(cls.data).data;
		for (const level of parsed?.levels ?? [])
			if (level.level <= sheet.level)
				for (const ref of level.features ?? []) addWithin(cls, ref);
	}
	if (species) {
		for (const ref of contentEntrySchemas.species.safeParse(species.data).data
			?.features ?? [])
			addWithin(species, ref);
	}
	if (background) {
		const feat = contentEntrySchemas.background.safeParse(background.data).data
			?.feat;
		if (feat) addWithin(background, feat);
	}
	const inventory = new Set(sheet.inventory.map(({ name }) => name));
	const feats = new Set(sheet.feats);
	for (const row of catalog.entries.values()) {
		if (
			(row.type === "feat" && feats.has(row.originalName ?? row.name)) ||
			([
				"equipment",
				"weapon",
				"tool",
				"consumable",
				"loot",
				"container",
			].includes(row.type) &&
				inventory.has(row.originalName ?? row.name))
		) {
			add(row);
		}
		if (row.type === "subclass" && !sheet.classLevels && cls && (row.originalName ?? row.name) === sheet.subclass) {
			const subclass = contentEntrySchemas.subclass.safeParse(row.data).data;
			if (
				subclass?.class.entryId !== cls.entryId ||
				(subclass.class.packId ?? row.packId) !== cls.packId
			)
				continue;
			add(row);
			for (const level of subclass.levels)
				if (level.level <= sheet.level)
					for (const ref of level.features ?? []) addWithin(row, ref);
		}
	}
	return [...rows.values()].flatMap(entryActivities);
}

export function remainingInventory(
	sheet: CharacterSheet,
	catalog: DndCatalog,
	ammoSpent: Readonly<Record<string, number>> = {},
) {
	const spentByName = new Map<string, number>();
	for (const [key, spent] of Object.entries(ammoSpent)) {
		const row = catalog.entries.get(key);
		if (row) {
			const name = row.originalName ?? row.name;
			spentByName.set(name, (spentByName.get(name) ?? 0) + spent);
		}
	}
	return sheet.inventory.map((item) => {
		const spent = spentByName.get(item.name) ?? 0;
		if (!spent) return item;
		spentByName.set(item.name, Math.max(0, spent - item.quantity));
		return { ...item, quantity: Math.max(0, item.quantity - spent) };
	});
}

export function activityTemplate(activity: ActivityData) {
	const template = activity.target?.template;
	if (!template) return;
	const shape: TemplateShape =
		template.shape === "cone"
			? "cone"
			: template.shape === "line" || template.shape === "wall"
				? "ray"
				: template.shape === "cube" ||
					  template.shape === "rectangle" ||
					  template.shape === "square"
					? "rect"
					: "circle";
	const factor = { foot: 1, mile: 5280, meter: 3.28084, kilometer: 3280.84 }[
		template.unit
	];
	const size = template.size * factor;
	const width =
		template.width === undefined ? undefined : template.width * factor;
	if (shape === "rect") {
		const short = width ?? size;
		return {
			shape,
			distance: Math.hypot(size, short),
			direction: (Math.atan2(short, size) * 180) / Math.PI,
		};
	}
	return {
		shape,
		distance: size,
		width: shape === "ray" ? (width ?? 5) : width,
		angle: shape === "cone" ? 53.13 : undefined,
	};
}
