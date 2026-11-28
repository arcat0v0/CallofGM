import { createHash } from "node:crypto";
import { ContentEntry, dnd5r, type ContentEntryFailure } from "@cogm/shared";
import { ZodError } from "zod";
import type { ContentImportFile } from "@/modules/content-packs";

export type Row = Record<string, unknown>;
export type EntryType = keyof typeof dnd5r.contentEntrySchemas;
export type Draft = {
	id: unknown;
	name: unknown;
	type: EntryType;
	data: unknown;
};
export type Located = { value: unknown; source: string; line: number };
export type Convert = (input: unknown, source: string) => Draft | undefined;

export function record(value: unknown): Row {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Row)
		: {};
}

export function array(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

export function text(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function number(value: unknown): number | undefined {
	if (typeof value !== "number" && !text(value)) return undefined;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : undefined;
}

export function positive(value: unknown): number | undefined {
	const parsed = number(value);
	return parsed !== undefined && parsed > 0 ? parsed : undefined;
}

export function integer(value: unknown): number | undefined {
	const parsed = number(value);
	return Number.isInteger(parsed) ? parsed : undefined;
}

export function bool(value: unknown): boolean | undefined {
	return typeof value === "boolean" ? value : undefined;
}

export function values(value: unknown): unknown[] {
	return Array.isArray(value) ? value : Object.values(record(value));
}

export function oneOf<const T extends readonly string[]>(
	value: unknown,
	options: T,
): T[number] | undefined {
	return typeof value === "string" && options.includes(value)
		? value
		: undefined;
}

export function strings(value: unknown): string[] {
	return array(value).flatMap((item) => text(item) ?? []);
}

export function slug(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

export function ref(value: unknown): { entryId: string } | undefined {
	const entryId = text(value);
	return entryId ? { entryId } : undefined;
}

export function sourceRef(value: unknown) {
	return ref(record(value).index ?? value);
}

export function uuidRef(value: unknown) {
	const parts = text(value)?.split(".");
	const id = parts?.at(-1);
	return ref(id && parts?.at(-2) === "Actor" ? "actor-" + id : id);
}

export function plain(value: unknown): string | undefined {
	const raw = text(value) ?? strings(value).join("\n\n");
	return text(
		raw
			.replace(/<\/(?:p|li|h[1-6]|tr)>|<br\s*\/?>/gi, "\n")
			.replace(/<[^>]*>/g, "")
			.replace(
				/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g,
				(entity) =>
					({
						"&amp;": "&",
						"&lt;": "<",
						"&gt;": ">",
						"&quot;": '"',
						"&apos;": "'",
						"&#39;": "'",
						"&nbsp;": " ",
					})[entity] ?? entity,
			)
			.replace(/\[\[lookup @name.*?\]\]/g, "creature")
			.replace(/@(UUID|Embed)\[[^\]]*\]\{([^}]*)\}/g, "$2")
			.replace(
				/\[\[\/([\s\S]*?)\]\](?:\{([^}]+)\})?/g,
				(_match, formula, label) => label ?? formula.replace(/^item\s+/, ""),
			),
	);
}

export function paragraphs(
	...parts: (string | undefined)[]
): string | undefined {
	return text(parts.filter(Boolean).join("\n\n"));
}

export const moves = ["walk", "fly", "swim", "climb", "burrow"] as const;
export function distance(value: unknown) {
	return number(text(value)?.match(/^\d+(?:\.\d+)?/)?.[0] ?? value);
}
export function movement(value: unknown) {
	const raw = typeof value === "object" ? record(value) : { walk: value };
	return {
		...Object.fromEntries(moves.map((key) => [key, distance(raw[key])])),
		hover: bool(raw.hover),
	};
}

export const sizes = [
	"tiny",
	"small",
	"medium",
	"large",
	"huge",
	"gargantuan",
] as const;
const sizeCodes: Row = {
	sm: "small",
	med: "medium",
	lg: "large",
	grg: "gargantuan",
};
export function size(value: unknown) {
	const code = text(value)?.toLowerCase() ?? "";
	return oneOf(sizeCodes[code] ?? code, sizes);
}

