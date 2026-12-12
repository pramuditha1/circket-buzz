import type { Filter, Sort } from "mongodb";
import type { FixtureView } from "@/contracts/models";
import { cols } from "@/db/collections";
import type { MatchDoc } from "@/db/types";
import type { MatchData } from "@/domain/stats";
import type { MatchStatus } from "@/domain/types";
import { toFixture } from "./mappers";

export async function getMatch(id: string): Promise<MatchDoc | null> {
  const { matches } = await cols();
  return matches.findOne({ _id: id });
}

export interface MatchListFilter {
  /** A tournament id, or null for friendlies only. */
  tournamentId?: string | null;
  statuses?: MatchStatus[];
  teamId?: string;
  limit?: number;
  /** "fixture" = matchNo/scheduled order; "recent" = last updated first. */
  order?: "recent" | "fixture";
}

export function matchFilter(f: MatchListFilter): Filter<MatchDoc> {
  const q: Filter<MatchDoc> = {};
  if (f.tournamentId !== undefined) q.tournamentId = f.tournamentId;
  if (f.statuses?.length) q.status = { $in: f.statuses };
  if (f.teamId) q.$or = [{ "sideA.teamId": f.teamId }, { "sideB.teamId": f.teamId }];
  return q;
}

export function matchSort(order: MatchListFilter["order"]): Sort {
  return order === "recent" ? { updatedAt: -1 } : { tournamentId: 1, matchNo: 1, scheduledAt: 1, createdAt: 1 };
}

/** Full match docs (server-side). */
export async function listMatches(f: MatchListFilter = {}): Promise<MatchDoc[]> {
  const { matches } = await cols();
  let c = matches.find(matchFilter(f), { projection: { appliedEventIds: 0 } }).sort(matchSort(f.order));
  if (f.limit) c = c.limit(f.limit);
  return c.toArray();
}

/** Lightweight fixture views (no innings) for admin lists. */
export async function listFixtures(f: MatchListFilter = {}): Promise<FixtureView[]> {
  const { matches } = await cols();
  let c = matches.find(matchFilter(f), { projection: { innings: 0, appliedEventIds: 0, playerNames: 0 } }).sort(matchSort(f.order));
  if (f.limit) c = c.limit(f.limit);
  return (await c.toArray()).map((d) => toFixture({ ...d, innings: [], appliedEventIds: [] } as MatchDoc));
}

/** Mapper for the stats/table functions in src/domain/stats.ts. */
export function toMatchData(doc: MatchDoc): MatchData {
  return {
    id: doc._id,
    status: doc.status,
    rules: doc.rules,
    teamAId: doc.sideA.teamId,
    teamBId: doc.sideB.teamId,
    playingXi: doc.playingXi ?? null,
    result: doc.result,
    innings: doc.innings.map((inn) => ({
      number: inn.number,
      battingTeamId: inn.battingTeamId,
      bowlingTeamId: inn.bowlingTeamId,
      target: inn.target,
      oversLimit: inn.oversLimit,
      balls: inn.balls,
      endReason: inn.endReason,
    })),
  };
}
