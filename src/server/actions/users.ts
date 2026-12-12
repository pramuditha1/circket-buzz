"use server";

import { headers } from "next/headers";
import { z } from "zod";
import type { ActionResult } from "@/contracts/actions";
import type { AdminUserView } from "@/contracts/models";
import { createInvite, revokeInvite } from "@/server/services/invites";
import { createUser, removeUser, resetPassword } from "@/server/services/users";
import { Id, PasswordSchema, UsernameSchema } from "@/server/validation";
import { adminAction } from "./_run";

async function publicOrigin(): Promise<string> {
  const base = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (base) return base;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}

/** Any admin: create an admin with a temporary password (must change it on first login). */
export async function createUserAction(input: { username: string; tempPassword: string }): Promise<ActionResult<AdminUserView>> {
  return adminAction(async (by) => {
    const { username, tempPassword } = z.object({ username: UsernameSchema, tempPassword: PasswordSchema }).parse(input);
    return createUser({ username, password: tempPassword, mustChangePassword: true }, by);
  });
}

/** Super admin only. */
export async function resetPasswordAction(userId: string, tempPassword: string): Promise<ActionResult<null>> {
  return adminAction(
    async (by) => {
      await resetPassword(Id.parse(userId), PasswordSchema.parse(tempPassword), by);
      return null;
    },
    { superOnly: true },
  );
}

/** Super admin only. Not yourself, not the super admin. */
export async function removeUserAction(userId: string): Promise<ActionResult<null>> {
  return adminAction(
    async (by) => {
      await removeUser(Id.parse(userId), by);
      return null;
    },
    { superOnly: true },
  );
}

/** Any admin. The raw link is returned once and never stored. */
export async function createInviteAction(): Promise<ActionResult<{ url: string; expiresAt: string }>> {
  return adminAction(async (by) => {
    const { token, expiresAt } = await createInvite(by);
    return { url: `${await publicOrigin()}/invite/${token}`, expiresAt: expiresAt.toISOString() };
  });
}

/** Any admin. */
export async function revokeInviteAction(inviteId: string): Promise<ActionResult<null>> {
  return adminAction(async (by) => {
    await revokeInvite(Id.parse(inviteId), by);
    return null;
  });
}
