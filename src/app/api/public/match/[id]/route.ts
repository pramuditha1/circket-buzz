import { notFoundJson, publicJson, publicRoute } from "@/server/http";
import { loadPublicMatch } from "@/server/public/loaders";
import { getRuntimeSettings } from "@/server/services/settings";

type Ctx = { params: Promise<{ id: string }> };

/** Guests: one match (score, scorecard). CDN-cached; no cookies. */
export const GET = publicRoute<Ctx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  if (!id || id.length > 100) return notFoundJson();
  const [body, s] = await Promise.all([loadPublicMatch(id), getRuntimeSettings()]);
  if (!body) return notFoundJson();
  return publicJson(body, { sMaxAge: s.sMaxAge, swr: s.swr, etag: `W/"m-${body.id}-${body.version}"` });
});
