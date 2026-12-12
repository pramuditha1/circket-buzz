import { connection } from "next/server";
import { publicJson, publicRoute } from "@/server/http";
import { loadPublicLive } from "@/server/public/loaders";
import { getRuntimeSettings } from "@/server/services/settings";

/** Guests: live, upcoming and recent match cards. CDN-cached; no cookies. */
export const GET = publicRoute(async () => {
  await connection();
  const [body, s] = await Promise.all([loadPublicLive(), getRuntimeSettings()]);
  return publicJson(body, { sMaxAge: s.sMaxAge, swr: s.swr, etag: `W/"l-${body.version}"` });
});
