import {
	type ContentAttributionDto,
	type ContentEntryDto,
	type ContentEntryListQuery,
	type ContentEntryListResponse,
	type ContentEntryReadQuery,
} from "@cogm/shared";
import type { RuleRegistry } from "@/rules/registry";
import {
	ContentEntryNotFoundError,
} from "../domain/errors";
import { applyOverlayData } from "./overlay-data";
import type {
	ContentEntryRow,
	ContentPackRepository,
	ContentPackRow,
} from "./ports";

function encodeCursor(row: ContentEntryRow): string {
	return Buffer.from(
		JSON.stringify([row.name, row.packId, row.entryId]),
	).toString("base64url");
}

function decodeCursor(
	cursor: string | undefined,
): readonly [string, string, string] | undefined {
	if (!cursor) return undefined;
	try {
		const value: unknown = JSON.parse(
			Buffer.from(cursor, "base64url").toString("utf8"),
		);
		if (
			Array.isArray(value) &&
			value.length === 3 &&
			typeof value[0] === "string" &&
			typeof value[1] === "string" &&
			typeof value[2] === "string"
		) {
			return [value[0], value[1], value[2]];
		}
	} catch {
		// 非法游标按没有游标处理
	}
	return undefined;
}

function assetUrl(packId: string, key: string | null): string | null {
	if (!key) return null;
	const relative = key.replace(/^assets\//, "");
	return `/api/v1/content/assets/${encodeURIComponent(packId)}/${relative
		.split("/")
		.map(encodeURIComponent)
		.join("/")}`;
}

/**
 * 把底包条目读成对外 DTO，并按用户语言合并语言覆盖包：
 * 覆盖包条目的 name 取代译名（原名转入 nameAlt），data 的可翻译字段深度覆盖。
 */
class EntryReader {
	private readonly packs = new Map<string, ContentPackRow | null>();

	constructor(
		private readonly repo: ContentPackRepository,
		private readonly rules: RuleRegistry,
	) {}

	async pack(id: string): Promise<ContentPackRow | null> {
		if (!this.packs.has(id)) this.packs.set(id, await this.repo.findPack(id));
		return this.packs.get(id) ?? null;
	}

	async read(
		rows: readonly ContentEntryRow[],
		language: string | undefined,
	): Promise<ContentEntryDto[]> {
		const overlays = language
			? await this.repo.findOverlayEntries(
					[...new Set(rows.map((row) => row.packId))],
					language,
					rows.map((row) => ({ type: row.type, entryId: row.entryId })),
				)
			: [];
		overlays.sort(({ overlay: a }, { overlay: b }) =>
			(a.manifest.priority ?? 0) - (b.manifest.priority ?? 0) ||
			a.installedAt - b.installedAt ||
			a.id.localeCompare(b.id),
		);
		const dtos: ContentEntryDto[] = [];
		for (const row of rows) {
			const pack = await this.pack(row.packId);
			if (!pack?.enabled || pack.manifest.kind !== "content") continue;
			const rule = this.rules.has(pack.ruleId) ? this.rules.get(pack.ruleId) : undefined;
			let name = row.name;
			let nameAlt = row.nameAlt;
			let data = row.data;
			let shown = pack.manifest.language;
			for (const { overlay, basePackId, entry } of overlays) {
				if (
					basePackId !== row.packId ||
					entry.entryId !== row.entryId ||
					entry.type !== row.type
				)
					continue;
				const merged = applyOverlayData(
					data,
					entry.data,
					rule?.contentTranslatablePaths?.[row.type] ?? [],
					rule?.contentEntrySchemas?.[row.type],
				);
				data = merged.data;
				if (entry.name) {
					nameAlt = row.name;
					name = entry.name;
				}
				if (entry.name || Object.keys(merged.accepted).length > 0)
					shown = overlay.manifest.language;
			}
			dtos.push({
				packId: row.packId,
				entryId: row.entryId,
				ruleId: pack.ruleId,
				type: row.type,
				name,
				nameAlt,
				imgUrl: assetUrl(row.packId, row.imgAssetKey),
				tags: row.tags,
				data,
				language: shown,
			});
		}
		return dtos;
	}
}

export class SearchContentEntriesUseCase {
	constructor(
		private readonly repo: ContentPackRepository,
		private readonly rules: RuleRegistry,
	) {}

	async execute(query: ContentEntryListQuery): Promise<ContentEntryListResponse> {
		const rows = await this.repo.searchEntries({
			ruleId: query.ruleId,
			type: query.type,
			q: query.q,
			limit: query.limit + 1,
			after: decodeCursor(query.cursor),
		});
		const page = rows.slice(0, query.limit);
		const items = await new EntryReader(this.repo, this.rules)
			.read(page, query.original ? undefined : query.lang);
		const last = page[page.length - 1];
		return {
			items,
			nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
		};
	}
}

export class ReadContentPackEntriesUseCase {
	constructor(private readonly repo: ContentPackRepository, private readonly rules: RuleRegistry) {}

	async execute(packId: string, query: ContentEntryReadQuery = {}): Promise<ContentEntryListResponse> {
		const pack = await this.repo.findPack(packId);
		if (!pack?.enabled || pack.manifest.kind !== "content") throw new ContentEntryNotFoundError();
		return {
			items: await new EntryReader(this.repo, this.rules).read(await this.repo.listPackEntries(packId), query.original ? undefined : query.lang),
			nextCursor: null,
		};
	}
}

export class GetContentEntryUseCase {
	constructor(
		private readonly repo: ContentPackRepository,
		private readonly rules: RuleRegistry,
	) {}

	async execute(
		packId: string,
		entryId: string,
		query: ContentEntryReadQuery = {},
	): Promise<ContentEntryDto> {
		const pack = await this.repo.findPack(packId);
		const row = await this.repo.findEntry(packId, entryId);
		// 停用的包与语言覆盖包的条目对玩家不可见（覆盖内容只经底包条目合并呈现）
		if (!pack || !row || !pack.enabled || pack.manifest.kind !== "content")
			throw new ContentEntryNotFoundError();
		const [dto] = await new EntryReader(this.repo, this.rules)
			.read([row], query.original ? undefined : query.lang);
		if (!dto) throw new ContentEntryNotFoundError();
		return dto;
	}
}

export class ListContentAttributionsUseCase {
	constructor(private readonly repo: ContentPackRepository) {}

	async execute(): Promise<ContentAttributionDto[]> {
		return (await this.repo.listPacks())
			.filter((pack) => pack.enabled)
			.map(({ manifest, ruleId }) => ({
				packId: manifest.id,
				name: manifest.name,
				version: manifest.version,
				ruleId,
				language: manifest.language,
				kind: manifest.kind,
				entryTypes: manifest.entryTypes,
				license: manifest.license,
				source: manifest.source ?? null,
			}));
	}
}
