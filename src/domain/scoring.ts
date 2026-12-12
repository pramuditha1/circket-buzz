import { bowlerOverLimit, lastBatterCanBat } from "./defaults";
import type {
  BallEvent,
  DismissalKind,
  Extras,
  InningsEndReason,
  MatchResult,
  MatchRules,
  RetirementEntry,
} from "./types";

/**
 * Scoring engine (event-sourced). Every number on a scorecard is derived from
 * the list of balls; nothing is stored as a running total. Rule ids (R-…) and
 * gap ids (G-…) refer to docs/v2/02-BUSINESS-RULES.md.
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

/** R-SCO-25: no runs on these (only completed runs on a run out). */
export const NO_RUNS_DISMISSALS: ReadonlySet<DismissalKind> = new Set(["bowled", "caught", "lbw", "stumped", "hit-wicket"]);

/** Retirements: crease events (the innings' `retirements` list), never deliveries (R-SCO-30). */
export const RETIREMENTS: ReadonlySet<DismissalKind> = new Set<DismissalKind>(["retired-hurt", "retired-out", "retired-not-out"]);

/** Only these can dismiss a batter on a free hit (R-SCO-27). */
export const FREE_HIT_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
  "retired-not-out",
]);

/** Possible off a wide (R-SCO-20/21/22). */
export const WIDE_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "stumped",
  "hit-wicket",
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
  "retired-not-out",
]);

/** Possible off a no-ball. */
export const NO_BALL_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
  "retired-not-out",
]);

/** What the non-striker can be out to (R-SCO-26). */
export const NON_STRIKER_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "run-out",
  "obstructing",
  "retired-hurt",
  "retired-out",
  "retired-not-out",
  "timed-out",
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
  "retired-not-out": "Retired not out",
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

/** Team wicket? Retired hurt and retired not out are not (R-SCO-24). */
export function countsAsWicket(kind: DismissalKind | undefined | null): boolean {
  return !!kind && kind !== "retired-hurt" && kind !== "retired-not-out";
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
  out: null | { kind: DismissalKind; bowlerId: string | null; fielderId: string | null };
  /** Currently retired hurt (cleared when the batter returns, G-09). */
  retiredHurt: boolean;
  /** Currently retired (hurt / not out) and not yet back at the crease. */
  retired: "retired-hurt" | "retired-not-out" | null;
  /** Retired at least once this innings (retire-at-N happens at most once, R-SCO-28). */
  hasRetired: boolean;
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
  /** Distinct overs this bowler bowled in (a part over counts, R-SCO-15). */
  overCount: number;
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
  /** Override of the wickets that end the innings (super over: 2). */
  maxWickets?: number | null;
  /** Players at the crease now: a retired batter listed here has returned (G-09). */
  atCrease?: (string | null | undefined)[];
  /** Retirements (crease events, R-SCO-30): no ball, no ball faced, no bowler figures. */
  retirements?: readonly RetirementEntry[];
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
  /** Deliveries of the over in progress (empty right after an over ends). */
  thisOver: BallEvent[];
  /** Deliveries of the previous completed over. */
  lastOver: BallEvent[];
  /** Bowler who **finished** the previous over: can't bowl the next one (R-SCO-12/13). */
  lastOverBowlerId: string | null;
  /** Bowlers who have bowled in the over in progress. */
  currentOverBowlerIds: string[];
  /** Batters currently retired (hurt / not out), in the order they retired (R-SCO-14). */
  retiredBatterIds: string[];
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
  return Math.max(1, players - (lastBatterCanBat(rules) ? 0 : 1));
}

interface OverAcc {
  bowlerIds: string[];
  lastBowlerId: string;
  runs: number;
  legal: number;
  balls: BallEvent[];
}

