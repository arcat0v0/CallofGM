import {
	contentOverlaySupportsVersion,
	contentOverlayTarget,
	ContentPackManifest,
} from "@cogm/shared";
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

const overlayTargetSql = sql`coalesce(json_extract(o.manifest_json, '$.targetPackId'), json_extract(o.manifest_json, '$.overlayOf'))`;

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

	async setEnabled(id: string, enabled: boolean, priority?: number): Promise<boolean> {
		const updated = await this.db
			.update(contentPacks)
			.set({
				enabled: enabled ? 1 : 0,
				...(priority === undefined ? {} : {
					manifestJson: sql`json_set(${contentPacks.manifestJson}, '$.priority', ${priority})`,
				}),
			})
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

	private async activeOverlays(ruleId?: string, language?: string) {
		const rows = await this.db.all<{
			id: string;
			installed_at: number;
			manifest_json: string;
			base_version: string;
		}>(sql`
			SELECT o.id, o.installed_at, o.manifest_json,
				json_extract(b.manifest_json, '$.version') AS base_version
			FROM content_packs o
			JOIN content_packs b ON b.id = ${overlayTargetSql}
			WHERE o.enabled = 1 AND b.enabled = 1 AND o.rule_id = b.rule_id
				AND json_extract(o.manifest_json, '$.kind') = 'language-overlay'
				AND json_extract(b.manifest_json, '$.kind') = 'content'
				${ruleId ? sql`AND o.rule_id = ${ruleId}` : sql``}
				${language ? sql`AND lower(json_extract(o.manifest_json, '$.language')) = ${language.toLowerCase()}` : sql``}
		`);
		return rows.flatMap((row) => {
			const manifest = ContentPackManifest.parse(JSON.parse(row.manifest_json));
			const basePackId = contentOverlayTarget(manifest);
			if (!basePackId || !contentOverlaySupportsVersion(manifest, row.base_version)) return [];
			return [{ id: row.id, installedAt: row.installed_at, manifest, basePackId }];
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
		let matches = sql``;
		if (q) {
			const overlays = await this.activeOverlays(query.ruleId);
			const targetByOverlay = JSON.stringify(
				Object.fromEntries(overlays.map(({ id, basePackId }) => [id, basePackId])),
			);
			const like = `%${escapeLike(q)}%`;
			const filter = [...q].length >= 3
				? sql`content_entries_fts MATCH ${ftsPhrase(q)}`
				: sql`name LIKE ${like} ESCAPE '\\' OR name_alt LIKE ${like} ESCAPE '\\' OR tags LIKE ${like} ESCAPE '\\'`;
			matches = sql`
				WITH hits AS (
					SELECT pack_id, entry_id FROM content_entries_fts WHERE ${filter}
				), matching_entries AS (
					SELECT hit.pack_id, hit.entry_id, src.type
					FROM hits hit
					JOIN content_entries src USING (pack_id, entry_id)
					UNION ALL
					SELECT targets.value, hit.entry_id, src.type
					FROM hits hit
					JOIN json_each(${targetByOverlay}) targets ON targets.key = hit.pack_id
					JOIN content_entries src ON src.pack_id = hit.pack_id AND src.entry_id = hit.entry_id
				)
			`;
			conditions.push(sql`(e.pack_id, e.entry_id, e.type) IN (SELECT * FROM matching_entries)`);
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
			${matches}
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
			overlay: Pick<ContentPackRow, "id" | "manifest" | "installedAt">;
			basePackId: string;
			entry: ContentEntryRow;
		}>
	> {
		if (basePackIds.length === 0 || keys.length === 0) return [];
		const targets = new Set(basePackIds);
		const overlays = (await this.activeOverlays(undefined, language))
			.filter(({ basePackId }) => targets.has(basePackId));
		if (overlays.length === 0) return [];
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
			return overlay
				? [{ overlay, basePackId: overlay.basePackId, entry: toEntryRow(row) }]
				: [];
		});
	}
}
