ALTER TABLE `sessions` ADD `automation_windows_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `automation_level` text DEFAULT 'off' NOT NULL;