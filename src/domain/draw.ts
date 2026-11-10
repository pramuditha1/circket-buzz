import type { MatchStage, TeamSlotSource, TournamentFormat } from "./types";

/**
 * Draw engine: turns a list of teams into fixtures.
 *
 * - League: round robin via the circle method (balanced rounds, byes for odd counts).
 * - Knockout: bracket padded to a power of two; byes go to the top seeds.
 * - Groups: snake-seeded groups play round robin, then the qualifiers play a knockout.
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

export interface DrawResult {
  fixtures: DrawFixture[];
  groups: { name: string; teamIds: string[] }[];
  /** Teams sitting out a league/group round. */
  byes: { round: number; teamId: string; groupName?: string }[];
}

export interface DrawOptions {
  format: TournamentFormat;
  doubleRoundRobin?: boolean;
  groupCount?: number;
  qualifiersPerGroup?: number;
  newId: () => string;
}

type Rng = () => number;

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Deterministic RNG for tests and reproducible draws. */
export function seededRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function validateDraw(teamCount: number, opts: Omit<DrawOptions, "newId">): string | null {
  if (teamCount < 2) return "A draw needs at least 2 teams.";
  if (opts.format === "groups") {
    const g = opts.groupCount ?? 2;
    const q = opts.qualifiersPerGroup ?? 2;
    if (g < 1) return "Choose at least 1 group.";
    if (teamCount < g * 2) return `${g} groups need at least ${g * 2} teams.`;
    if (q < 1) return "At least 1 team must qualify from each group.";
    if (q > Math.floor(teamCount / g)) return `Groups are too small for ${q} qualifiers each.`;
    if (g * q < 2) return "At least 2 teams must reach the knockouts.";
  }
  return null;
}

export function makeDraw(teamIds: string[], opts: DrawOptions): DrawResult {
  const err = validateDraw(teamIds.length, opts);
  if (err) throw new Error(err);
  if (opts.format === "league") {
    const rr = roundRobin(teamIds, { double: !!opts.doubleRoundRobin, stage: "league", newId: opts.newId });
    return { fixtures: number(rr.fixtures), groups: [], byes: rr.byes };
  }
  if (opts.format === "knockout") {
    const ko = knockout(
      teamIds.map((id) => ({ teamId: id })),
      { startRound: 1, newId: opts.newId },
    );
    return { fixtures: number(ko), groups: [], byes: [] };
  }
  return groupsThenKnockout(teamIds, opts);
}

function number(fixtures: DrawFixture[]): DrawFixture[] {
  return fixtures
    .sort((a, b) => a.round - b.round || (a.groupName ?? "").localeCompare(b.groupName ?? "") || a.matchNo - b.matchNo)
    .map((f, i) => ({ ...f, matchNo: i + 1 }));
}

// ─── Round robin ────────────────────────────────────────────────────────────

const BYE = "__bye__";

export function roundRobin(
  teamIds: string[],
  opts: { double: boolean; stage: MatchStage; groupName?: string; newId: () => string },
): { fixtures: DrawFixture[]; byes: DrawResult["byes"]; rounds: number } {
  const list = [...teamIds];
  if (list.length % 2 === 1) list.push(BYE);
  const n = list.length;
  const legRounds = n - 1;
  const fixtures: DrawFixture[] = [];
  const byes: DrawResult["byes"] = [];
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

// ─── Knockout ───────────────────────────────────────────────────────────────

export interface KnockoutEntry {
  teamId?: string;
  source?: TeamSlotSource;
}

/** Standard bracket order so seed 1 and 2 can only meet in the final: 4 → [1,4,2,3]. */
export function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const sum = order.length * 2 + 1;
    order = order.flatMap((s) => [s, sum - s]);
  }
  return order;
}

export function nextPowerOfTwo(n: number): number {
  let p = 2;
  while (p < n) p *= 2;
  return p;
}

