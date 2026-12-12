/**
 * Which matches count for a points table (R-TBL-02, AC-41), and the fixture list order.
 * One rule for every table (public tournament page, admin preview, anything else):
 * - a match with a `groupName` counts for that group's table;
 * - a tournament WITH groups: nothing else counts;
 * - a tournament WITHOUT groups: one table over the league matches = matches that are not
 *   knockouts (no "Winner/Loser of" side, no knockout stage label) AND are in the first round.
 * Status (completed / abandoned / walkover-as-completed) is filtered by `pointsTable` itself.
 */
import type { MatchDoc, TournamentDoc } from "@/db/types";

const KNOCKOUT_STAGE = /\b(final|semi|quarter|knock-?out|eliminator|play-?off|qualifier|third place|3rd place)\b/i;

export function isKnockoutStage(stage: string): boolean {
  return KNOCKOUT_STAGE.test(stage);
}

type TableMatch = Pick<MatchDoc, "groupName" | "round" | "stage" | "sideA" | "sideB">;

function isKnockout(m: TableMatch): boolean {
  return m.sideA.source.kind === "from" || m.sideB.source.kind === "from" || isKnockoutStage(m.stage);
}

/** Returns a predicate for the tournament's single (no groups) table, or a group's table. */
export function tableFilter<M extends TableMatch>(
  t: Pick<TournamentDoc, "groups">,
  all: M[],
): { group: (groupName: string) => (m: M) => boolean; league: (m: M) => boolean } {
  const leagueCandidates = all.filter((m) => !isKnockout(m));
  const minRound = leagueCandidates.length ? Math.min(...leagueCandidates.map((m) => m.round ?? 1)) : 1;
  const hasGroups = (t.groups ?? []).length > 0;
  return {
    group: (groupName) => (m) => !!m.groupName && m.groupName === groupName,
    league: (m) => {
      if (m.groupName) return !hasGroups; // a group label without tournament groups: still a league match
      if (hasGroups) return false;
      return !isKnockout(m) && (m.round ?? 1) === minRound;
    },
  };
}

/** Does this match count for any table of its tournament? */
export function countsForTables<M extends TableMatch>(t: Pick<TournamentDoc, "groups">, all: M[], m: M): boolean {
  const f = tableFilter(t, all);
  return m.groupName && (t.groups ?? []).length ? f.group(m.groupName)(m) : f.league(m);
}

const LIVE = new Set(["live", "innings-break"]);
type Ordered = Pick<MatchDoc, "status" | "scheduledAt" | "round" | "matchNo" | "createdAt">;

/**
 * Fixture order: live first; then by scheduled time ascending with no-time LAST; then round,
 * then match number, then creation time.
 */
export function fixtureOrder(a: Ordered, b: Ordered): number {
  const live = Number(LIVE.has(b.status)) - Number(LIVE.has(a.status));
  if (live) return live;
  const ta = a.scheduledAt ? a.scheduledAt.getTime() : Number.POSITIVE_INFINITY;
  const tb = b.scheduledAt ? b.scheduledAt.getTime() : Number.POSITIVE_INFINITY;
  if (ta !== tb) return ta < tb ? -1 : 1;
  const r = (a.round ?? 1) - (b.round ?? 1);
  if (r) return r;
  const n = (a.matchNo ?? Number.MAX_SAFE_INTEGER) - (b.matchNo ?? Number.MAX_SAFE_INTEGER);
  if (n) return n;
  return (a.createdAt?.getTime?.() ?? 0) - (b.createdAt?.getTime?.() ?? 0);
}
