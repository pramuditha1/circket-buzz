/**
 * Admin authentication: bcrypt password hashes + a jose HS256 JWT in the httpOnly cookie
 * `sr_session`. `requireAdmin()` must be called inside EVERY admin Server Action, route handler
 * and page (the proxy is only a convenience redirect).
 */
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { UserDoc } from "@/db/types";
import { AuthError, MAX_AGE_S, SESSION_COOKIE, adminFromSession, forgetUser, signSession, verifySession, type AdminUser, type Session } from "./auth-core";

export {
  AuthError,
  SESSION_COOKIE,
  adminFromSession,
  dummyHash,
  forgetUser,
  hashPassword,
  signSession,
  validateNewPassword,
  validateUsername,
  verifyPassword,
  verifySession,
} from "./auth-core";
export type { AdminUser, Session } from "./auth-core";

// ─── Cookie session ─────────────────────────────────────────────────────────

/** Server Actions and route handlers only (cookies can't be set during render). */
export async function createSession(user: Pick<UserDoc, "_id" | "username" | "isSuper" | "sessionVersion">): Promise<void> {
  const token = await signSession({ userId: user._id, username: user.username, isSuper: user.isSuper, sv: user.sessionVersion });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_S,
  });
  forgetUser(user._id);
}

export async function destroySession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Verifies the JWT only (no DB). Deduplicated per request. Never call from guest API routes. */
export const getSession: () => Promise<Session | null> = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySession(token);
});

/** For Server Actions and route handlers: throws AuthError (401) when not a valid admin. */
export async function requireAdmin(): Promise<AdminUser> {
  return adminFromSession(await getSession());
}

/**
 * For admin pages: redirects to /login?next=<path> instead of throwing, and to
 * /admin/account?first=1 while the user must change a temporary password.
 */
export async function requireAdminPage(path: string): Promise<AdminUser> {
  let user: AdminUser;
  try {
    user = await requireAdmin();
  } catch (e) {
    if (e instanceof AuthError) redirect(`/login?next=${encodeURIComponent(safeNext(path))}`);
    throw e;
  }
  if (user.mustChangePassword && !path.startsWith("/admin/account")) redirect("/admin/account?first=1");
  return user;
}

/** Same check as requireAdmin, but returns null instead of throwing (layouts, optional UI). */
export async function getAdmin(): Promise<AdminUser | null> {
  try {
    return await requireAdmin();
  } catch {
    return null;
  }
}

/** A post-login redirect target: must start with "/admin" and not "//"; otherwise "/admin". */
export function safeNext(next: string | null | undefined): string {
  if (typeof next !== "string" || !next.startsWith("/admin") || next.startsWith("//") || next.includes("\\")) return "/admin";
  return next;
}

/** Route handler POSTs: the Origin's host must equal the Host header. Throws AuthError(403). */
export function sameOriginOrThrow(req: Request): void {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) throw new AuthError("Cross-site request refused.", 403);
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AuthError("Cross-site request refused.", 403);
  }
  if (originHost !== host.split(",")[0].trim()) throw new AuthError("Cross-site request refused.", 403);
}
