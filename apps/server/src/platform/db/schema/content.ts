import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";
import { users } from "./identity";

/**
 * 内容包安装记录。id 为清单中的包 id（全局唯一）。
 * FTS5 虚表 `content_entries_fts` 由迁移 0014 手写创建并由仓储维护，不在 Drizzle 模型内。
 */
export const contentPacks = sqliteTable("content_packs", {
	id: text("id").primaryKey(),
	ruleId: text("rule_id").notNull(),
	manifestJson: text("manifest_json").notNull(),
	digest: text("digest").notNull(),
	enabled: integer("enabled").notNull().default(1),
	installedBy: text("installed_by").references(() => users.id),
	installedAt: integer("installed_at").notNull(),
});

export const contentEntries = sqliteTable(
	"content_entries",
	{
		packId: text("pack_id")
			.notNull()
			.references(() => contentPacks.id),
		entryId: text("entry_id").notNull(),
		type: text("type").notNull(),
		name: text("name").notNull(),
		nameAlt: text("name_alt"),
		tagsJson: text("tags_json").notNull().default("[]"),
		dataJson: text("data_json").notNull(),
		imgAssetKey: text("img_asset_key"),
	},
	(table) => [
		primaryKey({ columns: [table.packId, table.entryId] }),
		index("content_entries_type_name_idx").on(table.type, table.name),
	],
);
