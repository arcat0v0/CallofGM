import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./identity";

export const uiSettings = sqliteTable("ui_settings", {
	id: text("id").primaryKey(),
	gmThemeId: text("gm_theme_id"),
	updatedAt: integer("updated_at").notNull(),
});

export const userPreferences = sqliteTable("user_preferences", {
	userId: text("user_id")
		.primaryKey()
		.references(() => users.id),
	colorScheme: text("color_scheme").notNull().default("system"),
	updatedAt: integer("updated_at").notNull(),
});
