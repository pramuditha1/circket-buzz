/** JSON response helpers for route handlers. */
import type { AdminUser } from "@/server/auth-core";
import { AuthError, requireAdmin } from "@/server/auth";

/** Cacheable on the Vercel CDN. Never sets cookies or Vary. */
export function publicJson(body: unknown, o: { sMaxAge: number; swr: number; sie?: number; etag?: string; status?: number }): Response {
  const headers: Record<string, string> = {
    "Cache-Control": `public, s-maxage=${o.sMaxAge}, stale-while-revalidate=${o.swr}, stale-if-error=${o.sie ?? 60}`,
  };
  if (o.etag) headers.ETag = o.etag;
  return Response.json(body, { status: o.status ?? 200, headers });
}

export function notFoundJson(): Response {
  return Response.json({ error: "not-found" }, { status: 404, headers: { "Cache-Control": "public, s-maxage=10" } });
}

/** Admin routes and errors: never cached. */
export function noStoreJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Throws a 401/403 Response (caught by adminRoute) when not a valid admin. */
export async function requireAdminApi(req: Request): Promise<AdminUser> {
  void req;
  try {
    return await requireAdmin();
  } catch (e) {
    if (e instanceof AuthError) {
      throw noStoreJson({ ok: false, code: e.status === 403 ? "forbidden" : "unauthorized", error: e.message }, e.status);
    }
    throw e;
  }
}

/** Wraps an admin route handler: auth first, thrown Responses returned, other errors → 500 no-store. */
export function adminRoute<C>(h: (req: Request, ctx: C, user: AdminUser) => Promise<Response>): (req: Request, ctx: C) => Promise<Response> {
  return async (req, ctx) => {
    try {
      const user = await requireAdminApi(req);
      return await h(req, ctx, user);
    } catch (e) {
      if (e instanceof Response) return e;
      if (e instanceof AuthError) return noStoreJson({ ok: false, code: e.status === 403 ? "forbidden" : "unauthorized", error: e.message }, e.status);
      console.error("Admin route failed:", e);
      return noStoreJson({ ok: false, code: "server-error", error: "Something went wrong. Please try again." }, 500);
    }
  };
}

/** Wraps a public route handler: errors → 500 no-store (the CDN keeps serving stale-if-error). */
export function publicRoute<C>(h: (req: Request, ctx: C) => Promise<Response>): (req: Request, ctx: C) => Promise<Response> {
  return async (req, ctx) => {
    try {
      return await h(req, ctx);
    } catch (e) {
      console.error("Public route failed:", e);
      return noStoreJson({ error: "server-error" }, 500);
    }
  };
}

/** Short stable hash for ETags / version strings. */
export function shortHash(s: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(36);
}
