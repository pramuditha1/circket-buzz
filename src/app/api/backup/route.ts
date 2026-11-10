import { exportAll } from "@/server/services/backup";

export const dynamic = "force-dynamic";

/** GET /api/backup → downloads the whole database as one JSON file. */
export async function GET() {
  const backup = await exportAll();
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const name = `crease-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
