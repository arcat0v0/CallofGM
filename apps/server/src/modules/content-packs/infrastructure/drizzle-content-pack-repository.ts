import { ContentPackManifest } from "@cogm/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import { contentEntries, contentPacks } from "@/platform/db/schema";
import type {
	ContentEntryQuery,
	ContentEntryRow,
	ContentPackRepository,
	ContentPackRow,
} from "../application/ports";

type PackRecord = typeof contentPacks.$inferSelect;
type EntryRecord = typeof contentEntries.$inferSelect;

function toEntryRow(record: EntryRecord): ContentEntryRow {
	return {
		packId: record.packId,
		entryId: record.entryId,
		type: record.type,
		name: record.name,
		nameAlt: record.nameAlt,
		tags: JSON.parse(record.tagsJson) as string[],
		data: JSON.parse(record.dataJson),
		imgAssetKey: record.imgAssetKey,
	};
}

/** 全文检索短语：整体加引号避免 FTS5 把用户输入当作查询语法 */
function ftsPhrase(q: string): string {
	return `"${q.replaceAll('"', '""')}"`;
}

function escapeLike(q: string): string {
	return q.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export class DrizzleContentPackRepository implements ContentPackRepository {
	constructor(private readonly db: DbClient) {}

	private async toPackRow(record: PackRecord): Promise<ContentPackRow> {
		const [{ count } = { count: 0 }] = await this.db
			.select({ count: sql<number>`count(*)` })
			.from(contentEntries)
			.where(eq(contentEntries.packId, record.id));
		return {
			id: record.id,
			ruleId: record.ruleId,
			manifest: ContentPackManifest.parse(JSON.parse(record.manifestJson)),
			digest: record.digest,
			enabled: record.enabled === 1,
			installedBy: record.installedBy,
			installedAt: record.installedAt,
			entryCount: count,
		};
	}

	async listPacks(): Promise<ContentPackRow[]> {
		const rows = await this.db
			.select()
			.from(contentPacks)
			.orderBy(asc(contentPacks.installedAt), asc(contentPacks.id));
		return Promise.all(rows.map((row) => this.toPackRow(row)));
	}

	async findPack(id: string): Promise<ContentPackRow | null> {
		const rows = await this.db
			.select()
			.from(contentPacks)
			.where(eq(contentPacks.id, id));
		return rows[0] ? this.toPackRow(rows[0]) : null;
	}

	async savePack(
		pack: Omit<ContentPackRow, "entryCount">,
		entries: ContentEntryRow[],
	): Promise<void> {
		await this.db.transaction(async (tx) => {
			await this.removePackRows(tx, pack.id);
			await tx.insert(contentPacks).values({
				id: pack.id,
				ruleId: pack.ruleId,
				manifestJson: JSON.stringify(pack.manifest),
				digest: pack.digest,
				enabled: pack.enabled ? 1 : 0,
				installedBy: pack.installedBy,
				installedAt: pack.installedAt,
			});
			for (let offset = 0; offset < entries.length; offset += 200) {
				const chunk = entries.slice(offset, offset + 200);
				await tx.insert(contentEntries).values(
					chunk.map((entry) => ({
						packId: entry.packId,
						entryId: entry.entryId,
						type: entry.type,
						name: entry.name,
						nameAlt: entry.nameAlt,
						tagsJson: JSON.stringify(entry.tags),
						dataJson: JSON.stringify(entry.data),
						imgAssetKey: entry.imgAssetKey,
					})),
				);
				for (const entry of chunk) {
					await tx.run(
						sql`INSERT INTO content_entries_fts (name, name_alt, tags, pack_id, entry_id) VALUES (${entry.name}, ${entry.nameAlt ?? ""}, ${entry.tags.join(" ")}, ${entry.packId}, ${entry.entryId})`,
					);
				}
			}
		});
	}

	private async removePackRows(db: DbClient, id: string): Promise<void> {
		await db.run(sql`DELETE FROM content_entries_fts WHERE pack_id = ${id}`);
		await db.delete(contentEntries).where(eq(contentEntries.packId, id));
		await db.delete(contentPacks).where(eq(contentPacks.id, id));
	}

	async setEnabled(id: string, enabled: boolean): Promise<boolean> {
		const updated = await this.db
			.update(contentPacks)
			.set({ enabled: enabled ? 1 : 0 })
			.where(eq(contentPacks.id, id))
			.returning({ id: contentPacks.id });
		return updated.length > 0;
	}

	async deletePack(id: string): Promise<boolean> {
		return this.db.transaction(async (tx) => {
			const existing = await tx
				.select({ id: contentPacks.id })
				.from(contentPacks)
				.where(eq(contentPacks.id, id));
			if (existing.length === 0) return false;
			await this.removePackRows(tx, id);
			return true;
		});
	}

	async searchEntries(query: ContentEntryQuery): Promise<ContentEntryRow[]> {
		const conditions = [
			sql`p.enabled = 1`,
			sql`p.rule_id = ${query.ruleId}`,
			sql`json_extract(p.manifest_json, '$.kind') = 'content'`,
		];
		if (query.type) conditions.push(sql`e.type = ${query.type}`);
		const q = query.q?.trim();
		if (q) {
			if ([...q].length >= 3) {
				conditions.push(
					sql`(e.pack_id, e.entry_id) IN (SELECT pack_id, entry_id FROM content_entries_fts WHERE content_entries_fts MATCH ${ftsPhrase(q)})`,
				);
			} else {
				const like = `%${escapeLike(q)}%`;
				conditions.push(
					sql`(e.name LIKE ${like} ESCAPE '\\' OR coalesce(e.name_alt, '') LIKE ${like} ESCAPE '\\' OR e.tags_json LIKE ${like} ESCAPE '\\')`,
				);
			}
		}
		if (query.after) {
			const [name, packId, entryId] = query.after;
			conditions.push(
				sql`(e.name, e.pack_id, e.entry_id) > (${name}, ${packId}, ${entryId})`,
			);
		}
		const rows = await this.db.all<{
			pack_id: string;
			entry_id: string;
			type: string;
			name: string;
			name_alt: string | null;
			tags_json: string;
			data_json: string;
			img_asset_key: string | null;
		}>(sql`
			SELECT e.pack_id, e.entry_id, e.type, e.name, e.name_alt, e.tags_json, e.data_json, e.img_asset_key
			FROM content_entries e
			JOIN content_packs p ON p.id = e.pack_id
			WHERE ${sql.join(conditions, sql` AND `)}
			ORDER BY e.name, e.pack_id, e.entry_id
			LIMIT ${query.limit}
		`);
		return rows.map((row) =>
			toEntryRow({
				packId: row.pack_id,
				entryId: row.entry_id,
				type: row.type,
				name: row.name,
				nameAlt: row.name_alt,
				tagsJson: row.tags_json,
				dataJson: row.data_json,
				imgAssetKey: row.img_asset_key,
			}),
		);
	}

	async listPackEntries(packId: string): Promise<ContentEntryRow[]> {
		const rows = await this.db.select().from(contentEntries)
			.where(eq(contentEntries.packId, packId))
			.orderBy(contentEntries.name, contentEntries.entryId);
		return rows.map(toEntryRow);
	}

	async findEntry(
		packId: string,
		entryId: string,
	): Promise<ContentEntryRow | null> {
		const rows = await this.db
			.select()
			.from(contentEntries)
			.where(
				and(
					eq(contentEntries.packId, packId),
					eq(contentEntries.entryId, entryId),
				),
			);
		return rows[0] ? toEntryRow(rows[0]) : null;
	}

	async findOverlayEntries(
		basePackIds: readonly string[],
		language: string,
		keys: ReadonlyArray<{ type: string; entryId: string }>,
	): Promise<
		Array<{
			overlay: ContentPackRow;
			basePackId: string;
			entry: ContentEntryRow;
		}>
	> {
		if (basePackIds.length === 0 || keys.length === 0) return [];
		const overlayRecords = await this.db
			.select()
			.from(contentPacks)
			.where(
				and(
					eq(contentPacks.enabled, 1),
					sql`json_extract(${contentPacks.manifestJson}, '$.kind') = 'language-overlay'`,
					sql`json_extract(${contentPacks.manifestJson}, '$.language') = ${language}`,
					sql`json_extract(${contentPacks.manifestJson}, '$.overlayOf') IN (${sql.join(
						basePackIds.map((id) => sql`${id}`),
						sql`, `,
					)})`,
				),
			);
		if (overlayRecords.length === 0) return [];
		const overlays = await Promise.all(
			overlayRecords.map((record) => this.toPackRow(record)),
		);
		const entryIds = [...new Set(keys.map((key) => key.entryId))];
		const rows = await this.db
			.select()
			.from(contentEntries)
			.where(
				and(
					inArray(
						contentEntries.packId,
						overlays.map((pack) => pack.id),
					),
					inArray(contentEntries.entryId, entryIds),
				),
			);
		const byId = new Map(overlays.map((pack) => [pack.id, pack]));
		return rows.flatMap((row) => {
			const overlay = byId.get(row.packId);
			const basePackId = overlay?.manifest.overlayOf;
			return overlay && basePackId
				? [{ overlay, basePackId, entry: toEntryRow(row) }]
				: [];
		});
	}
}
