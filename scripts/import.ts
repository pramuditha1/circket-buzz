/**
 * npm run db:import -- file.json [--merge]: load a JSON backup into the database in DATABASE_URL.
 * Default replaces everything; --merge keeps existing rows (newer copy wins).
 * Use it to move local data to a cloud database: set DATABASE_URL to the cloud DB, run db:migrate, then this.
 */
import "./_env";
import { readFileSync } from "node:fs";
import { pool } from "../src/db";
import { parseBackup, restoreBackup } from "../src/server/services/backup";

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("Usage: npm run db:import -- <file.json> [--merge]");
    process.exit(1);
  }
  const mode = args.includes("--merge") ? "merge" : "replace";
  const target = new URL(process.env.DATABASE_URL ?? "postgres://unset").host;
  console.log(`Importing ${file} into ${target} (${mode})…`);
  const summary = await restoreBackup(parseBackup(readFileSync(file, "utf8")), mode);
  console.table(summary.written);
  await pool.end();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
