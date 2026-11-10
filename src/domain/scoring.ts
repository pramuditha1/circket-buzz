import type {
  BallEvent,
  DismissalKind,
  Extras,
  InningsEndReason,
  MatchResult,
  MatchRules,
} from "./types";

/**
 * Scoring engine (event-sourced). Every number on a scorecard is derived from
 * the list of balls; nothing is stored as a running total.
 */

export const BALLS_PER_OVER = 6;

/** Dismissals credited to the bowler. */
export const BOWLER_WICKETS: ReadonlySet<DismissalKind> = new Set([
  "bowled",
  "caught",
  "lbw",
  "stumped",
  "hit-wicket",
]);

/** Dismissals that need a fielder. */
export const NEEDS_FIELDER: ReadonlySet<DismissalKind> = new Set(["caught", "stumped", "run-out"]);

/** Only these can dismiss a batter on a free hit. */
export const FREE_HIT_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
]);

/** Possible off a wide. */
export const WIDE_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "stumped",
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
]);

/** Possible off a no-ball. */
export const NO_BALL_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
]);

export const DISMISSAL_LABELS: Record<DismissalKind, string> = {
  bowled: "Bowled",
  caught: "Caught",
  lbw: "LBW",
  "run-out": "Run out",
  stumped: "Stumped",
  "hit-wicket": "Hit wicket",
  "retired-hurt": "Retired hurt",
  "retired-out": "Retired out",
  obstructing: "Obstructing",
  "timed-out": "Timed out",
};

export function isLegal(b: Pick<BallEvent, "extras">): boolean {
  return b.extras.wides === 0 && b.extras.noBalls === 0;
}

export function ballRuns(b: Pick<BallEvent, "batRuns" | "extras">): number {
  const e = b.extras;
  return b.batRuns + e.wides + e.noBalls + e.byes + e.legByes + e.penalty;
}

/** Runs conceded by the bowler (byes, leg-byes and penalties aren't the bowler's). */
export function bowlerRuns(b: Pick<BallEvent, "batRuns" | "extras">): number {
  return b.batRuns + b.extras.wides + b.extras.noBalls;
}

export function countsAsWicket(kind: DismissalKind | undefined | null): boolean {
  return !!kind && kind !== "retired-hurt";
}

