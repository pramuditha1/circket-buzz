import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Single shared connection pool. In development, Next.js hot-reloads modules,
 * so the pool is cached on `globalThis` to avoid leaking connections.
 */
const globalForDb = globalThis as unknown as { creasePool?: Pool };

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and point it at your Postgres.");
  }
  return new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
  });
}

export const pool = globalForDb.creasePool ?? createPool();
if (process.env.NODE_ENV === "development") globalForDb.creasePool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });

export type Database = typeof db;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Either the db or a transaction: services accept both. */
export type Executor = Database | Tx;

export { schema };
