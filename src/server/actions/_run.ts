/**
 * Shared plumbing for admin Server Actions (no "use server": not an action itself).
 * Every admin action goes through `adminAction`, which checks the session ITSELF.
 */
import { refresh } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/contracts/actions";
import { AuthError, requireAdmin, type AdminUser } from "@/server/auth";
import { ConflictError, UserError } from "@/server/services/errors";

export function actionError(e: unknown): ActionResult<never> {
  if (e instanceof AuthError) {
    return e.status === 403
      ? { ok: false, code: "forbidden", error: "Only the main admin can do this." }
      : { ok: false, code: "auth", error: "Please log in again." };
  }
  if (e instanceof ConflictError) return { ok: false, code: "conflict", error: e.message };
  if (e instanceof UserError) return { ok: false, code: "invalid", error: e.message };
  if (e instanceof ZodError) {
    const first = e.issues[0];
    const where = first?.path?.length ? `${first.path.join(".")}: ` : "";
    return { ok: false, code: "invalid", error: `Please check the form. ${where}${first?.message ?? ""}`.trim() };
  }
  if (e && typeof e === "object" && (e as { code?: unknown }).code === 11000) {
    return { ok: false, code: "invalid", error: "That name is already used." };
  }
  console.error("Server Action failed:", e);
  return { ok: false, error: "Something went wrong. Please try again." };
}

export async function adminAction<T>(
  fn: (user: AdminUser) => Promise<T>,
  opts: { refresh?: boolean; superOnly?: boolean } = {},
): Promise<ActionResult<T>> {
  let user: AdminUser;
  try {
    user = await requireAdmin();
  } catch (e) {
    return actionError(e);
  }
  if (opts.superOnly && !user.isSuper) return { ok: false, code: "forbidden", error: "Only the main admin can do this." };
  try {
    const data = await fn(user);
    if (opts.refresh !== false) refresh();
    return { ok: true, data };
  } catch (e) {
    return actionError(e);
  }
}
