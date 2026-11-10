import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

/** Apply migrations to the test database once before the run. */
export default async function setup() {
  try {
    process.loadEnvFile(".env.local");
  } catch {}
  const url = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/crease_test";
  if (!/test/i.test(url)) throw new Error(`Refusing to run tests against a non-test database: ${url}`);
  const pool = new Pool({ connectionString: url });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}
