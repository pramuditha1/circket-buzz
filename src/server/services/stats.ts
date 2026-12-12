/** Stats over many matches (through the version-probe cache, so polling stays cheap). */
import type { Filter } from "mongodb";
import type { MatchDoc } from "@/db/types";
import {
  aggregatePlayerStats,
  leaderboard,
  type LeaderboardEntry,
  type LeaderboardKey,
  type MatchData,
  type PlayerStats,
} from "@/domain/stats";
import { getMatchDocs } from "@/server/public/cache";
import { toMatchData } from "./matches";

export const LEADERBOARDS: { key: LeaderboardKey; title: string; unit: string }[] = [
  { key: "runs", title: "Most runs", unit: "runs" },
  { key: "wickets", title: "Most wickets", unit: "wkts" },
  { key: "highest", title: "Highest score", unit: "runs" },
  { key: "bestBowling", title: "Best bowling", unit: "" },
  { key: "sixes", title: "Most sixes", unit: "6s" },
  { key: "fours", title: "Most fours", unit: "4s" },
  { key: "strikeRate", title: "Best strike rate", unit: "SR" },
  { key: "economy", title: "Best economy", unit: "econ" },
  { key: "fielding", title: "Most catches and run outs", unit: "" },
];

export interface StatsFilter {
  tournamentId?: string;
  teamId?: string;
  playerId?: string;
}

export async function loadMatchDocsForStats(f: StatsFilter = {}): Promise<MatchDoc[]> {
  const q: Filter<MatchDoc> = { status: { $ne: "scheduled" } };
  if (f.tournamentId) q.tournamentId = f.tournamentId;
  if (f.teamId) q.$or = [{ "sideA.teamId": f.teamId }, { "sideB.teamId": f.teamId }];
  if (f.playerId) q[`playerNames.${f.playerId}`] = { $exists: true };
  return getMatchDocs(q);
}

export async function loadMatchData(f: StatsFilter = {}): Promise<MatchData[]> {
  return (await loadMatchDocsForStats(f)).map(toMatchData);
}

export async function getLeaderboards(
  f: StatsFilter = {},
  limit = 10,
): Promise<{ docs: MatchDoc[]; boards: { key: LeaderboardKey; title: string; unit: string; entries: LeaderboardEntry[] }[] }> {
  const docs = await loadMatchDocsForStats(f);
  const stats = [...aggregatePlayerStats(docs.map(toMatchData)).values()];
  const names: Record<string, string> = {};
  for (const d of docs) Object.assign(names, d.playerNames ?? {});
  return {
    docs,
    boards: LEADERBOARDS.map((b) => ({ ...b, entries: leaderboard(stats, b.key, { limit, names }) })),
  };
}

export function emptyPlayerStats(playerId: string): PlayerStats {
  return {
    playerId,
    matches: 0,
    batting: { innings: 0, notOuts: 0, runs: 0, balls: 0, highest: 0, highestNotOut: false, fours: 0, sixes: 0, fifties: 0, hundreds: 0, ducks: 0 },
    bowling: { innings: 0, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, best: null, threeWickets: 0, fiveWickets: 0 },
    fielding: { catches: 0, runOuts: 0, stumpings: 0 },
  };
}

/** Career stats of one player and the matches they played. */
export async function getPlayerProfile(playerId: string): Promise<{ stats: PlayerStats; docs: MatchDoc[] }> {
  const docs = await loadMatchDocsForStats({ playerId });
  const stats = aggregatePlayerStats(docs.map(toMatchData)).get(playerId) ?? emptyPlayerStats(playerId);
  return { stats, docs };
}
