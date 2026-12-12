/**
 * MongoDB client (server-side only; no "server-only" import because tsx scripts and vitest use it).
 * One client per process, cached on globalThis. Never log the URI.
 */
import { MongoClient, type Db } from "mongodb";
import { attachDatabasePool } from "@vercel/functions";

const g = globalThis as unknown as { __srMongo?: { client: MongoClient; uri: string } };

const MEMORY_URI = /^mongodb:\/\/127\.0\.0\.1:\d+\/?$/;

function mongoUri(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (process.env.VITEST && !MEMORY_URI.test(uri)) throw new Error("Refusing to use a non-memory MongoDB in tests");
  return uri;
}

export function dbName(): string {
  return process.env.MONGODB_DB || "sr_cricket";
}

/** Host part of a MongoDB URI with credentials removed (for logs). */
export function redactedHost(uri: string | undefined = process.env.MONGODB_URI): string {
  if (!uri) return "(none)";
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri);
  return m ? m[1] : "(unparsable)";
}

export function getMongoClient(): MongoClient {
  const uri = mongoUri();
  if (g.__srMongo && g.__srMongo.uri === uri) return g.__srMongo.client;
  if (g.__srMongo) {
    // URI changed (tests): drop the old client.
    void g.__srMongo.client.close().catch(() => {});
    g.__srMongo = undefined;
  }
  const client = new MongoClient(uri, {
    appName: "sr-cricket",
    maxPoolSize: 10,
    minPoolSize: 0,
    maxIdleTimeMS: 5000,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
  });
  try {
    attachDatabasePool(client);
  } catch (e) {
    console.warn("attachDatabasePool failed (continuing):", (e as Error).message);
  }
  g.__srMongo = { client, uri };
  return client;
}

export async function getDb(): Promise<Db> {
  return getMongoClient().db(dbName());
}

/** Scripts and tests only. */
export async function closeMongo(): Promise<void> {
  const cur = g.__srMongo;
  g.__srMongo = undefined;
  if (cur) await cur.client.close();
}
