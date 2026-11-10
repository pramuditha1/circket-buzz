import { and, asc, desc, eq, inArray, ne, type SQL } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { balls, innings, matches, players, teamPlayers, teams, type MatchRow, type PlayerRow } from "@/db/schema";
import { deriveInnings, type InningsSummary } from "@/domain/scoring";
import {
  aggregatePlayerStats,
  leaderboard,
  type LeaderboardEntry,
  type LeaderboardKey,
  type MatchData,
  type PlayerStats,
} from "@/domain/stats";
import { toBallEvent } from "./convert";

export interface StatsFilter {
  tournamentId?: string;
  divisionId?: string;
  matchIds?: string[];
}

/** Load matches (with innings and balls) in the shape the pure stats functions expect. */
export async function loadMatchData(filter: StatsFilter = {}, ex: Executor = db): Promise<(MatchData & { row: MatchRow })[]> {
  const conds: SQL[] = [ne(matches.status, "scheduled")];
  if (filter.tournamentId) conds.push(eq(matches.tournamentId, filter.tournamentId));
  if (filter.divisionId) conds.push(eq(matches.divisionId, filter.divisionId));
  if (filter.matchIds) {
    if (filter.matchIds.length === 0) return [];
    conds.push(inArray(matches.id, filter.matchIds));
  }
  const ms = await ex.select().from(matches).where(and(...conds)).orderBy(asc(matches.startedAt));
  if (ms.length === 0) return [];
  const ids = ms.map((m) => m.id);
  const inns = await ex.select().from(innings).where(inArray(innings.matchId, ids)).orderBy(asc(innings.number));
  const bs = await ex.select().from(balls).where(inArray(balls.matchId, ids)).orderBy(asc(balls.seq));
  const ballsByInnings = new Map<string, ReturnType<typeof toBallEvent>[]>();
  for (const b of bs) ballsByInnings.set(b.inningsId, [...(ballsByInnings.get(b.inningsId) ?? []), toBallEvent(b)]);

  return ms.map((m) => ({
    row: m,
    id: m.id,
    status: m.status,
    rules: m.rules,
    teamAId: m.teamAId,
    teamBId: m.teamBId,
    playingXi: m.playingXi,
    result: m.result,
    innings: inns
      .filter((i) => i.matchId === m.id)
      .map((i) => ({
        number: i.number,
        battingTeamId: i.battingTeamId,
        bowlingTeamId: i.bowlingTeamId,
        target: i.target,
        oversLimit: i.oversLimit,
        balls: ballsByInnings.get(i.id) ?? [],
      })),
  }));
}

export const LEADERBOARDS: { key: LeaderboardKey; title: string; unit: string }[] = [
  { key: "runs", title: "Most runs", unit: "runs" },
  { key: "highest", title: "Highest score", unit: "runs" },
  { key: "wickets", title: "Most wickets", unit: "wkts" },
  { key: "bestBowling", title: "Best bowling", unit: "figures" },
  { key: "fielding", title: "Best fielder", unit: "dismissals" },
  { key: "sixes", title: "Most sixes", unit: "sixes" },
  { key: "strikeRate", title: "Best strike rate", unit: "SR (min 20 balls)" },
  { key: "economy", title: "Best economy", unit: "RPO (min 2 overs)" },
];

export interface LeaderboardsView {
  boards: { key: LeaderboardKey; title: string; unit: string; entries: LeaderboardEntry[] }[];
  players: Record<string, Pick<PlayerRow, "id" | "name">>;
  playerTeam: Record<string, { name: string; colour: string; icon: string; shortName: string }>;
  stats: PlayerStats[];
  matchCount: number;
}

export async function getLeaderboards(filter: StatsFilter = {}, limit = 5): Promise<LeaderboardsView> {
  const data = await loadMatchData(filter);
  const stats = [...aggregatePlayerStats(data).values()];
  const boards = LEADERBOARDS.map((b) => ({ ...b, entries: leaderboard(stats, b.key, { limit }) }));
  const ids = [...new Set(stats.map((s) => s.playerId))];
  const ps = ids.length ? await db.select({ id: players.id, name: players.name }).from(players).where(inArray(players.id, ids)) : [];
  return {
    boards,
    players: Object.fromEntries(ps.map((p) => [p.id, p])),
    playerTeam: await primaryTeams(ids, data),
    stats,
    matchCount: data.filter((d) => d.status === "completed").length,
  };
}

