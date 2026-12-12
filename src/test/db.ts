/**
 * In-memory MongoDB for tests. Three locks keep tests off Atlas: vitest never loads .env.local,
 * this helper regex-checks the memory URI, and src/db/mongo.ts refuses non-127.0.0.1 URIs under VITEST.
 */
import { afterAll, beforeAll, beforeEach } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { closeMongo, getDb } from "@/db/mongo";
import { ensureIndexes } from "@/db/indexes";
import { resetPublicCaches } from "@/server/public/cache";

const MEMORY_URI = /^mongodb:\/\/127\.0\.0\.1:\d+\/?$/;

export function setupTestDb(): void {
  let mem: MongoMemoryServer;
  beforeAll(async () => {
    mem = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
    const uri = mem.getUri();
    if (!MEMORY_URI.test(uri)) throw new Error("Refusing a non-memory MongoDB URI in tests");
    process.env.MONGODB_URI = uri;
    process.env.MONGODB_DB = "sr_cricket_test";
  });
  beforeEach(async () => {
    const db = await getDb();
    if (db.databaseName !== "sr_cricket_test") throw new Error("Not the test database");
    await db.dropDatabase();
    await ensureIndexes(db);
    resetPublicCaches();
  });
  afterAll(async () => {
    await closeMongo();
    await mem?.stop();
  });
}
