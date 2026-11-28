import { dnd5e } from "@cogm/shared";
import { useEffect, useState } from "react";
import { searchContentEntries } from "@/features/content-library/content-api";

type Option = { value: string; label: string };
export type CreationOptionKind =
	"class" | "race" | "background" | "spell" | "weapon";
export interface CreationOptionsSource {
	load(): Promise<Partial<Record<CreationOptionKind, Option[]>>>;
}

const builtInOptions = {
	class: dnd5e.CLASSES,
	race: dnd5e.RACES,
	background: dnd5e.BACKGROUNDS,
	spell: dnd5e.SPELLS,
	weapon: dnd5e.WEAPONS,
};

const fields = {
	class: "classId",
	race: "speciesId",
	background: "backgroundId",
	spell: "spellIds",
	weapon: "weaponIds",
} as const;
function optionId(
	kind: CreationOptionKind,
	entry: { packId: string; entryId: string },
) {
	return dnd5e.selectionId(fields[kind], entry);
}

export const contentLibraryOptions: CreationOptionsSource = {
	async load() {
		const options: Partial<Record<CreationOptionKind, Option[]>> = {};
		let cursor: string | null = null;
		do {
			const page = await searchContentEntries({
				ruleId: "dnd5e",
				cursor,
				limit: 100,
			});
			for (const entry of page.items) {
				const kind = (
					entry.type === "species" ? "race" : entry.type
				) as CreationOptionKind;
				if (
					Object.hasOwn(builtInOptions, kind) &&
					Object.hasOwn(builtInOptions[kind], optionId(kind, entry))
				)
					(options[kind] ??= []).push({
						value: optionId(kind, entry),
						label: entry.nameAlt ?? entry.name,
					});
			}
			cursor = page.nextCursor;
		} while (cursor);
		return options;
	},
};

export function useCreationOptions(
	source: CreationOptionsSource = contentLibraryOptions,
) {
	const [external, setExternal] = useState<Awaited<
		ReturnType<CreationOptionsSource["load"]>
	> | null>(null);
	useEffect(() => {
		let current = true;
		void source.load().then(
			(value) => {
				if (current) setExternal(value);
			},
			() => {
				if (current) setExternal({});
			},
		);
		return () => {
			current = false;
		};
	}, [source]);
	return {
		fallback:
			external !== null &&
			!Object.values(external).some((entries) => entries.length),
		options(kind: CreationOptionKind): Option[] {
			const labels = new Map(
				external?.[kind]?.map(({ value, label }) => [value, label]),
			);
			return Object.entries(builtInOptions[kind]).map(([value, entry]) => ({
				value,
				label: labels.get(value) ?? entry.name,
			}));
		},
	};
}