export function oversText(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

/** Short label for a delivery in the "this over" strip: "4", "W", "1wd", "nb4", "2lb". */
export function ballLabel(b: BallEvent): string {
  const e = b.extras;
  let s: string;
  if (e.wides > 0) s = e.wides === 1 ? "wd" : `${e.wides}wd`;
  else if (e.noBalls > 0) s = `nb${b.batRuns + e.byes + e.legByes || ""}`;
  else if (e.byes > 0) s = `${e.byes}b`;
  else if (e.legByes > 0) s = `${e.legByes}lb`;
  else s = String(b.batRuns);
  if (e.penalty > 0) s += `+${e.penalty}p`;
  if (b.wicket && countsAsWicket(b.wicket.kind)) s = s === "0" ? "W" : `${s}W`;
  return s;
}

// ─── Innings derivation ─────────────────────────────────────────────────────

export interface BatterCard {
  playerId: string;
  order: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dots: number;
  out: null | { kind: DismissalKind; bowlerId: string; fielderId: string | null };
  retiredHurt: boolean;
}

export interface BowlerCard {
  playerId: string;
  order: number;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  dots: number;
  wides: number;
  noBalls: number;
  fours: number;
  sixes: number;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  legalBalls: number;
  playerOutId: string;
}

export interface InningsContext {
  rules: MatchRules;
  target?: number | null;
  oversLimit?: number | null;
  /** Number of players in the batting XI (all-out happens one before this). */
  battingXiSize?: number;
}

export interface InningsSummary {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  extras: Extras & { total: number };
  batting: BatterCard[];
  bowling: BowlerCard[];
  fallOfWickets: FallOfWicket[];
  partnership: { runs: number; balls: number };
  /** Balls of the over in progress (empty right after an over ends). */
  thisOver: BallEvent[];
  /** Balls of the previous completed over. */
  lastOver: BallEvent[];
  /** Bowler of the most recently completed over (can't bowl the next one). */
  lastOverBowlerId: string | null;
  maxWickets: number;
  ballsLimit: number;
  isAllOut: boolean;
  isOversDone: boolean;
  isTargetReached: boolean;
  isComplete: boolean;
  completionReason: InningsEndReason | null;
  runRate: number;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  requiredRate: number | null;
  nextBallIsFreeHit: boolean;
}

export function maxWicketsFor(rules: MatchRules, xiSize?: number): number {
  const players = xiSize && xiSize > 0 ? xiSize : rules.playersPerSide;
  return Math.max(1, players - (rules.lastManStands ? 0 : 1));
}

export function deriveInnings(balls: BallEvent[], ctx: InningsContext): InningsSummary {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const batting = new Map<string, BatterCard>();
  const bowling = new Map<string, BowlerCard>();
  const extras: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 };
  const fallOfWickets: FallOfWicket[] = [];
  const overs = new Map<number, { bowlerId: string; runs: number; legal: number; balls: BallEvent[] }>();

  let runs = 0;
  let wickets = 0;
  let legal = 0;
  let pRuns = 0;
  let pBalls = 0;

  const bat = (id: string) => {
    let c = batting.get(id);
    if (!c) {
      c = { playerId: id, order: batting.size + 1, runs: 0, balls: 0, fours: 0, sixes: 0, dots: 0, out: null, retiredHurt: false };
      batting.set(id, c);
    }
    return c;
  };
  const bowl = (id: string) => {
    let c = bowling.get(id);
    if (!c) {
      c = { playerId: id, order: bowling.size + 1, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, dots: 0, wides: 0, noBalls: 0, fours: 0, sixes: 0 };
      bowling.set(id, c);
    }
    return c;
  };

  for (const b of sorted) {
    const legalBall = isLegal(b);
    const overIdx = Math.floor(legal / BALLS_PER_OVER);
    const total = ballRuns(b);
    runs += total;
    pRuns += total;
    extras.wides += b.extras.wides;
    extras.noBalls += b.extras.noBalls;
    extras.byes += b.extras.byes;
    extras.legByes += b.extras.legByes;
    extras.penalty += b.extras.penalty;

    const striker = bat(b.strikerId);
    bat(b.nonStrikerId);
    if (b.extras.wides === 0) {
      striker.balls++;
      pBalls++;
      striker.runs += b.batRuns;
      if (b.batRuns === 4) striker.fours++;
      if (b.batRuns === 6) striker.sixes++;
      if (b.batRuns === 0) striker.dots++;
    }

    const bowler = bowl(b.bowlerId);
    const conceded = bowlerRuns(b);
    bowler.runs += conceded;
    if (legalBall) bowler.legalBalls++;
    if (b.extras.wides > 0) bowler.wides++;
    if (b.extras.noBalls > 0) bowler.noBalls++;
    if (legalBall && conceded === 0) bowler.dots++;
    if (b.batRuns === 4) bowler.fours++;
    if (b.batRuns === 6) bowler.sixes++;

    const over = overs.get(overIdx) ?? { bowlerId: b.bowlerId, runs: 0, legal: 0, balls: [] };
    over.runs += conceded;
    if (legalBall) over.legal++;
    over.balls.push(b);
    overs.set(overIdx, over);

    if (legalBall) legal++;

    if (b.wicket) {
      const outCard = bat(b.wicket.playerOutId);
      if (b.wicket.kind === "retired-hurt") {
        outCard.retiredHurt = true;
      } else {
        wickets++;
        outCard.out = { kind: b.wicket.kind, bowlerId: b.bowlerId, fielderId: b.wicket.fielderId ?? null };
        if (BOWLER_WICKETS.has(b.wicket.kind)) bowler.wickets++;
        fallOfWickets.push({ wicket: wickets, runs, legalBalls: legal, playerOutId: b.wicket.playerOutId });
      }
      pRuns = 0;
      pBalls = 0;
    }
  }

  for (const o of overs.values()) {
    if (o.legal === BALLS_PER_OVER && o.runs === 0) bowl(o.bowlerId).maidens++;
  }

  const currentIdx = Math.floor(legal / BALLS_PER_OVER);
  const thisOver = overs.get(currentIdx)?.balls ?? [];
  const lastOverData = overs.get(currentIdx - 1);
  // The previous over's bowler is blocked only once that over is complete and no ball of the new over is bowled yet
  // (once the new over starts, its own bowler is fixed anyway).
  const lastOverBowlerId = lastOverData && lastOverData.legal === BALLS_PER_OVER ? lastOverData.bowlerId : null;

  const ballsLimit = (ctx.oversLimit ?? ctx.rules.oversPerInnings) * BALLS_PER_OVER;
  const maxWickets = maxWicketsFor(ctx.rules, ctx.battingXiSize);
  const target = ctx.target ?? null;
  const isAllOut = wickets >= maxWickets;
  const isOversDone = legal >= ballsLimit;
  const isTargetReached = target !== null && runs >= target;
  const completionReason: InningsEndReason | null = isTargetReached
    ? "target"
    : isAllOut
      ? "all-out"
      : isOversDone
        ? "overs"
        : null;
  const ballsRemaining = Math.max(0, ballsLimit - legal);
  const runsNeeded = target !== null ? Math.max(0, target - runs) : null;

  const last = sorted[sorted.length - 1];
  const nextBallIsFreeHit =
    !!ctx.rules.freeHit && !!last && (last.extras.noBalls > 0 || (!!last.freeHit && last.extras.wides > 0));

  return {
    runs,
    wickets,
    legalBalls: legal,
    overs: oversText(legal),
    extras: { ...extras, total: extras.wides + extras.noBalls + extras.byes + extras.legByes + extras.penalty },
    batting: [...batting.values()].sort((a, b) => a.order - b.order),
    bowling: [...bowling.values()].sort((a, b) => a.order - b.order),
    fallOfWickets,
    partnership: { runs: pRuns, balls: pBalls },
    thisOver,
    lastOver: lastOverData?.balls ?? [],
    lastOverBowlerId,
    maxWickets,
    ballsLimit,
    isAllOut,
    isOversDone,
    isTargetReached,
    isComplete: completionReason !== null,
    completionReason,
    runRate: legal ? (runs / legal) * BALLS_PER_OVER : 0,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRate: runsNeeded !== null && ballsRemaining > 0 ? (runsNeeded / ballsRemaining) * BALLS_PER_OVER : null,
    nextBallIsFreeHit,
  };
}