export function deriveInnings(balls: BallEvent[], ctx: InningsContext): InningsSummary {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const batting = new Map<string, BatterCard>();
  const bowling = new Map<string, BowlerCard>();
  const bowlerOvers = new Map<string, Set<number>>();
  const extras: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 };
  const fallOfWickets: FallOfWicket[] = [];
  const overs = new Map<number, OverAcc>();
  let retiredOrder: string[] = [];

  let runs = 0;
  let wickets = 0;
  let legal = 0;
  let pRuns = 0;
  let pBalls = 0;
  let lastDelivery: BallEvent | null = null;

  const bat = (id: string) => {
    let c = batting.get(id);
    if (!c) {
      c = { playerId: id, order: batting.size + 1, runs: 0, balls: 0, fours: 0, sixes: 0, dots: 0, out: null, retiredHurt: false, retired: null, hasRetired: false };
      batting.set(id, c);
    }
    return c;
  };
  // At the crease → no longer retired (G-09: a returning batter resumes their own score).
  const present = (id: string | null | undefined) => {
    if (!id) return;
    const c = bat(id);
    if (c.retired) {
      c.retired = null;
      c.retiredHurt = false;
      retiredOrder = retiredOrder.filter((r) => r !== id);
    }
  };
  const bowl = (id: string) => {
    let c = bowling.get(id);
    if (!c) {
      c = { playerId: id, order: bowling.size + 1, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, dots: 0, wides: 0, noBalls: 0, fours: 0, sixes: 0, overCount: 0 };
      bowling.set(id, c);
    }
    return c;
  };

  const retire = (r: RetirementEntry) => {
    const card = bat(r.playerId);
    card.hasRetired = true;
    if (r.kind === "retired-out") {
      wickets++;
      card.out = { kind: "retired-out", bowlerId: null, fielderId: null };
      fallOfWickets.push({ wicket: wickets, runs, legalBalls: legal, playerOutId: r.playerId });
    } else {
      card.retired = r.kind === "retired-hurt" ? "retired-hurt" : "retired-not-out";
      card.retiredHurt = r.kind === "retired-hurt";
      retiredOrder = [...retiredOrder.filter((id) => id !== r.playerId), r.playerId];
    }
    pRuns = 0;
    pBalls = 0;
  };
  const pending = [...(ctx.retirements ?? [])].sort((a, b) => a.afterSeq - b.afterSeq);
  let ri = 0;

  for (const b of sorted) {
    while (ri < pending.length && pending[ri].afterSeq < b.seq) retire(pending[ri++]);
    present(b.strikerId);
    present(b.nonStrikerId);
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

    if (b.extras.wides === 0) {
      const striker = bat(b.strikerId);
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

    const over = overs.get(overIdx) ?? { bowlerIds: [], lastBowlerId: b.bowlerId, runs: 0, legal: 0, balls: [] };
    over.runs += conceded;
    if (legalBall) over.legal++;
    over.balls.push(b);
    if (!over.bowlerIds.includes(b.bowlerId)) over.bowlerIds.push(b.bowlerId);
    over.lastBowlerId = b.bowlerId;
    overs.set(overIdx, over);
    const set = bowlerOvers.get(b.bowlerId) ?? new Set<number>();
    set.add(overIdx);
    bowlerOvers.set(b.bowlerId, set);

    if (legalBall) legal++;
    lastDelivery = b;

    if (b.wicket) {
      const kind = b.wicket.kind;
      const outCard = bat(b.wicket.playerOutId);
      if (kind === "retired-hurt" || kind === "retired-not-out") {
        // v1 data recorded retirements as balls; still read them (not a wicket).
        outCard.retired = kind;
        outCard.retiredHurt = kind === "retired-hurt";
        outCard.hasRetired = true;
        retiredOrder = [...retiredOrder.filter((r) => r !== outCard.playerId), outCard.playerId];
      } else {
        wickets++;
        outCard.out = { kind, bowlerId: b.bowlerId, fielderId: b.wicket.fielderId ?? null };
        if (BOWLER_WICKETS.has(kind)) bowler.wickets++;
        fallOfWickets.push({ wicket: wickets, runs, legalBalls: legal, playerOutId: b.wicket.playerOutId });
      }
      pRuns = 0;
      pBalls = 0;
    }
  }
  while (ri < pending.length) retire(pending[ri++]);
  for (const id of ctx.atCrease ?? []) if (id && batting.has(id)) present(id);

  // A maiden needs one bowler for the whole over (no maiden for a split over, R-SCO-12).
  for (const o of overs.values()) {
    if (o.legal === BALLS_PER_OVER && o.runs === 0 && o.bowlerIds.length === 1) bowl(o.bowlerIds[0]).maidens++;
  }
  for (const [id, set] of bowlerOvers) bowl(id).overCount = set.size;

  const currentIdx = Math.floor(legal / BALLS_PER_OVER);
  const current = overs.get(currentIdx);
  const lastOverData = overs.get(currentIdx - 1);
  const lastOverBowlerId = lastOverData && lastOverData.legal >= BALLS_PER_OVER ? lastOverData.lastBowlerId : null;

  const ballsLimit = (ctx.oversLimit ?? ctx.rules.oversPerInnings) * BALLS_PER_OVER;
  const maxWickets = ctx.maxWickets && ctx.maxWickets > 0 ? ctx.maxWickets : maxWicketsFor(ctx.rules, ctx.battingXiSize);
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

  const last = lastDelivery as BallEvent | null;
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
    thisOver: current?.balls ?? [],
    lastOver: lastOverData?.balls ?? [],
    lastOverBowlerId,
    currentOverBowlerIds: current?.bowlerIds ?? [],
    retiredBatterIds: retiredOrder,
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

/** "Need 12 off 9 balls" (chase in progress), or null when there's no target. */
export function chaseText(s: Pick<InningsSummary, "target" | "runsNeeded" | "ballsRemaining">): string | null {
  if (s.target === null || s.runsNeeded === null) return null;
  if (s.runsNeeded <= 0) return "Target reached";
  return `Need ${s.runsNeeded} run${s.runsNeeded === 1 ? "" : "s"} off ${s.ballsRemaining} ball${s.ballsRemaining === 1 ? "" : "s"}`;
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
 * swaps ends and clears the bowler (→ pick the next bowler). A batter batting
 * alone (no non-striker, R-SCO-16) never changes ends.
 */
export function creaseAfterBall(
  ball: BallEvent,
  legalBallsAfter: number,
  rules: Pick<MatchRules, "wideRuns">,
): Crease & { overComplete: boolean } {
  let s: string | null = ball.strikerId;
  let ns: string | null = ball.nonStrikerId;
  const alone = !ball.nonStrikerId;
  const e = ball.extras;
  const overComplete = isLegal(ball) && legalBallsAfter > 0 && legalBallsAfter % BALLS_PER_OVER === 0;
  const ranOnWide = e.wides > 0 ? Math.max(0, e.wides - rules.wideRuns) : 0;
  const ran = ball.batRuns + e.byes + e.legByes + ranOnWide;
  if (!alone && ran % 2 === 1) [s, ns] = [ns, s];
  if (ball.wicket) {
    const out = ball.wicket.playerOutId;
    if (s === out) s = null;
    else if (ns === out) ns = null;
  }
  if (overComplete && !alone) [s, ns] = [ns, s];
  return { strikerId: s, nonStrikerId: ns, bowlerId: overComplete ? null : ball.bowlerId, overComplete };
}

// ─── Ball input & validation ────────────────────────────────────────────────

export interface BallInput {
  batRuns: number;
  extras: Extras;
  wicket?: { kind: DismissalKind; playerOutId: string; fielderId?: string | null } | null;
}

export interface ValidateOptions {
  /** The striker may bat alone (last batter, R-SCO-16): no non-striker needed. */
  allowAlone?: boolean;
}

export function validateBall(input: BallInput, crease: Crease, freeHit: boolean, opts: ValidateOptions = {}): string | null {
  const e = input.extras;
  if (!crease.strikerId || (!crease.nonStrikerId && !opts.allowAlone)) return "Pick both batters first.";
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
    if (RETIREMENTS.has(w.kind)) return "A retirement isn't a delivery: use Retire.";
    if (w.playerOutId !== crease.strikerId && w.playerOutId !== crease.nonStrikerId) return "Only a batter at the crease can be out.";
    if (w.playerOutId === crease.nonStrikerId && !NON_STRIKER_DISMISSALS.has(w.kind))
      return "The non-striker can only be run out, retired or obstructing.";
    if (freeHit && !FREE_HIT_DISMISSALS.has(w.kind)) return "On a free hit the batter can only be run out.";
    if (e.wides > 0 && !WIDE_DISMISSALS.has(w.kind)) return "Off a wide the batter can only be stumped, hit wicket or run out.";
    if (e.noBalls > 0 && !NO_BALL_DISMISSALS.has(w.kind)) return "Off a no-ball the batter can only be run out.";
    if (NO_RUNS_DISMISSALS.has(w.kind) && (input.batRuns > 0 || e.byes > 0 || e.legByes > 0))
      return `No runs can be scored when the batter is ${DISMISSAL_LABELS[w.kind].toLowerCase()}.`;
    if (w.kind === "caught" && !w.fielderId) return "Who took the catch?";
    if (w.kind === "stumped" && !w.fielderId) return "Who was the keeper?";
  }
  return null;
}

// ─── Result ─────────────────────────────────────────────────────────────────

export interface ResultSide {
  teamId: string;
  teamName: string;
  summary: InningsSummary;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Result from the two innings (R-RES-01/02/03/07, G-04). The chase target is
 * innings 2's target (revised or not), defaulting to innings-1 runs + 1:
 * chasing side wins on runs ≥ target, tie on target − 1, else the side batting
 * first wins by (target − 1 − runs).
 */
export function deriveResult(first: ResultSide, second: ResultSide): MatchResult {
  const s2 = second.summary;
  const target = s2.target ?? first.summary.runs + 1;
  const revisedTarget = s2.target !== null && s2.target !== first.summary.runs + 1;
  const extra = revisedTarget ? { revisedTarget: true } : {};
  if (s2.runs >= target) {
    const byWickets = Math.max(0, s2.maxWickets - s2.wickets);
    const ballsLeft = s2.ballsRemaining;
    return {
      type: "win",
      winnerTeamId: second.teamId,
      byWickets,
      ballsLeft,
      method: "normal",
      ...extra,
      summary: `${second.teamName} won by ${plural(byWickets, "wicket")}${ballsLeft > 0 ? ` (${plural(ballsLeft, "ball")} left)` : ""}`,
    };
  }
  if (s2.runs === target - 1) return { type: "tie", method: "normal", ...extra, summary: "Match tied" };
  const byRuns = target - 1 - s2.runs;
  return {
    type: "win",
    winnerTeamId: first.teamId,
    byRuns,
    method: "normal",
    ...extra,
    summary: `${first.teamName} won by ${plural(byRuns, "run")}${revisedTarget ? " (revised target)" : ""}`,
  };
}

/**
 * A tie settled by a super over or an admin decision (R-RES-03/04/05): the type stays "tie",
 * with the tie-break winner and method. "Match tied · Stars won the super over".
 */
export function decidedTieResult(
  tie: MatchResult,
  winner: { teamId: string; teamName: string },
  method: "super-over" | "decision",
  reason?: string | null,
): MatchResult {
  const how = method === "super-over" ? "won the super over" : reason ? `won (${reason})` : "won the tie-break";
  return { ...tie, type: "tie", winnerTeamId: winner.teamId, method, ...(reason ? { reason } : {}), summary: `Match tied · ${winner.teamName} ${how}` };
}

/** R-RES-08 walkover ("Kings won (walkover)"), or R-RES-06 an awarded match when `reason` is given. */
export function walkoverResult(winner: { teamId: string; teamName: string }, reason?: string | null): MatchResult {
  return reason
    ? { type: "win", method: "walkover", winnerTeamId: winner.teamId, reason, summary: `${winner.teamName} awarded the match (${reason})` }
    : { type: "win", method: "walkover", winnerTeamId: winner.teamId, summary: `${winner.teamName} won (walkover)` };
}

/** R-RES-06: abandoned, no result. */
export function abandonedResult(reason?: string | null): MatchResult {
  return { type: "no-result", method: "abandoned", ...(reason ? { reason } : {}), summary: reason ? `No result (${reason})` : "No result (abandoned)" };
}

/** R-RES-07: suggested revised target = floor(R1 × O2 ÷ O1) + 1. */
export function suggestRevisedTarget(firstRuns: number, firstOvers: number, secondOvers: number): number {
  return Math.floor((firstRuns * secondOvers) / Math.max(1, firstOvers)) + 1;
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
  retired: boolean | BatterCard["retired"],
  name: (id: string | null | undefined) => string,
): string {
  if (!out) {
    if (retired === "retired-not-out") return "retired not out";
    return retired ? "retired hurt" : "not out";
  }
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

export interface BlockedBowlerOptions {
  /** "Allow extra over?" confirmed, or a super over: the per-bowler limit doesn't apply. */
  ignoreQuota?: boolean;
  /** Innings overs limit (for the auto per-bowler limit). Defaults to the summary's balls limit. */
  oversLimit?: number | null;
}

/**
 * Bowlers who can't bowl now, with the reason (R-SCO-12/13/15, G-05):
 * - the bowler who **finished** the previous over (also for a mid-over replacement);
 * - bowlers who already bowled in `limit` different overs (a part over counts).
 * Works at an over break and mid-over (injury replacement).
 */
export function blockedBowlers(
  summary: InningsSummary,
  rules: Pick<MatchRules, "maxOversPerBowler"> & Partial<Pick<MatchRules, "oversPerInnings">>,
  opts: BlockedBowlerOptions = {},
): Map<string, string> {
  const blocked = new Map<string, string>();
  if (!opts.ignoreQuota) {
    const limit = bowlerOverLimit(
      { maxOversPerBowler: rules.maxOversPerBowler, oversPerInnings: rules.oversPerInnings ?? summary.ballsLimit / BALLS_PER_OVER },
      opts.oversLimit ?? summary.ballsLimit / BALLS_PER_OVER,
    );
    for (const c of summary.bowling) {
      // Mid-over, a bowler who already bowled in this over isn't starting a new one.
      const used = c.overCount - (summary.currentOverBowlerIds.includes(c.playerId) ? 1 : 0);
      if (used >= limit) blocked.set(c.playerId, `Bowled their ${plural(limit, "over")}`);
    }
  }
  if (summary.lastOverBowlerId) blocked.set(summary.lastOverBowlerId, "Bowled the last over");
  return blocked;
}
