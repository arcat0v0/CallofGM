CREATE TABLE `scene_ambient_sounds` (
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
CREATE INDEX `scene_ambient_sounds_session_scene_idx` ON `scene_ambient_sounds` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_ambient_sounds_module_scene_idx` ON `scene_ambient_sounds` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_lights` (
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
CREATE INDEX `scene_lights_session_scene_idx` ON `scene_lights` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_lights_module_scene_idx` ON `scene_lights` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_regions` (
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
CREATE INDEX `scene_regions_session_scene_idx` ON `scene_regions` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_regions_module_scene_idx` ON `scene_regions` (`module_scene_id`);--> statement-breakpoint
CREATE TABLE `scene_walls` (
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
CREATE INDEX `scene_walls_session_scene_idx` ON `scene_walls` (`session_scene_id`);--> statement-breakpoint
CREATE INDEX `scene_walls_module_scene_idx` ON `scene_walls` (`module_scene_id`);