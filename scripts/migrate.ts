/**
 * Apply pending SQL migrations from database/migrations/ in filename order.
 * Applied files are recorded in `_migrations`; re-runs are no-ops.
 * Target DB comes from TURSO_DATABASE_URL, else local file:database/local.db.
 *
 * Usage: npm run db:migrate
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { enableForeignKeys, getDb, isRemoteDbConfigured } from "../api/_lib/db.js";

const migrationsDir = join(fileURLToPath(new URL(".", import.meta.url)), "..", "database", "migrations");

async function main(): Promise<void> {
  const db = getDb();
  await enableForeignKeys(db);

  await db.execute(
    `CREATE TABLE IF NOT EXISTS _migrations (
       filename   TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
     )`,
  );

  const applied = new Set(
    (await db.execute("SELECT filename FROM _migrations")).rows.map((r) => String(r.filename)),
  );

  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let ran = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`skip    ${file} (already applied)`);
      continue;
    }
    const sql = await readFile(join(migrationsDir, file), "utf-8");
    try {
      // executeMultiple is the libSQL API designed for multi-statement DDL scripts
      // (Transaction.execute misreports DDL success as SQLITE_OK errors).
      // Migration SQL uses IF NOT EXISTS throughout, so a partial failure is
      // safe to retry: the file simply stays unrecorded in _migrations.
      await db.executeMultiple(sql);
      await db.execute({ sql: "INSERT INTO _migrations (filename) VALUES (?)", args: [file] });
      console.log(`applied ${file}`);
      ran += 1;
    } catch (err) {
      console.error(`FAILED  ${file}:`, err);
      process.exit(1);
    }
  }

  const tables = (await db.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  )).rows.map((r) => String(r.name));

  console.log(
    `\nDone. ${ran} migration(s) applied. Target: ${isRemoteDbConfigured() ? "remote Turso (TURSO_DATABASE_URL)" : "local file:database/local.db"}`,
  );
  console.log(`Tables: ${tables.join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
