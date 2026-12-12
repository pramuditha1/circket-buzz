/**
 * Runs before every build (`npm run build`): ensure indexes + create the super admin from env if
 * missing. Never deletes, never seeds team data, never overwrites a password (except with
 * --reset-super-password). Non-strict by default: on any error or a 15 s timeout it logs a
 * warning and exits 0 so the build continues (--strict exits 1).
 */
import { loadEnv } from "./_env";
import { closeMongo, dbName, getDb, redactedHost } from "../src/db/mongo";
import { ensureIndexes } from "../src/db/indexes";
import { ensureSuperAdmin } from "../src/server/services/users";

const strict = process.argv.includes("--strict");
const resetSuper = process.argv.includes("--reset-super-password");

async function main(): Promise<void> {
  loadEnv();
  if (!process.env.MONGODB_URI) {
    console.log("db:auto skipped (no MONGODB_URI)");
    return;
  }
  console.log(`db:auto: host ${redactedHost()} db ${dbName()}`);
  const db = await getDb();
  const { created } = await ensureIndexes(db);
  console.log(created.length ? `db:auto: created indexes ${created.join(", ")}` : "db:auto: indexes ok");
  const r = await ensureSuperAdmin(
    { username: process.env.SUPER_ADMIN_USERNAME, password: process.env.SUPER_ADMIN_PASSWORD },
    { resetPassword: resetSuper },
  );
  const msg = {
    created: "main admin created",
    exists: "main admin exists (unchanged)",
    reset: "main admin password reset from SUPER_ADMIN_PASSWORD; all their sessions logged out",
    skipped: "no main admin yet and SUPER_ADMIN_PASSWORD is not set (skipped)",
  }[r];
  console.log(`db:auto: ${msg}`);
}

const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out after 15 s")), 15_000).unref());

Promise.race([main(), timeout])
  .then(async () => {
    await closeMongo().catch(() => {});
    process.exit(0);
  })
  .catch(async (e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(`db:auto: WARN ${message.replace(/mongodb(\+srv)?:\/\/[^\s]+/g, "<uri>")}`);
    await closeMongo().catch(() => {});
    process.exit(strict ? 1 : 0);
  });
