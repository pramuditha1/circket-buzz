"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/contracts/actions";
import { createSession, destroySession, dummyHash, safeNext, validateNewPassword, verifyPassword, type AdminUser } from "@/server/auth";
import { UserError } from "@/server/services/errors";
import { checkLoginAllowed, clearLoginFailures, recordLoginFailure } from "@/server/rate-limit";
import { acceptInvite } from "@/server/services/invites";
import { changePassword, findUserByUsername, getUser, recordLogin } from "@/server/services/users";
import { actionError, adminAction } from "./_run";
import { PasswordSchema } from "@/server/validation";

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
}

const LoginSchema = z.object({
  username: z.string().trim().min(1, "Enter your username.").max(60),
  password: z.string().min(1, "Enter your password.").max(200),
  next: z.string().max(500).nullish(),
});

/** Public. Rate-limited. On success sets the session cookie and redirects (never returns ok). */
export async function loginAction(input: { username: string; password: string; next?: string | null }): Promise<ActionResult<null>> {
  let target: string;
  try {
    const { username, password, next } = LoginSchema.parse(input);
    const usernameLower = username.toLowerCase();
    const ip = await clientIp();
    if (!(await checkLoginAllowed(usernameLower, ip))) {
      return { ok: false, code: "invalid", error: "Too many tries. Please wait 10 minutes." };
    }
    const user = await findUserByUsername(usernameLower);
    const good = await verifyPassword(password, user?.passwordHash ?? (await dummyHash()));
    if (!user || !good || user.disabled) {
      await recordLoginFailure(usernameLower, ip);
      return { ok: false, code: "invalid", error: "Wrong username or password." };
    }
    await clearLoginFailures(usernameLower, ip);
    await recordLogin(user._id);
    await createSession(user);
    target = user.mustChangePassword ? "/admin/account?first=1" : safeNext(next);
  } catch (e) {
    return actionError(e);
  }
  redirect(target);
}

/** Public. Clears the session cookie and goes home. */
export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/");
}

const AcceptSchema = z.object({
  token: z.string().min(10).max(200),
  username: z.string().trim().min(1).max(60),
  password: PasswordSchema,
});

/** Public (the invite token is the credential). On success logs in and redirects to /admin. */
export async function acceptInviteAction(input: { token: string; username: string; password: string }): Promise<ActionResult<null>> {
  try {
    const { token, username, password } = AcceptSchema.parse(input);
    const user = await acceptInvite(token, { username, password });
    await createSession(user);
  } catch (e) {
    return actionError(e);
  }
  redirect("/admin");
}

const ChangeSchema = z.object({ current: PasswordSchema, next: z.string().max(200) });

/** Any admin (also while mustChangePassword). Keeps this device logged in, logs out the others. */
export async function changePasswordAction(input: { current: string; next: string }): Promise<ActionResult<null>> {
  return adminAction(async (user: AdminUser) => {
      const { current, next } = ChangeSchema.parse(input);
      const problem = validateNewPassword(next);
      if (problem) throw new UserError(problem);
      await changePassword(user.userId, current, next);
      const fresh = await getUser(user.userId);
      if (fresh) await createSession(fresh);
      return null;
  });
}
