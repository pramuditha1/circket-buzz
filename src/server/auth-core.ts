/**
 * Auth building blocks without Next.js request APIs (usable from scripts and tests):
 * password hashing, JWT sign/verify, and the cached users-collection check.
 */
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cols } from "@/db/collections";
import type { UserDoc } from "@/db/types";

export const SESSION_COOKIE = "sr_session";
export const MAX_AGE_S = 60 * 60 * 24 * 30;
const ISSUER = "sr-cricket";
const AUDIENCE = "admin";

export interface Session {
  userId: string;
  username: string;
  isSuper: boolean;
  sv: number;
}
export interface AdminUser extends Session {
  mustChangePassword: boolean;
}

export class AuthError extends Error {
  status: 401 | 403;
  constructor(message = "Please log in again.", status: 401 | 403 = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

// ─── Passwords ──────────────────────────────────────────────────────────────

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | null = null;
/** A real bcrypt hash to compare against when the username is unknown (same timing as a wrong password). */
export function dummyHash(): Promise<string> {
  dummy ??= bcrypt.hash("sr-cricket-dummy-password", 10);
  return dummy;
}

/** 8–72 characters (bcrypt only uses 72 bytes). Returns a message, or null when fine. */
export function validateNewPassword(p: string): string | null {
  if (typeof p !== "string" || p.length < 8) return "Use at least 8 characters.";
  if (new TextEncoder().encode(p).length > 72) return "Use at most 72 characters.";
  return null;
}

const USERNAME_RE = /^[A-Za-z0-9._-]{3,30}$/;
/** 3–30 characters: letters, numbers, dot, dash, underscore. Returns a message, or null. */
export function validateUsername(u: string): string | null {
  return USERNAME_RE.test(u.trim()) ? null : "Username: 3–30 letters, numbers, dots, dashes or underscores.";
}

// ─── JWT ────────────────────────────────────────────────────────────────────

function secretKey(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(s);
}

export async function signSession(s: Session): Promise<string> {
  return new SignJWT({ un: s.username, sup: s.isSuper, sv: s.sv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_S}s`)
    .sign(secretKey());
}

export async function verifySession(token: string | undefined | null): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.un !== "string" || typeof payload.sv !== "number") return null;
    return { userId: payload.sub, username: payload.un, isSuper: payload.sup === true, sv: payload.sv };
  } catch {
    return null;
  }
}

// ─── User check with a 30 s in-process cache ────────────────────────────────

const USER_TTL_MS = 30_000;
const userCache = new Map<string, { at: number; user: Pick<UserDoc, "_id" | "disabled" | "sessionVersion" | "mustChangePassword" | "isSuper" | "username"> | null }>();

/** Drop the cached user (after a password change, removal, …) in this instance. */
export function forgetUser(userId: string): void {
  userCache.delete(userId);
}

async function loadUser(userId: string) {
  const hit = userCache.get(userId);
  if (hit && Date.now() - hit.at < USER_TTL_MS) return hit.user;
  const { users } = await cols();
  const user = await users.findOne(
    { _id: userId },
    { projection: { _id: 1, disabled: 1, sessionVersion: 1, mustChangePassword: 1, isSuper: 1, username: 1 } },
  );
  userCache.set(userId, { at: Date.now(), user });
  if (userCache.size > 500) userCache.delete(userCache.keys().next().value as string);
  return user;
}

/** Checks a verified session against the users collection (exists, enabled, same sessionVersion). */
export async function adminFromSession(session: Session | null): Promise<AdminUser> {
  if (!session) throw new AuthError();
  const user = await loadUser(session.userId);
  if (!user || user.disabled || user.sessionVersion !== session.sv) throw new AuthError();
  return {
    userId: user._id,
    username: user.username,
    isSuper: user.isSuper,
    sv: user.sessionVersion,
    mustChangePassword: user.mustChangePassword,
  };
}

