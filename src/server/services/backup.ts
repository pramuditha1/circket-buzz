import { cols } from "@/db/collections";
import type { MatchDoc, PlayerDoc, TeamDoc, TournamentDoc } from "@/db/types";

export interface BackupFile {
  app: "sr-cricket";
  version: 3;
  exportedAt: string;
  data: { teams: TeamDoc[]; players: PlayerDoc[]; tournaments: TournamentDoc[]; matches: Omit<MatchDoc, "appliedEventIds">[] };
}

/** Export only (no restore). Never includes users, invites or login attempts. */
export async function exportAll(): Promise<BackupFile> {
  const { teams, players, tournaments, matches } = await cols();
  const [t, p, tr, m] = await Promise.all([
    teams.find({}).toArray(),
    players.find({}).toArray(),
    tournaments.find({}).toArray(),
    matches.find({}, { projection: { appliedEventIds: 0 } }).toArray(),
  ]);
  return { app: "sr-cricket", version: 3, exportedAt: new Date().toISOString(), data: { teams: t, players: p, tournaments: tr, matches: m } };
}