// ─── Crease progression ─────────────────────────────────────────────────────

export interface Crease {
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
}

/**
 * Who is where after a ball: odd runs swap ends, a dismissed batter's end is
 * left empty (null → the scorer picks the new batter), and the end of an over
 * swaps ends and clears the bowler (→ pick the next bowler).
 */
export function creaseAfterBall(ball: BallEvent, legalBallsAfter: number, rules: Pick<MatchRules, "wideRuns">): Crease & { overComplete: boolean } {
  let s: string | null = ball.strikerId;
  let ns: string | null = ball.nonStrikerId;
  const e = ball.extras;
  const ranOnWide = e.wides > 0 ? Math.max(0, e.wides - rules.wideRuns) : 0;
  const ran = ball.batRuns + e.byes + e.legByes + ranOnWide;
  if (ran % 2 === 1) [s, ns] = [ns, s];
  if (ball.wicket) {
    const out = ball.wicket.playerOutId;
    if (s === out) s = null;
    else if (ns === out) ns = null;
  }
  const overComplete = isLegal(ball) && legalBallsAfter > 0 && legalBallsAfter % BALLS_PER_OVER === 0;
  if (overComplete) [s, ns] = [ns, s];
  return { strikerId: s, nonStrikerId: ns, bowlerId: overComplete ? null : ball.bowlerId, overComplete };
}

// ─── Ball input & validation ────────────────────────────────────────────────

export interface BallInput {
  batRuns: number;
  extras: Extras;
  wicket?: { kind: DismissalKind; playerOutId: string; fielderId?: string | null } | null;
}