function stageFor(teamsInRound: number): MatchStage {
  if (teamsInRound === 2) return "final";
  if (teamsInRound === 4) return "semifinal";
  if (teamsInRound === 8) return "quarterfinal";
  return "round";
}

const STAGE_TITLES: Partial<Record<MatchStage, string>> = {
  final: "Final",
  semifinal: "Semi-final",
  quarterfinal: "Quarter-final",
};

export function knockout(entries: KnockoutEntry[], opts: { startRound: number; newId: () => string }): DrawFixture[] {
  const size = nextPowerOfTwo(entries.length);
  let current: (KnockoutEntry | null)[] = seedOrder(size).map((seed) => entries[seed - 1] ?? null);
  const fixtures: DrawFixture[] = [];
  let round = opts.startRound;
  let teamsInRound = size;

  while (current.length > 1) {
    const next: (KnockoutEntry | null)[] = [];
    const stage = stageFor(teamsInRound);
    const realMatches = [];
    for (let i = 0; i < current.length; i += 2) {
      const a = current[i];
      const b = current[i + 1];
      if (a && b) realMatches.push([a, b] as const);
      else realMatches.push(null);
    }
    const count = realMatches.filter(Boolean).length;
    let k = 0;
    for (const pair of realMatches) {
      if (!pair) {
        // Bye: the lone entry goes straight through.
        const idx = next.length * 2;
        next.push(current[idx] ?? current[idx + 1]);
        continue;
      }
      k++;
      const [a, b] = pair;
      const id = opts.newId();
      const title = STAGE_TITLES[stage];
      fixtures.push({
        id,
        round,
        matchNo: 0,
        stage,
        label: title ? (count > 1 ? `${title} ${k}` : title) : `Round ${round} · Match ${k}`,
        teamAId: a.teamId ?? null,
        teamBId: b.teamId ?? null,
        teamASource: a.source,
        teamBSource: b.source,
      });
      next.push({ source: { kind: "match", matchId: id, outcome: "winner" } });
    }
    current = next;
    round++;
    teamsInRound /= 2;
  }
  return fixtures;
}

// ─── Groups → knockout ──────────────────────────────────────────────────────

export const GROUP_NAMES = "ABCDEFGHIJKLMNOP".split("");

/** Snake seeding: A B C C B A A B C … keeps strong teams apart. */
export function splitIntoGroups(teamIds: string[], groupCount: number): { name: string; teamIds: string[] }[] {
  const groups = Array.from({ length: groupCount }, (_, i) => ({ name: GROUP_NAMES[i], teamIds: [] as string[] }));
  teamIds.forEach((id, i) => {
    const row = Math.floor(i / groupCount);
    const col = i % groupCount;
    groups[row % 2 === 0 ? col : groupCount - 1 - col].teamIds.push(id);
  });
  return groups;
}

function groupsThenKnockout(teamIds: string[], opts: DrawOptions): DrawResult {
  const g = opts.groupCount ?? 2;
  const q = opts.qualifiersPerGroup ?? 2;
  const groups = splitIntoGroups(teamIds, g);
  const fixtures: DrawFixture[] = [];
  const byes: DrawResult["byes"] = [];
  let maxRound = 0;
  for (const grp of groups) {
    const rr = roundRobin(grp.teamIds, { double: !!opts.doubleRoundRobin, stage: "group", groupName: grp.name, newId: opts.newId });
    fixtures.push(...rr.fixtures);
    byes.push(...rr.byes);
    maxRound = Math.max(maxRound, rr.rounds);
  }
  // Qualifier order A1 B1 C1 … A2 B2 … pairs group winners with runners-up from other groups.
  const entries: KnockoutEntry[] = [];
  for (let pos = 1; pos <= q; pos++) {
    for (const grp of groups) entries.push({ source: { kind: "group", group: grp.name, position: pos } });
  }
  if (entries.length >= 2) fixtures.push(...knockout(entries, { startRound: maxRound + 1, newId: opts.newId }));
  return { fixtures: number(fixtures), groups, byes };
}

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
