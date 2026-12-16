ALTER TABLE `tracks` ADD `cover_asset_id` text REFERENCES media_assets(id);--> statement-breakpoint
ALTER TABLE `tracks` ADD `cover_url` text;--> statement-breakpoint
ALTER TABLE `template_tracks` ADD `cover_asset_id` text REFERENCES media_assets(id);--> statement-breakpoint
ALTER TABLE `template_tracks` ADD `cover_url` text;