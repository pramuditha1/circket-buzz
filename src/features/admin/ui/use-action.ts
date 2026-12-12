"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/contracts/actions";

type Failure = Extract<ActionResult<unknown>, { ok: false }>;

export interface RunOptions<T> {
  /** Toast text on success. */
  success?: string | ((data: T) => string);
  onOk?: (data: T) => void;
  /** Return true when the failure was handled (no toast). */
  onFail?: (r: Failure) => boolean | void;
}

/**
 * Runs an admin Server Action inside a transition: a toast for success or failure, a pending
 * flag for buttons, and a jump to the login page when the session has ended.
 */
export function useAdminAction() {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function run<T>(fn: () => Promise<ActionResult<T>>, opts: RunOptions<T> = {}) {
    startTransition(async () => {
      let r: ActionResult<T>;
      try {
        r = await fn();
      } catch {
        toast.error("Couldn't reach the server. Check your signal and try again.");
        return;
      }
      if (!r.ok) {
        if (opts.onFail?.(r)) return;
        toast.error(r.error);
        if (r.code === "auth") router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(r.data) : opts.success);
      opts.onOk?.(r.data);
    });
  }

  return { run, pending };
}
