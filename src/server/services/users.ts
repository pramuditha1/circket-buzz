import type { AdminUserView } from "@/contracts/models";
import { cols } from "@/db/collections";
import { newId } from "@/db/ids";
import type { UserDoc } from "@/db/types";
import { forgetUser, hashPassword, validateNewPassword, validateUsername, verifyPassword, type AdminUser } from "@/server/auth-core";
import { UserError, assert } from "./errors";

export async function findUserByUsername(username: string): Promise<UserDoc | null> {
  const { users } = await cols();
  return users.findOne({ usernameLower: username.trim().toLowerCase() });
}

export async function getUser(id: string): Promise<UserDoc | null> {
  const { users } = await cols();
  return users.findOne({ _id: id });
}

export async function recordLogin(userId: string): Promise<void> {
  const { users } = await cols();
  await users.updateOne({ _id: userId }, { $set: { lastLoginAt: new Date() } });
}

function toView(u: UserDoc, names: Map<string, string>): AdminUserView {
  return {
    id: u._id,
    username: u.username,
    isSuper: u.isSuper,
    disabled: u.disabled,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt.toISOString(),
    createdByName: u.createdBy ? (names.get(u.createdBy) ?? null) : null,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
  };
}

/** All admins (super first, then by name), including removed ones (`disabled`). */
export async function listUsers(): Promise<AdminUserView[]> {
  const { users } = await cols();
  const all = await users.find({}, { projection: { passwordHash: 0 } }).toArray();
  const names = new Map(all.map((u) => [u._id, u.username]));
  return all
    .sort((a, b) => Number(b.isSuper) - Number(a.isSuper) || a.usernameLower.localeCompare(b.usernameLower))
    .map((u) => toView(u, names));
}

export async function insertUser(
  input: { username: string; password: string; mustChangePassword: boolean; isSuper?: boolean },
  createdBy: string | null,
): Promise<UserDoc> {
  const username = input.username.trim();
  const badName = validateUsername(username);
  if (badName) throw new UserError(badName);
  const badPw = validateNewPassword(input.password);
  if (badPw) throw new UserError(badPw);
  const { users } = await cols();
  const now = new Date();
  const doc: UserDoc = {
    _id: newId(),
    username,
    usernameLower: username.toLowerCase(),
    passwordHash: await hashPassword(input.password),
    isSuper: input.isSuper === true,
    mustChangePassword: input.mustChangePassword,
    sessionVersion: 1,
    disabled: false,
    createdAt: now,
    createdBy,
    updatedAt: now,
    lastLoginAt: null,
  };
  try {
    await users.insertOne(doc);
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new UserError("That username is taken.");
    throw e;
  }
  return doc;
}

export async function createUser(
  input: { username: string; password: string; mustChangePassword: boolean },
  by: AdminUser,
): Promise<AdminUserView> {
  const doc = await insertUser(input, by.userId);
  return toView(doc, new Map([[by.userId, by.username]]));
}

/** Verifies the current password; bumps sessionVersion (logs out every other device). */
export async function changePassword(userId: string, current: string, next: string): Promise<{ sessionVersion: number }> {
  const user = await getUser(userId);
  assert(user && !user.disabled, "Please log in again.");
  assert(await verifyPassword(current, user.passwordHash), "Your current password is wrong.");
  const problem = validateNewPassword(next);
  if (problem) throw new UserError(problem);
  assert(next !== current, "Pick a new password that is different from the current one.");
  const { users } = await cols();
  const r = await users.findOneAndUpdate(
    { _id: userId },
    { $set: { passwordHash: await hashPassword(next), mustChangePassword: false, updatedAt: new Date() }, $inc: { sessionVersion: 1 } },
    { returnDocument: "after", projection: { sessionVersion: 1 } },
  );
  forgetUser(userId);
  return { sessionVersion: r?.sessionVersion ?? user.sessionVersion + 1 };
}

/** Super admin only: set a temporary password; the user must change it on next login. */
export async function resetPassword(targetId: string, tempPassword: string, by: AdminUser): Promise<void> {
  assert(by.isSuper, "Only the main admin can do this.");
  const target = await getUser(targetId);
  assert(target, "That admin was not found.");
  assert(!target.isSuper || target._id === by.userId, "The main admin's password can only be changed by the main admin.");
  const problem = validateNewPassword(tempPassword);
  if (problem) throw new UserError(problem);
  const { users } = await cols();
  await users.updateOne(
    { _id: targetId },
    {
      $set: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true, disabled: false, updatedAt: new Date() },
      $inc: { sessionVersion: 1 },
    },
  );
  forgetUser(targetId);
}

/** Super admin only. Not yourself, not the super admin. Soft delete (disabled) + logout everywhere. */
export async function removeUser(targetId: string, by: AdminUser): Promise<void> {
  assert(by.isSuper, "Only the main admin can do this.");
  assert(targetId !== by.userId, "You can't remove yourself.");
  const target = await getUser(targetId);
  assert(target, "That admin was not found.");
  assert(!target.isSuper, "The main admin can't be removed.");
  const { users } = await cols();
  await users.updateOne({ _id: targetId }, { $set: { disabled: true, updatedAt: new Date() }, $inc: { sessionVersion: 1 } });
  forgetUser(targetId);
}

/**
 * Creates the super admin from env if none exists ($setOnInsert only: never overwrites a password).
 * With `resetPassword`, sets the hash from env and logs out every session of the super admin.
 */
export async function ensureSuperAdmin(
  env: { username?: string; password?: string },
  opts: { resetPassword?: boolean } = {},
): Promise<"created" | "exists" | "reset" | "skipped"> {
  const { users } = await cols();
  const existing = await users.findOne({ isSuper: true });
  const username = (env.username || "admin").trim();
  if (existing) {
    if (existing.usernameLower !== username.toLowerCase()) {
      console.warn(`ensureSuperAdmin: the main admin is "${existing.username}", env says "${username}". Nothing changed.`);
    }
    if (opts.resetPassword) {
      if (!env.password) throw new Error("SUPER_ADMIN_PASSWORD is not set");
      const problem = validateNewPassword(env.password);
      if (problem) throw new Error(`SUPER_ADMIN_PASSWORD: ${problem}`);
      await users.updateOne(
        { _id: existing._id },
        { $set: { passwordHash: await hashPassword(env.password), mustChangePassword: false, disabled: false, updatedAt: new Date() }, $inc: { sessionVersion: 1 } },
      );
      return "reset";
    }
    return "exists";
  }
  if (!env.password) return "skipped";
  const problem = validateNewPassword(env.password);
  if (problem) throw new Error(`SUPER_ADMIN_PASSWORD: ${problem}`);
  const badName = validateUsername(username);
  if (badName) throw new Error(`SUPER_ADMIN_USERNAME: ${badName}`);
  const now = new Date();
  const r = await users.updateOne(
    { isSuper: true },
    {
      $setOnInsert: {
        _id: newId(),
        username,
        usernameLower: username.toLowerCase(),
        passwordHash: await hashPassword(env.password),
        isSuper: true,
        mustChangePassword: false,
        sessionVersion: 1,
        disabled: false,
        createdAt: now,
        createdBy: null,
        updatedAt: now,
        lastLoginAt: null,
      },
    },
    { upsert: true },
  );
  return r.upsertedCount ? "created" : "exists";
}