/** Best team to show next to a player: the team they played for in these matches, else their first squad. */
async function primaryTeams(playerIds: string[], data: MatchData[]) {
  const teamOf = new Map<string, string>();
  for (const m of data) for (const [teamId, xi] of Object.entries(m.playingXi ?? {})) for (const p of xi) teamOf.set(p, teamId);
  const missing = playerIds.filter((p) => !teamOf.has(p));
  if (missing.length) {
    const rows = await db.select().from(teamPlayers).where(inArray(teamPlayers.playerId, missing));
    for (const r of rows) if (!teamOf.has(r.playerId)) teamOf.set(r.playerId, r.teamId);
  }
  const teamIds = [...new Set(teamOf.values())];
  const ts = teamIds.length ? await db.select().from(teams).where(inArray(teams.id, teamIds)) : [];
  const byId = new Map(ts.map((t) => [t.id, t]));
  const out: LeaderboardsView["playerTeam"] = {};
  for (const [p, t] of teamOf) {
    const team = byId.get(t);
    if (team) out[p] = { name: team.name, colour: team.colour, icon: team.icon, shortName: team.shortName };
  }
  return out;
}

export interface PlayerInningsLine {
  matchId: string;
  date: Date | null;
  opponent: string;
  batting?: { runs: number; balls: number; notOut: boolean };
  bowling?: { wickets: number; runs: number; legalBalls: number };
}

export async function getPlayerProfile(playerId: string) {
  const [player] = await db.select().from(players).where(eq(players.id, playerId));
  if (!player) return null;
  const squadRows = await db.select({ teamId: teamPlayers.teamId }).from(teamPlayers).where(eq(teamPlayers.playerId, playerId));
  const myTeams = squadRows.length ? await db.select().from(teams).where(inArray(teams.id, squadRows.map((r) => r.teamId))) : [];

  // Matches the player appeared in.
  const all = await loadMatchData();
  const mine = all.filter(
    (m) =>
      Object.values(m.playingXi ?? {}).some((xi) => xi.includes(playerId)) ||
      m.innings.some((i) => i.balls.some((b) => b.strikerId === playerId || b.nonStrikerId === playerId || b.bowlerId === playerId)),
  );
  const stats = aggregatePlayerStats(mine).get(playerId) ?? null;

  const teamIds = [...new Set(mine.flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean) as string[])];
  const ts = teamIds.length ? await db.select().from(teams).where(inArray(teams.id, teamIds)) : [];
  const teamName = new Map(ts.map((t) => [t.id, t.name]));

  const lines: PlayerInningsLine[] = mine
    .map((m) => {
      const myTeam = Object.entries(m.playingXi ?? {}).find(([, xi]) => xi.includes(playerId))?.[0];
      const opp = myTeam === m.teamAId ? m.teamBId : m.teamAId;
      const line: PlayerInningsLine = { matchId: m.id, date: m.row.startedAt, opponent: (opp && teamName.get(opp)) || "–" };
      for (const inn of m.innings) {
        const s: InningsSummary = deriveInnings(inn.balls, {
          rules: m.rules,
          target: inn.target,
          oversLimit: inn.oversLimit,
          battingXiSize: m.playingXi?.[inn.battingTeamId]?.length,
        });
        const bat = s.batting.find((c) => c.playerId === playerId);
        if (bat) line.batting = { runs: bat.runs, balls: bat.balls, notOut: !bat.out };
        const bowl = s.bowling.find((c) => c.playerId === playerId);
        if (bowl) line.bowling = { wickets: bowl.wickets, runs: bowl.runs, legalBalls: bowl.legalBalls };
      }
      return line;
    })
    .reverse();

  return { player, teams: myTeams, stats, lines };
}

export async function recentCompletedMatchIds(limit = 5): Promise<string[]> {
  const rows = await db
    .select({ id: matches.id })
    .from(matches)
    .where(eq(matches.status, "completed"))
    .orderBy(desc(matches.completedAt))
    .limit(limit);
  return rows.map((r) => r.id);
}
