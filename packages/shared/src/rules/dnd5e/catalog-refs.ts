import { z } from "zod";
import { ContentPackId } from "../../content-packs";
import { legacyCatalogIds } from "./legacy-catalog-ids";

export const SRD_PACK_ID = "dnd5e-srd";
export type CatalogField = keyof typeof legacyCatalogIds;
const maps: Record<
	CatalogField,
	Readonly<Record<string, string>>
> = legacyCatalogIds;
const fields = Object.keys(maps) as CatalogField[];
const aliases = new Map(
	fields.map(
		(field) =>
			[
				field,
				new Map(
					Object.entries(maps[field]).map(([id, entryId]) => [entryId, id]),
				),
			] as const,
	),
);

export const SheetCatalogRef = z.union([
	z.strictObject({
		packId: ContentPackId,
		entryId: z.string().min(1).max(128),
	}),
	z.strictObject({ customId: z.string().min(1).max(400) }),
]);
export type SheetCatalogRef = z.infer<typeof SheetCatalogRef>;

export function selectionId(field: CatalogField, ref: SheetCatalogRef): string {
	if ("customId" in ref) return ref.customId;
	const alias =
		ref.packId === SRD_PACK_ID
			? aliases.get(field)?.get(ref.entryId)
			: undefined;
	return alias ?? ref.packId + "/" + ref.entryId;
}

export function catalogRef(field: CatalogField, id: string): SheetCatalogRef {
	if (Object.hasOwn(maps[field], id))
		return { packId: SRD_PACK_ID, entryId: maps[field][id]! };
	const slash = id.indexOf("/");
	if (slash < 1) return { customId: id };
	const [packId, entryId] = [id.slice(0, slash), id.slice(slash + 1)];
	const candidate = SheetCatalogRef.safeParse({ packId, entryId });
	return candidate.success ? candidate.data : { customId: id };
}

export const SheetCatalogRefs = z.strictObject({
	classId: SheetCatalogRef,
	speciesId: SheetCatalogRef,
	backgroundId: SheetCatalogRef,
	armorId: SheetCatalogRef.nullable(),
	weaponIds: z.array(SheetCatalogRef).max(256),
	spellIds: z.array(SheetCatalogRef).max(256),
	creatureId: SheetCatalogRef.optional(),
});
export type SheetCatalogRefs = z.infer<typeof SheetCatalogRefs>;

export { legacyCatalogIds };
