import { sameOriginOrThrow } from "@/server/auth";
import { adminRoute, noStoreJson } from "@/server/http";
import { applyMatchEvents } from "@/server/services/scoring";
import { EventsRequestSchema } from "@/server/validation";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Admin: apply scoring events (§6.4). 200 applied / duplicate, 400 bad request, 401 not logged
 * in, 403 cross-site, 404 no match, 409 conflict (another phone scored), 422 invalid event.
 */
export const POST = adminRoute<Ctx>(async (req, ctx, user) => {
  sameOriginOrThrow(req);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return noStoreJson({ ok: false, code: "bad-request", error: "Send JSON." }, 400);
  }
  const { id } = await ctx.params;
  if (!id || id.length > 100) return noStoreJson({ ok: false, code: "not-found", error: "This match was not found." }, 404);
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return noStoreJson({ ok: false, code: "bad-request", error: "Invalid JSON." }, 400);
  }
  const parsed = EventsRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return noStoreJson({ ok: false, code: "bad-request", error: `Invalid request: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim() }, 400);
  }
  const { status, body } = await applyMatchEvents(id, parsed.data as Parameters<typeof applyMatchEvents>[1], user);
  return noStoreJson(body, status);
});
