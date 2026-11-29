CREATE TABLE `scene_fog_explorations` (
	`scene_id` text NOT NULL,
	`user_id` text NOT NULL,
	`width` integer,
	`height` integer,
	`runs_json` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`uploaded_at` integer,
	PRIMARY KEY(`scene_id`, `user_id`),
	FOREIGN KEY (`scene_id`) REFERENCES `session_scenes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `session_scenes` ADD `exploration_revision` integer DEFAULT 0 NOT NULL;