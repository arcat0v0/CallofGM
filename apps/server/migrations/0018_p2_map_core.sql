CREATE TABLE `scene_drawings` (
	`id` text PRIMARY KEY NOT NULL,
	`session_scene_id` text,
	`module_scene_id` text,
	`data_json` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_drawings_session_scene_idx` ON `scene_drawings` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_drawings_module_scene_idx` ON `scene_drawings` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_fog_reveals` (
	`id` text PRIMARY KEY NOT NULL,
	`session_scene_id` text,
	`module_scene_id` text,
	`data_json` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_fog_reveals_session_scene_idx` ON `scene_fog_reveals` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_fog_reveals_module_scene_idx` ON `scene_fog_reveals` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`session_scene_id` text,
	`module_scene_id` text,
	`data_json` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_notes_session_scene_idx` ON `scene_notes` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_notes_module_scene_idx` ON `scene_notes` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`session_scene_id` text,
	`module_scene_id` text,
	`data_json` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_templates_session_scene_idx` ON `scene_templates` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_templates_module_scene_idx` ON `scene_templates` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_tiles` (
	`id` text PRIMARY KEY NOT NULL,
	`session_scene_id` text,
	`module_scene_id` text,
	`data_json` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_tiles_session_scene_idx` ON `scene_tiles` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_tiles_module_scene_idx` ON `scene_tiles` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`session_scene_id` text,
	`module_scene_id` text,
	`data_json` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_tokens_session_scene_idx` ON `scene_tokens` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_tokens_module_scene_idx` ON `scene_tokens` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `session_scenes` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`module_scene_id` text,
	`name` text NOT NULL,
	`map_json` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`module_scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `session_scenes_session_idx` ON `session_scenes` (`session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `session_scenes_session_module_scene_uq` ON `session_scenes` (`session_id`,`module_scene_id`);--> statement-breakpoint
ALTER TABLE `scenes` ADD `kind` text DEFAULT 'stage' NOT NULL;--> statement-breakpoint
ALTER TABLE `scenes` ADD `map_json` text;--> statement-breakpoint
ALTER TABLE `characters` ADD `prototype_token_json` text;--> statement-breakpoint
ALTER TABLE `session_characters` ADD `token_instance` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `current_session_scene_id` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `allow_player_drawings` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `share_cursors` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `show_map_portraits` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `template_scenes` ADD `kind` text DEFAULT 'stage' NOT NULL;--> statement-breakpoint
ALTER TABLE `template_scenes` ADD `map_json` text;