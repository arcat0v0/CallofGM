import { daggerheart } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";

export type FindCatalogEntry = (
	ref: daggerheart.EntryReference,
) => Promise<{ type: string; data: unknown } | null>;

export async function loadCharacterCatalog(
	input: unknown,
	findEntry: FindCatalogEntry,
) {
	const catalog = new Map<string, { type: string; data: unknown }>();
	const seen = new Set<string>();
	const load = async (value: unknown): Promise<void> => {
		const ref = daggerheart.EntryReference.safeParse(value);
		if (ref.success) {
			const key = daggerheart.creationKey(ref.data);
			if (seen.has(key)) return;
			seen.add(key);
			const row = await findEntry(ref.data);
			if (!row) return;
			catalog.set(key, row);
			if (row.type === "class")
				await load(daggerheart.ClassEntry.parse(row.data).domains);
		} else if (value && typeof value === "object") {
			await Promise.all(Object.values(value).map(load));
		}
	};
	await load(input);
	return catalog;
}

export async function validateGuidedCreation(
	sheet: daggerheart.CharacterSheet,
	findEntry: FindCatalogEntry,
) {
	const catalog = await loadCharacterCatalog(
		{
			class: sheet.class,
			subclass: sheet.subclass,
			ancestry: sheet.ancestry,
			community: sheet.community,
			primary: sheet.primaryWeapon,
			secondary: sheet.secondaryWeapon,
			armor: sheet.armor,
			cards: sheet.domainCards.loadout,
		},
		findEntry,
	);
	const errors = daggerheart.creationErrors(sheet, catalog);
	if (errors.length)
		throw new AppError("VALIDATION_FAILED", "匕首之心建卡选项无效", 400, {
			fields: errors,
		});
	return daggerheart.createGuidedSheet(sheet, catalog);
}
