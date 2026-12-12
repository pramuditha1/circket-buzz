import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { getDb } from "./mongo";
import { ensureIndexes } from "./indexes";
import { cols } from "./collections";

setupTestDb();

const user = (id: string, username: string, isSuper = false) => ({
  _id: id,
  username,
  usernameLower: username.toLowerCase(),
  passwordHash: "x",
  isSuper,
  mustChangePassword: false,
  sessionVersion: 1,
  disabled: false,
  createdAt: new Date(),
  createdBy: null,
  updatedAt: new Date(),
  lastLoginAt: null,
});

describe("indexes", () => {
  it("ensureIndexes twice is a no-op", async () => {
    const db = await getDb();
    const again = await ensureIndexes(db);
    expect(again.created).toEqual([]);
  });

  it("refuses a duplicate username (case-insensitive) and a second super user", async () => {
    const { users } = await cols();
    await users.insertOne(user("u1", "Admin", true));
    await expect(users.insertOne(user("u2", "admin"))).rejects.toMatchObject({ code: 11000 });
    await expect(users.insertOne(user("u3", "other", true))).rejects.toMatchObject({ code: 11000 });
    await users.insertOne(user("u4", "other2"));
    await users.insertOne(user("u5", "other3"));
    expect(await users.countDocuments()).toBe(3);
  });

  it("refuses non-memory URIs under vitest", async () => {
    const saved = process.env.MONGODB_URI;
    const g = globalThis as unknown as { __srMongo?: unknown };
    const keep = g.__srMongo;
    g.__srMongo = undefined;
    process.env.MONGODB_URI = "mongodb+srv://someone:secret@cluster0.example.net/";
    try {
      await expect(getDb()).rejects.toThrow("Refusing to use a non-memory MongoDB in tests");
    } finally {
      process.env.MONGODB_URI = saved;
      g.__srMongo = keep;
    }
  });
});
