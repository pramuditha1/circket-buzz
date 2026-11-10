/** npm run db:export [-- file.json]: dump the whole database to a JSON backup. */
import "./_env";
import { writeFileSync } from "node:fs";
import { pool } from "../src/db";
import { exportAll } from "../src/server/services/backup";

async function main() {
  const file = process.argv[2] ?? `crease-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const backup = await exportAll();
  writeFileSync(file, JSON.stringify(backup, null, 2));
  console.log(`Exported ${file}`);
  console.table(backup.counts);
  await pool.end();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
