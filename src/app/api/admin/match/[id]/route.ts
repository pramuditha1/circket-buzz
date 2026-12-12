import { adminRoute, noStoreJson } from "@/server/http";
import { getScorerMatch } from "@/server/services/scoring";

type Ctx = { params: Promise<{ id: string }> };

/** Admin: the scorer's initial / resync state (ScorerMatch). Never cached. */
export const GET = adminRoute<Ctx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  const match = id && id.length <= 100 ? await getScorerMatch(id) : null;
  if (!match) return noStoreJson({ ok: false, code: "not-found", error: "This match was not found." }, 404);
  return noStoreJson(match);
});
