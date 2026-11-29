import { expect, test } from "bun:test";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";
import { createDb } from "@/platform/db/client";
import { runMigrations } from "@/platform/db/migration";

const migrations = readMigrationFiles({
	migrationsFolder: fileURLToPath(new URL("../../migrations", import.meta.url)),
});

test.each(["local", "remote"] as const)("upgrades the %s migration history without losing data", async (branch) => {
	const { db, sqlite } = createDb(":memory:");
	try {
		const prior = branch === "local"
			? [...migrations.slice(0, 15),
				{ ...migrations[23]!, folderMillis: 1795678467828 },
				{ ...migrations[24]!, folderMillis: 1795680226004 }]
			: migrations.slice(0, 23);
		sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
		const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
		for (const migration of prior) {
			for (const statement of migration.sql) sqlite.exec(statement);
			record.run(migration.hash, migration.folderMillis);
		}

		sqlite.exec("INSERT INTO users (id, username, username_normalized, password_hash, role, created_at, updated_at) VALUES ('u1', 'test-gm', 'test-gm', 'unused', 'gm', 0, 0)");
		if (branch === "local") {
			sqlite.exec("UPDATE users SET display_name = 'Tester' WHERE id = 'u1'");
		} else {
			sqlite.exec("INSERT INTO user_preferences (user_id, color_scheme, updated_at) VALUES ('u1', 'light', 0)");
		}

		await runMigrations(db);
		await runMigrations(db);

		expect(sqlite.query("SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('user_preferences', 'dice_script_scopes') ORDER BY name").all())
			.toEqual([{ name: "dice_script_scopes" }, { name: "user_preferences" }]);
		expect(sqlite.query("SELECT display_name FROM users WHERE id = 'u1'").get())
			.toEqual({ display_name: branch === "local" ? "Tester" : null });
		expect(sqlite.query("SELECT color_scheme FROM user_preferences WHERE user_id = 'u1'").get())
			.toEqual(branch === "remote" ? { color_scheme: "light" } : null);
		expect(sqlite.query("SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at").all())
			.toEqual(migrations.map(({ hash, folderMillis }) => ({ hash, created_at: folderMillis })));
		expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
	} finally {
		sqlite.close();
	}
});
