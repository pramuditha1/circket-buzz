import { connection } from "next/server";
import { publicJson, publicRoute } from "@/server/http";
import { loadPublicStats } from "@/server/public/loaders";

/** Guests: leaderboards (all matches, or `?tournamentId=`). CDN-cached for 30 s. */
export const GET = publicRoute(async (req: Request) => {
  await connection();
  const tid = new URL(req.url).searchParams.get("tournamentId");
  const tournamentId = tid && tid.length <= 100 ? tid : undefined;
  const body = await loadPublicStats({ tournamentId });
  return publicJson(body, { sMaxAge: 30, swr: 60, sie: 300, etag: `W/"s-${tournamentId ?? "all"}-${body.version}"` });
});
