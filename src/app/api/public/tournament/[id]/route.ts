import { notFoundJson, publicJson, publicRoute } from "@/server/http";
import { loadPublicTournament } from "@/server/public/loaders";
import { getRuntimeSettings } from "@/server/services/settings";

type Ctx = { params: Promise<{ id: string }> };

/** Guests: a tournament with its matches (bracket input) and points tables. CDN-cached. */
export const GET = publicRoute<Ctx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  if (!id || id.length > 100) return notFoundJson();
  const [body, s] = await Promise.all([loadPublicTournament(id), getRuntimeSettings()]);
  if (!body) return notFoundJson();
  return publicJson(body, { sMaxAge: s.sMaxAge, swr: s.swr, etag: `W/"t-${body.id}-${body.version}"` });
});
