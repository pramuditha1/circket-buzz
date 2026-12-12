import { adminRoute } from "@/server/http";
import { exportAll } from "@/server/services/backup";

/** Admin: download a JSON export (teams, players, tournaments, matches; never users). */
export const GET = adminRoute(async () => {
  const data = await exportAll();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new Response(JSON.stringify(data, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sr-cricket-backup-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