export function cr(value: unknown) {
	switch (number(value)) {
		case 0.125:
			return "1/8";
		case 0.25:
			return "1/4";
		case 0.5:
			return "1/2";
		default:
			return typeof value === "number" ? String(value) : text(value);
	}
}

export function gp(value: unknown) {
	const cost = record(value);
	const unit = text(cost.denomination ?? cost.unit);
	const amount = number(cost.value ?? cost.quantity);
	const rates: Record<string, number> = {
		pp: 10,
		gp: 1,
		ep: 0.5,
		sp: 0.1,
		cp: 0.01,
	};
	const rate = unit && Object.hasOwn(rates, unit) ? rates[unit] : undefined;
	return amount === undefined || rate === undefined ? undefined : amount * rate;
}

export function readFiles(files: readonly ContentImportFile[], yaml = false) {
	const documents: Located[] = [];
	const failures: ContentEntryFailure[] = [];
	for (const file of files) {
		const content = new TextDecoder().decode(file.data).trim();
		const add = (value: unknown, line: number) => {
			const envelope = record(value);
			const rows = Array.isArray(value)
				? value
				: Array.isArray(envelope.documents)
					? envelope.documents
					: [value];
			for (const [index, row] of rows.entries())
				documents.push({ value: row, source: file.name, line: line + index });
		};
		const invalid = (line: number) =>
			failures.push({
				entryId: null,
				type: null,
				line,
				issues: [`${file.name}: 无法解析导入文档`],
			});
		if (/\.(?:yml|yaml)$/i.test(file.name) && yaml) {
			try {
				add(Bun.YAML.parse(content), 1);
			} catch {
				invalid(1);
			}
		} else if (/\.jsonl$|\.ndjson$/i.test(file.name)) {
			for (const [index, line] of content.split(/\r?\n/).entries()) {
				if (!line.trim()) continue;
				try {
					add(JSON.parse(line), index + 1);
				} catch {
					invalid(index + 1);
				}
			}
		} else {
			try {
				add(JSON.parse(content), 1);
			} catch {
				invalid(1);
			}
		}
	}
	return { documents, failures };
}

export function convertDocuments(
	documents: readonly Located[],
	convert: Convert,
	failures: ContentEntryFailure[] = [],
) {
	const entries: { value: ContentEntry; source: string }[] = [];
	const ids = new Set<string>();
	const countsByType: Record<string, number> = {};
	let skipped = 0;
	for (const { value, source, line } of documents) {
		let draft: Draft | undefined;
		try {
			draft = convert(value, source);
			if (!draft) {
				skipped++;
				continue;
			}
			const data = dnd5r.contentEntrySchemas[draft.type].parse(draft.data);
			const entry = ContentEntry.parse({ ...draft, data });
			if (ids.has(entry.id)) throw new Error("包内条目 id 重复");
			ids.add(entry.id);
			entries.push({ value: entry, source: `${source}:${line}` });
			countsByType[entry.type] = (countsByType[entry.type] ?? 0) + 1;
		} catch (error) {
			failures.push({
				entryId:
					text(draft?.id ?? record(value)._id ?? record(value).index) ?? null,
				type: draft?.type ?? text(record(value).type) ?? null,
				line,
				issues:
					error instanceof ZodError
						? error.issues.map(
								({ path, message }) =>
									`${source}: ${path.map(String).join(".") || "entry"}: ${message}`,
							)
						: [
								`${source}: ${error instanceof Error ? error.message : String(error)}`,
							],
			});
		}
	}
	return { entries, failures, coverage: { countsByType, failures, skipped } };
}

export function importDigest(files: readonly ContentImportFile[]) {
	const hash = createHash("sha256");
	for (const file of files)
		hash
			.update(JSON.stringify([file.name, file.data.length]))
			.update(file.data);
	return hash.digest("hex");
}
