import { createHash, randomBytes } from "node:crypto";
import type { InviteView } from "@/contracts/models";
import { cols } from "@/db/collections";
import { newId } from "@/db/ids";
import type { UserDoc } from "@/db/types";
import type { AdminUser } from "@/server/auth-core";
import { UserError, assert } from "./errors";
import { insertUser } from "./users";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** Creates a single-use invite (7 days). The raw token is returned once and never stored. */
export async function createInvite(by: AdminUser, now = new Date()): Promise<{ id: string; token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const { invites } = await cols();
  const id = newId();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  await invites.insertOne({
    _id: id,
    tokenHash: hashToken(token),
    createdBy: by.userId,
    createdByName: by.username,
    createdAt: now,
    expiresAt,
    usedAt: null,
    usedBy: null,
    revokedAt: null,
  });
  return { id, token, expiresAt };
}

/** Pending invites only (not used, not revoked, not expired), newest first. */
export async function listInvites(now = new Date()): Promise<InviteView[]> {
  const { invites } = await cols();
  const docs = await invites
    .find({ usedAt: null, revokedAt: null, expiresAt: { $gt: now } }, { projection: { tokenHash: 0 } })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map((d) => ({
    id: d._id,
    createdByName: d.createdByName,
    createdAt: d.createdAt.toISOString(),
    expiresAt: d.expiresAt.toISOString(),
  }));
}

export async function revokeInvite(id: string, by: AdminUser): Promise<void> {
  void by;
  const { invites } = await cols();
  const r = await invites.updateOne({ _id: id, usedAt: null, revokedAt: null }, { $set: { revokedAt: new Date() } });
  assert(r.matchedCount === 1, "That invite was already used or cancelled.");
}

export type InviteCheck =
  | { ok: true; invitedBy: string; expiresAt: Date }
  | { ok: false; reason: "invalid" | "used" | "expired" | "revoked" };

export async function checkInvite(token: string, now = new Date()): Promise<InviteCheck> {
  if (typeof token !== "string" || token.length < 10 || token.length > 200) return { ok: false, reason: "invalid" };
  const { invites } = await cols();
  const d = await invites.findOne({ tokenHash: hashToken(token) });
  if (!d) return { ok: false, reason: "invalid" };
  if (d.usedAt) return { ok: false, reason: "used" };
  if (d.revokedAt) return { ok: false, reason: "revoked" };
  if (d.expiresAt <= now) return { ok: false, reason: "expired" };
  return { ok: true, invitedBy: d.createdByName, expiresAt: d.expiresAt };
}

const REASON_TEXT = {
  invalid: "This invite link is not valid. Ask an admin for a new one.",
  used: "This invite link was already used. Ask an admin for a new one.",
  expired: "This invite link has expired. Ask an admin for a new one.",
  revoked: "This invite link was cancelled. Ask an admin for a new one.",
} as const;

/** Claims the invite atomically, then creates the admin. A taken username un-claims the invite. */
export async function acceptInvite(token: string, input: { username: string; password: string }, now = new Date()): Promise<UserDoc> {
  const check = await checkInvite(token, now);
  if (!check.ok) throw new UserError(REASON_TEXT[check.reason]);
  const { invites } = await cols();
  const tokenHash = hashToken(token);
  const claimed = await invites.findOneAndUpdate(
    { tokenHash, usedAt: null, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { returnDocument: "after" },
  );
  if (!claimed) throw new UserError(REASON_TEXT.used);
  let user: UserDoc;
  try {
    user = await insertUser({ username: input.username, password: input.password, mustChangePassword: false }, claimed.createdBy);
  } catch (e) {
    await invites.updateOne({ _id: claimed._id }, { $set: { usedAt: null } });
    throw e;
  }
  await invites.updateOne({ _id: claimed._id }, { $set: { usedBy: user._id } });
  return user;
}
