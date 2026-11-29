CREATE TABLE `content_entries` (
	`pack_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`name_alt` text,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`data_json` text NOT NULL,
	`img_asset_key` text,
	PRIMARY KEY(`pack_id`, `entry_id`),
	FOREIGN KEY (`pack_id`) REFERENCES `content_packs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `content_entries_type_name_idx` ON `content_entries` (`type`,`name`);--> statement-breakpoint
CREATE TABLE `content_packs` (
	`id` text PRIMARY KEY NOT NULL,
	`rule_id` text NOT NULL,
	`manifest_json` text NOT NULL,
	`digest` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`installed_by` text,
	`installed_at` integer NOT NULL,
	FOREIGN KEY (`installed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
-- 全文检索：trigram 分词让中日韩文本也能按子串（≥3 字符）命中；更短的查询由仓储退回 LIKE。
-- 虚表不在 Drizzle 模型内，由内容包仓储在安装/删除时维护。
CREATE VIRTUAL TABLE `content_entries_fts` USING fts5(
	`name`,
	`name_alt`,
	`tags`,
	`pack_id` UNINDEXED,
	`entry_id` UNINDEXED,
	tokenize = 'trigram'
);
