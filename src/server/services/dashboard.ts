import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import { matches, players, teams, tournaments } from "@/db/schema";
import { listMatches } from "./matches";
import { getLeaderboards } from "./stats";

export async function getDashboard() {
  const [[p], [t], [tn], [done]] = await Promise.all([
    db.select({ n: count() }).from(players).where(eq(players.archived, false)),
    db.select({ n: count() }).from(teams).where(eq(teams.archived, false)),
    db.select({ n: count() }).from(tournaments),
    db.select({ n: count() }).from(matches).where(eq(matches.status, "completed")),
  ]);
  const [live, recent, board] = await Promise.all([
    listMatches({ statuses: ["live", "innings-break"], order: "recent" }),
    listMatches({ statuses: ["completed"], order: "recent", limit: 4 }),
    getLeaderboards({}, 3),
  ]);
  const upcoming = (await listMatches({ statuses: ["scheduled"], limit: 12 })).filter((m) => m.teamA && m.teamB).slice(0, 4);
  return {
    counts: { players: p.n, teams: t.n, tournaments: tn.n, matches: done.n },
    live,
    upcoming,
    recent,
    board,
  };
}