export function validateBall(input: BallInput, crease: Crease, freeHit: boolean): string | null {
  const e = input.extras;
  if (!crease.strikerId || !crease.nonStrikerId) return "Pick both batters first.";
  if (!crease.bowlerId) return "Pick a bowler first.";
  if (crease.strikerId === crease.nonStrikerId) return "Striker and non-striker must be different players.";
  const vals = [input.batRuns, e.wides, e.noBalls, e.byes, e.legByes, e.penalty];
  if (vals.some((v) => !Number.isInteger(v) || v < 0 || v > 10)) return "Invalid run value.";
  if (e.wides > 0 && (e.noBalls > 0 || input.batRuns > 0 || e.byes > 0 || e.legByes > 0))
    return "A wide can't also be a no-ball or have runs off the bat.";
  if (e.byes > 0 && e.legByes > 0) return "Choose byes or leg-byes, not both.";
  if ((e.byes > 0 || e.legByes > 0) && input.batRuns > 0) return "Byes/leg-byes can't have runs off the bat.";
  const w = input.wicket;
  if (w) {
    if (w.playerOutId !== crease.strikerId && w.playerOutId !== crease.nonStrikerId) return "Only a batter at the crease can be out.";
    if (w.playerOutId === crease.nonStrikerId && !["run-out", "obstructing", "retired-hurt", "retired-out", "timed-out"].includes(w.kind))
      return "The non-striker can only be run out, retired or obstructing.";
    if (freeHit && !FREE_HIT_DISMISSALS.has(w.kind)) return "On a free hit the batter can only be run out.";
    if (e.wides > 0 && !WIDE_DISMISSALS.has(w.kind)) return "Off a wide the batter can only be stumped or run out.";
    if (e.noBalls > 0 && !NO_BALL_DISMISSALS.has(w.kind)) return "Off a no-ball the batter can only be run out.";
    if (w.kind === "caught" && !w.fielderId) return "Who took the catch?";
    if (w.kind === "stumped" && !w.fielderId) return "Who was the keeper?";
  }
  return null;
}

// ─── Result ─────────────────────────────────────────────────────────────────

export function deriveResult(
  first: { teamId: string; teamName: string; summary: InningsSummary },
  second: { teamId: string; teamName: string; summary: InningsSummary },
): MatchResult {
  const r1 = first.summary.runs;
  const s2 = second.summary;
  if (s2.runs > r1) {
    const byWickets = s2.maxWickets - s2.wickets;
    return {
      type: "win",
      winnerTeamId: second.teamId,
      byWickets,
      summary: `${second.teamName} won by ${byWickets} wicket${byWickets === 1 ? "" : "s"}`,
    };
  }
  if (s2.runs === r1) return { type: "tie", summary: "Match tied" };
  const byRuns = r1 - s2.runs;
  return {
    type: "win",
    winnerTeamId: first.teamId,
    byRuns,
    summary: `${first.teamName} won by ${byRuns} run${byRuns === 1 ? "" : "s"}`,
  };
}

// ─── Formatting helpers ─────────────────────────────────────────────────────

export function strikeRate(runs: number, balls: number): number | null {
  return balls ? (runs / balls) * 100 : null;
}

export function economy(runs: number, legalBalls: number): number | null {
  return legalBalls ? (runs / legalBalls) * BALLS_PER_OVER : null;
}

export function dismissalText(
  out: BatterCard["out"],
  retiredHurt: boolean,
  name: (id: string | null | undefined) => string,
): string {
  if (!out) return retiredHurt ? "retired hurt" : "not out";
  const b = name(out.bowlerId);
  const f = name(out.fielderId);
  switch (out.kind) {
    case "bowled":
      return `b ${b}`;
    case "lbw":
      return `lbw b ${b}`;
    case "caught":
      return out.fielderId === out.bowlerId ? `c & b ${b}` : `c ${f} b ${b}`;
    case "stumped":
      return `st ${f} b ${b}`;
    case "hit-wicket":
      return `hit wicket b ${b}`;
    case "run-out":
      return out.fielderId ? `run out (${f})` : "run out";
    case "retired-out":
      return "retired out";
    case "obstructing":
      return "obstructing the field";
    case "timed-out":
      return "timed out";
    default:
      return out.kind;
  }
}

/**
 * Bowlers who can't bowl the next over, with the reason: they bowled the
 * previous over, or have reached their over limit.
 */
export function blockedBowlers(summary: InningsSummary, rules: Pick<MatchRules, "maxOversPerBowler">): Map<string, string> {
  const blocked = new Map<string, string>();
  const limit = rules.maxOversPerBowler * BALLS_PER_OVER;
  for (const c of summary.bowling) if (c.legalBalls >= limit) blocked.set(c.playerId, `Bowled their ${rules.maxOversPerBowler} ${rules.maxOversPerBowler === 1 ? "over" : "overs"}`);
  if (summary.legalBalls % BALLS_PER_OVER === 0 && summary.lastOverBowlerId && !blocked.has(summary.lastOverBowlerId))
    blocked.set(summary.lastOverBowlerId, "Bowled the last over");
  return blocked;
}
