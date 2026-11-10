import type { MatchStage, TeamSlotSource } from "./types";

/**
 * Fixture building blocks for the manual draw (see `draw-canvas.ts`):
 * round robin by the circle method for groups, fixture numbering, and
 * labels for knockout slots that fill in later.
 *
 * Fixtures get real ids up front (via `newId`) so knockout slots can point at
 * the match whose winner fills them.
 */

export interface DrawFixture {
  id: string;
  round: number;
  matchNo: number;
  stage: MatchStage;
  label: string;
  groupName?: string;
  teamAId: string | null;
  teamBId: string | null;
  teamASource?: TeamSlotSource;
  teamBSource?: TeamSlotSource;
}

/** Sort by round, then group, then order, and number 1..n. */
export function numberFixtures(fixtures: DrawFixture[]): DrawFixture[] {
  return fixtures
    .sort((a, b) => a.round - b.round || (a.groupName ?? "").localeCompare(b.groupName ?? "") || a.matchNo - b.matchNo)
    .map((f, i) => ({ ...f, matchNo: i + 1 }));
}

// ─── Round robin ────────────────────────────────────────────────────────────

const BYE = "__bye__";

/** A team sitting out a round. */
export interface ByeSlot {
  round: number;
  teamId: string;
  groupName?: string;
}

export function roundRobin(
  teamIds: string[],
  opts: { double: boolean; stage: MatchStage; groupName?: string; newId: () => string },
): { fixtures: DrawFixture[]; byes: ByeSlot[]; rounds: number } {
  const list = [...teamIds];
  if (list.length % 2 === 1) list.push(BYE);
  const n = list.length;
  const legRounds = n - 1;
  const fixtures: DrawFixture[] = [];
  const byes: ByeSlot[] = [];
  let seq = 0;

  let arr = list;
  const firstLeg: [string, string][][] = [];
  for (let r = 0; r < legRounds; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      let a = arr[i];
      let b = arr[n - 1 - i];
      // Alternate "home" side for the fixed team so nobody is always team A.
      if (i === 0 && r % 2 === 1) [a, b] = [b, a];
      pairs.push([a, b]);
    }
    firstLeg.push(pairs);
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }

  const legs = opts.double ? [firstLeg, firstLeg.map((ps) => ps.map(([a, b]) => [b, a] as [string, string]))] : [firstLeg];
  legs.forEach((leg, legIdx) => {
    leg.forEach((pairs, r) => {
      const round = legIdx * legRounds + r + 1;
      for (const [a, b] of pairs) {
        if (a === BYE || b === BYE) {
          byes.push({ round, teamId: a === BYE ? b : a, groupName: opts.groupName });
          continue;
        }
        seq++;
        fixtures.push({
          id: opts.newId(),
          round,
          matchNo: seq,
          stage: opts.stage,
          label: opts.groupName ? `Group ${opts.groupName} · Round ${round}` : `Round ${round}`,
          groupName: opts.groupName,
          teamAId: a,
          teamBId: b,
        });
      }
    });
  });
  return { fixtures, byes, rounds: legs.length * legRounds };
}

// ─── Labels ─────────────────────────────────────────────────────────────────

export const GROUP_NAMES = "ABCDEFGHIJKLMNOP".split("");

export function describeSource(src: TeamSlotSource | null | undefined, matchLabel: (id: string) => string | undefined): string {
  if (!src) return "TBD";
  if (src.kind === "group") return `${ordinal(src.position)} in Group ${src.group}`;
  const label = matchLabel(src.matchId) ?? "match";
  return `${src.outcome === "winner" ? "Winner" : "Loser"} of ${label}`;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
