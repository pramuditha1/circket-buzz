"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/contracts/actions";

/**
 * Call a server action, show its error as a toast, and return the data
 * (or `undefined` on failure). Keeps components free of try/catch noise.
 */
export async function call<T>(
  promise: Promise<ActionResult<T>>,
  opts: CallOptions<T> = {},
): Promise<T | undefined> {
  const r = await settle(promise, opts);
  return r.ok ? r.data : undefined;
}

export interface CallOptions<T> {
  success?: string | ((data: T) => string);
  description?: string;
}

/** Like `call`, but returns the full result so `void` actions can be checked for success. */
export async function settle<T>(promise: Promise<ActionResult<T>>, opts: CallOptions<T> = {}): Promise<ActionResult<T>> {
  try {
    const r = await promise;
    if (!r.ok) toast.error(r.error);
    else if (opts.success)
      toast.success(typeof opts.success === "function" ? opts.success(r.data) : opts.success, { description: opts.description });
    return r;
  } catch {
    const error = "Couldn't reach the server. Check that the app is running.";
    toast.error(error);
    return { ok: false, error };
  }
}

/** `call` inside a transition, with a pending flag for disabling buttons. */
export function useAct() {
  const [pending, startTransition] = useTransition();
  function act<T>(
    fn: () => Promise<ActionResult<T>>,
    opts: CallOptions<T> & { onOk?: (data: T) => void } = {},
  ) {
    startTransition(async () => {
      const r = await settle(fn(), opts);
      if (r.ok) opts.onOk?.(r.data);
    });
  }
  return { act, pending };
}
