import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { DbClient } from "./client";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const lastCommonMigration = 1795665946392;
const forkTimestamps = new Map([
	[1795879849038, 1795678467828], // account_display_name
	[1795879849039, 1795680226004], // dice_script_scopes
]);

function reconcileForkedMigrations(db: DbClient, migrationsFolder: string): boolean {
	const journalExists = db.get(sql`
		SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = '__drizzle_migrations'
	`);
	if (!journalExists) return false;

	return db.transaction((tx) => {
		const rows = tx.all<{ hash: string; created_at: number }>(sql`
			SELECT hash, created_at FROM __drizzle_migrations WHERE created_at > ${lastCommonMigration}
		`);
		const oldTimestamps = new Set(forkTimestamps.values());
		if (!rows.some(({ created_at }) => oldTimestamps.has(created_at))) return false;

		const migrations = readMigrationFiles({ migrationsFolder });
		const applied = new Map(rows.map(({ hash, created_at }) => [created_at, hash]));
		if (!migrations.some(({ folderMillis, hash }) => {
			const oldTime = forkTimestamps.get(folderMillis);
			return oldTime !== undefined && applied.get(oldTime) === hash;
		})) return false;

		// Drizzle's usual timestamp cutoff would skip remote migrations dated
		// before the already-applied local ones. Replay missing steps in journal order.
		for (const { folderMillis, hash, sql: statements } of migrations) {
			if (folderMillis <= lastCommonMigration || applied.get(folderMillis) === hash) continue;
			const oldTime = forkTimestamps.get(folderMillis);
			if (oldTime !== undefined && applied.get(oldTime) === hash) {
				tx.run(sql`UPDATE __drizzle_migrations SET created_at = ${folderMillis}
					WHERE created_at = ${oldTime} AND hash = ${hash}`);
				continue;
			}
			for (const statement of statements) tx.run(sql.raw(statement));
			tx.run(sql`INSERT INTO __drizzle_migrations (hash, created_at) VALUES (${hash}, ${folderMillis})`);
		}
		return true;
	}, { behavior: "immediate" });
}

export async function runMigrations(db: DbClient): Promise<void> {
	const migrationsFolder = join(__dirname, "../../../migrations");
	if (!reconcileForkedMigrations(db, migrationsFolder)) {
		await migrate(db, { migrationsFolder });
	}
}
