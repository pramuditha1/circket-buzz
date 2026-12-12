/**
 * Manual, idempotent seed of the initial teams, players and tournaments (docs/v2/00-BRIEF.md §5).
 * Insert-if-missing by seedKey: never duplicates, never deletes, never overwrites admin edits.
 * Skips when already seeded unless --force. Ensures indexes itself, so it is safe on an empty DB.
 */
import { loadEnv } from "./_env";
import { closeMongo, dbName, redactedHost } from "../src/db/mongo";
import { seedInitialData } from "../src/server/services/seed";

async function main(): Promise<number> {
  loadEnv();
  if (!process.env.MONGODB_URI) {
    console.error("db:seed: MONGODB_URI is not set");
    return 1;
  }
  console.log(`db:seed: host ${redactedHost()} db ${dbName()}`);
  const r = await seedInitialData({ force: process.argv.includes("--force") });
  if (r.skipped) console.log(`db:seed: skipped. ${r.notes.join(" ")}`);
  else console.log(`db:seed: inserted ${r.teams} teams, ${r.players} players, ${r.tournaments} tournaments.`);
  for (const n of r.skipped ? [] : r.notes) console.log(`db:seed: note: ${n}`);
  return 0;
}

main()
  .then(async (code) => {
    await closeMongo().catch(() => {});
    process.exit(code);
  })
  .catch(async (e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`db:seed: failed: ${message.replace(/mongodb(\+srv)?:\/\/[^\s]+/g, "<uri>")}`);
    await closeMongo().catch(() => {});
    process.exit(1);
  });
