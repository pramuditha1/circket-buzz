import { afterAll, beforeEach } from "vitest";
import { pool } from "@/db";
import { clearAllData } from "@/server/services/backup";

/** Call at the top of a DB test file: wipes tables before each test. */
export function setupTestDb() {
  beforeEach(async () => {
    if (!/test/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL is not a test database");
    await clearAllData();
  });
  afterAll(async () => {
    await pool.end();
  });
}
