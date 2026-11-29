CREATE TABLE `dice_script_scopes` (
	`session_id` text NOT NULL,
	`actor_key` text NOT NULL,
	`scope_json` text NOT NULL,
	PRIMARY KEY(`session_id`, `actor_key`),
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
