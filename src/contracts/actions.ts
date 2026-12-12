/**
 * Result of every admin Server Action (src/server/actions/*). Client-safe.
 * - code "auth": not logged in (send to /login)
 * - code "forbidden": logged in, but only the main admin may do this
 * - code "invalid": bad input
 * - code "conflict": e.g. the player is already in another team (offer "Move")
 */
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: "auth" | "forbidden" | "invalid" | "conflict" };
