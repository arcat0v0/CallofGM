import { contentEntrySchemas } from "./content";
import { Activity } from "./content/activities";
import type { CatalogRow, DndCatalog } from "./content-catalog";
import type { CharacterSheet } from "./sheet";

export interface LegacyAmmoFallback {
	readonly entryId: string;
	readonly defaultName: string;
	readonly aliases: readonly string[];
}

export interface ResolvedAmmo {
	readonly key: string;
	readonly name: string;
	matches(inventoryName: string): boolean;
}

export const LEGACY_AMMO_FALLBACKS: readonly LegacyAmmoFallback[] = [
	{
		entryId: "phbamoArrows0000",
		defaultName: "Arrows",
		aliases: ["arrow", "arrows", "箭", "箭矢", "弓箭"],
	},
	{
		entryId: "phbamoBolts00000",
		defaultName: "Crossbow Bolts",
		aliases: [
			"bolt",
			"bolts",
			"crossbow bolt",
			"crossbow bolts",
			"弩矢",
			"弩箭",
		],
	},
	{
		entryId: "phbamoBulletsSli",
		defaultName: "Sling Bullets",
		aliases: [
			"sling bullet",
			"sling bullets",
			"bullets, sling",
			"bullet, sling",
			"投石索弹丸",
			"投石索子弹",
			"弹丸",
		],
	},
	{
		entryId: "phbamoNeedles000",
		defaultName: "Blowgun Needles",
		aliases: [
			"blowgun needle",
			"blowgun needles",
			"needle",
			"needles",
			"吹箭",
			"吹箭针",
			"吹矢",
			"吹管针",
		],
	},
];

export function normalizeAmmoName(name: string): string {
	return name.trim().toLowerCase().replace(/\s+/g, " ");
}

const fallbackByEntryId = new Map<string, LegacyAmmoFallback>(
	LEGACY_AMMO_FALLBACKS.map((entry) => [entry.entryId, entry]),
);

const fallbackByAlias = new Map<string, LegacyAmmoFallback>(
	LEGACY_AMMO_FALLBACKS.flatMap((entry) =>
		entry.aliases.map((alias) => [normalizeAmmoName(alias), entry] as const),
	),
);

function isAmmoConsumable(row: CatalogRow): boolean {
	if (row.type !== "consumable") return false;
	const parsed = contentEntrySchemas.consumable.safeParse(row.data);
	return !parsed.success || parsed.data.category === "ammo";
}

function findCatalogAmmoRow(
	entries: ReadonlyMap<string, CatalogRow>,
	fallback: LegacyAmmoFallback,
	preferredPackId?: string,
): CatalogRow | undefined {
	const accepted = new Set(fallback.aliases.map(normalizeAmmoName));
	let secondary: CatalogRow | undefined;
	for (const row of entries.values()) {
		if (!isAmmoConsumable(row)) continue;
		if (!accepted.has(normalizeAmmoName(row.name))) continue;
		if (preferredPackId && row.packId === preferredPackId) return row;
		secondary ??= row;
	}
	return secondary;
}

export function registerLegacyAmmoFallbacks(
	byRef: Map<string, CatalogRow>,
	rows: readonly CatalogRow[],
) {
	for (const row of rows) {
		if (
			!row.data ||
			typeof row.data !== "object" ||
			!("activities" in row.data)
		)
			continue;
		const parsed = Activity.array().safeParse(
			(row.data as { activities?: unknown }).activities ?? [],
		);
		if (!parsed.success) continue;
		for (const activity of parsed.data) {
			for (const cost of activity.consumption ?? []) {
				if (cost.type !== "ammo" || !cost.item) continue;
				const fallback = fallbackByEntryId.get(cost.item.entryId);
				if (!fallback) continue;
				const packId = cost.item.packId ?? row.packId;
				const refKey = packId + "/" + cost.item.entryId;
				if (byRef.has(refKey)) continue;
				const matched = findCatalogAmmoRow(byRef, fallback, packId);
				byRef.set(
					refKey,
					matched ?? {
						packId,
						entryId: cost.item.entryId,
						name: fallback.defaultName,
						type: "consumable",
						data: { category: "ammo", destroyOnDepletion: false },
					},
				);
			}
		}
	}
}

export function resolveAmmo(
	catalog: DndCatalog,
	ref: { packId?: string; entryId: string },
	fallbackPackId?: string,
): ResolvedAmmo | undefined {
	const packId = ref.packId ?? fallbackPackId;
	const directKey = packId ? packId + "/" + ref.entryId : ref.entryId;
	const directRow = catalog.entries.get(directKey);
	const fallbackById = fallbackByEntryId.get(ref.entryId);
	if (directRow) {
		const family =
			fallbackById ?? fallbackByAlias.get(normalizeAmmoName(directRow.name));
		const accepted = new Set<string>([
			normalizeAmmoName(directRow.name),
			...(family?.aliases.map(normalizeAmmoName) ?? []),
		]);
		return {
			key: directRow.packId + "/" + directRow.entryId,
			name: directRow.name,
			matches: (inventoryName) =>
				accepted.has(normalizeAmmoName(inventoryName)),
		};
	}
	if (!fallbackById) return undefined;
	const matched = findCatalogAmmoRow(catalog.entries, fallbackById, packId);
	const name = matched?.name ?? fallbackById.defaultName;
	const key = matched ? matched.packId + "/" + matched.entryId : directKey;
	const accepted = new Set<string>([
		normalizeAmmoName(name),
		...fallbackById.aliases.map(normalizeAmmoName),
	]);
	return {
		key,
		name,
		matches: (inventoryName) => accepted.has(normalizeAmmoName(inventoryName)),
	};
}

export function remainingInventory(
	sheet: CharacterSheet,
	catalog: DndCatalog,
	ammoSpent: Readonly<Record<string, number>> = {},
) {
	const pools: { matches: (name: string) => boolean; remaining: number }[] = [];
	for (const [key, spent] of Object.entries(ammoSpent)) {
		if (spent <= 0) continue;
		const slash = key.indexOf("/");
		const ref =
			slash >= 0
				? { packId: key.slice(0, slash), entryId: key.slice(slash + 1) }
				: { entryId: key };
		const resolved = resolveAmmo(catalog, ref);
		if (resolved) pools.push({ matches: resolved.matches, remaining: spent });
	}
	if (!pools.length) return sheet.inventory;
	return sheet.inventory.map((item) => {
		let quantity = item.quantity;
		for (const pool of pools) {
			if (pool.remaining <= 0 || quantity <= 0) continue;
			if (!pool.matches(item.name)) continue;
			const deduct = Math.min(quantity, pool.remaining);
			quantity -= deduct;
			pool.remaining -= deduct;
		}
		return quantity === item.quantity ? item : { ...item, quantity };
	});
}

export function remainingAmmo(
	sheet: CharacterSheet,
	catalog: DndCatalog,
	ref: { packId?: string; entryId: string },
	fallbackPackId?: string,
	ammoSpent: Readonly<Record<string, number>> = {},
): { key: string; name: string; remaining: number } | undefined {
	const resolved = resolveAmmo(catalog, ref, fallbackPackId);
	if (!resolved) return undefined;
	const remaining = remainingInventory(sheet, catalog, ammoSpent)
		.filter(({ name }) => resolved.matches(name))
		.reduce((sum, item) => sum + item.quantity, 0);
	return { key: resolved.key, name: resolved.name, remaining };
}
