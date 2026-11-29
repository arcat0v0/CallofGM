PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_scene_fog_explorations` (
	`scene_id` text NOT NULL,
	`user_id` text NOT NULL,
	`level_id` text DEFAULT '' NOT NULL,
	`width` integer,
	`height` integer,
	`runs_json` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`uploaded_at` integer,
	PRIMARY KEY(`scene_id`, `user_id`, `level_id`),
	FOREIGN KEY (`scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_scene_fog_explorations`("scene_id", "user_id", "level_id", "width", "height", "runs_json", "revision", "uploaded_at") SELECT "scene_id", "user_id", '', "width", "height", "runs_json", "revision", "uploaded_at" FROM `scene_fog_explorations`;--> statement-breakpoint
DROP TABLE `scene_fog_explorations`;--> statement-breakpoint
ALTER TABLE `__new_scene_fog_explorations` RENAME TO `scene_fog_explorations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `scene_ambient_sounds` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_drawings` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_fog_reveals` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_lights` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_notes` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_regions` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_templates` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_tiles` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_tokens` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `scene_walls` ADD `level_id` text GENERATED ALWAYS AS (json_extract(data_json, '$.levelId')) VIRTUAL;