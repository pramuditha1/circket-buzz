import { defaultMaxOversPerBowler, lastBatterCanBat, retireAtRuns } from "./defaults";
import {
  abandonedResult,
  blockedBowlers,
  chaseText,
  creaseAfterBall,
  decidedTieResult,
  deriveInnings,
  deriveResult,
  isLegal,
  validateBall,
  walkoverResult,
  BALLS_PER_OVER,
  type Crease,
  type InningsSummary,
} from "./scoring";
import {
  NO_EXTRAS,
  RETIREMENT_KINDS,
  type BallEvent,
  type Extras,
  type InningsEndReason,
  type MatchResult,
  type MatchRules,
  type MatchStatus,
  type RetirementKind,
  type TossDecision,
  type Wicket,
} from "./types";

/**
 * The match engine: one pure, deterministic reducer used by the scorer's phone
 * (optimistic UI) and by the server (validation), docs/v2/03-ARCHITECTURE.md
 * §6.3. Cricket rules follow docs/v2/02-BUSINESS-RULES.md (R-… ids).
 *
 * `applyEvent(state, ev)` never mutates `state`; it returns a new state with
 * `version + 1`, or throws `ScoringError` with a message for the scorer.
 */

export type { Extras, Wicket };

// ─── State ──────────────────────────────────────────────────────────────────

export type SideSource =
  | { kind: "team"; teamId: string }
  | { kind: "from"; fromMatchNo: number; take: "winner" | "loser" }
  | { kind: "tbd" };

export interface MatchSide {
  source: SideSource;
  /** Resolved team (equals source.teamId for kind "team"). */
  teamId: string | null;
  /** Team name snapshot, or "Winner of Match 3" / "TBD" while unresolved. */
  name: string;
}

export interface BallRecord extends BallEvent {
  /** = client event id (idempotency). */
  id: string;
  /** ISO time the scorer tapped. */
  at: string;
}

export interface Retirement {
  playerId: string;
  /**
   * "retired" (retired not out, e.g. retire at N) and "retired-hurt" are not wickets and the
   * batter may return (R-SCO-14); "retired-out" is a wicket (R-SCO-23).
   */
  kind: RetirementKind;
  /** Ball seq it happened after (0 = before the first ball). */
  afterSeq: number;
  /** Back at the crease since (derived and kept in sync by the engine). */
  returned: boolean;
}

export interface InningsState {
  /** 1 or 2 (super overs are recorded via decideTie, not as innings). */
  number: number;
  battingTeamId: string;
  bowlingTeamId: string;
  /** Set for innings 2; admin can override (revised target). */
  target: number | null;
  /** Reduced overs (rain/time); null = rules.oversPerInnings. */
  oversLimit: number | null;
  status: "live" | "completed";
  endReason: InningsEndReason | null;
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  retirements: Retirement[];
  balls: BallRecord[];
}

export interface MatchState {
  version: number;
  status: MatchStatus;
  rules: MatchRules;
  sideA: MatchSide;
  sideB: MatchSide;
  toss: { winnerTeamId: string; decision: TossDecision } | null;
  /** teamId → players who may bat/bowl ({} before start). */
  playingXi: Record<string, string[]>;
  /** teamId → field-only substitutes. */
  substitutes: Record<string, string[]>;
  /** playerId → name snapshot. */
  playerNames: Record<string, string>;
  innings: InningsState[];
  result: MatchResult | null;
  playerOfMatchId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  /**
   * What the last abandon / walkover (award) / decideTie replaced, so `reopen` can put it back
   * exactly (R-MST-04). Cleared by any other change except player of the match.
   */
  previous?: ResultSnapshot | null;
}

/** Small, serialisable "before" picture of a result event (for `reopen`). */
export interface ResultSnapshot {
  cause: "abandon" | "walkover" | "decideTie";
  status: MatchStatus;
  result: MatchResult | null;
  completedAt: string | null;
  playerOfMatchId: string | null;
  /** The innings the result event closed (it was live), as it was; null if none was open. */
  openInnings: { index: number; status: InningsState["status"]; endReason: InningsEndReason | null } | null;
}

// ─── Events ─────────────────────────────────────────────────────────────────

type Empty = Record<string, never>;
/** id = client id (also the BallRecord id for balls); seq = match version the event was built on. */
type E<T extends string, P> = { id: string; seq: number; type: T; at: string; payload: P };

export type ScoringEvent =
  | E<"start", { tossWinnerId: string; tossDecision: TossDecision; playingXi: Record<string, string[]>; substitutes?: Record<string, string[]>; oversLimit?: number | null }>
  /** Crease edit. `allowExtraOver`: the scorer confirmed "Allow extra over?" (R-SCO-15). */
  | E<"crease", { strikerId?: string | null; nonStrikerId?: string | null; bowlerId?: string | null; allowExtraOver?: boolean }>
  | E<"swap", Empty>
  | E<"ball", { batRuns: number; extras: Extras; wicket?: Wicket | null }>
  /** Must be the current last ball. */
  | E<"undo", { ballId: string }>
  | E<"retire", { playerId: string; kind: RetirementKind }>
  | E<"addPlayer", { teamId: string; playerId: string; name: string; as: "playing" | "substitute" }>
  /** reason "no-batters": remaining batters retired and can't return (R-SCO-31d, charged as all out). */
  | E<"endInnings", { reason?: "manual" | "no-batters" }>
  /** Innings 2 after the break. */
  | E<"startInnings", Empty>
  /** Reduced overs / target override (R-CFG-10, R-RES-07). null = back to the default. */
  | E<"adjust", { inningsNumber: number; target?: number | null; oversLimit?: number | null }>
  | E<"decideTie", { winnerTeamId: string; method: "super-over" | "decision"; reason?: string | null }>
  | E<"abandon", { reason?: string | null }>
  /** Walkover (before the start, R-RES-08); with a `reason` the admin awards a started match (R-RES-06). */
  | E<"walkover", { winnerTeamId: string; reason?: string | null }>
  | E<"playerOfMatch", { playerId: string | null }>
  /** Undo the last abandon / walkover (award) / tie decision: back to exactly how it was before. */
  | E<"reopen", Empty>;

export type ScoringEventType = ScoringEvent["type"];

export class ScoringError extends Error {
  code: string;
  constructor(message: string, code = "invalid") {
    super(message);
    this.name = "ScoringError";
    this.code = code;
  }
}

function fail(message: string, code?: string): never {
  throw new ScoringError(message, code);
}

// ─── Constructors & small helpers ───────────────────────────────────────────

/** A fresh, scheduled match state (fixture creation). */
export function createMatchState(init: {
  rules: MatchRules;
  sideA: MatchSide;
  sideB: MatchSide;
  playerNames?: Record<string, string>;
}): MatchState {
  return {
    version: 0,
    status: "scheduled",
    rules: init.rules,
    sideA: init.sideA,
    sideB: init.sideB,
    toss: null,
    playingXi: {},
    substitutes: {},
    playerNames: init.playerNames ?? {},
    innings: [],
    result: null,
    playerOfMatchId: null,
    startedAt: null,
    completedAt: null,
  };
}

/** "Winner of Match 3", "Loser of Match 2", "TBD", or the team name. */
export function sideLabel(source: SideSource, teamName?: string): string {
  switch (source.kind) {
    case "team":
      return teamName ?? "Team";
    case "from":
      return `${source.take === "winner" ? "Winner" : "Loser"} of Match ${source.fromMatchNo}`;
    default:
      return "TBD";
  }
}

function cloneState(s: MatchState): MatchState {
  return {
    ...s,
    sideA: { ...s.sideA },
    sideB: { ...s.sideB },
    playingXi: { ...s.playingXi },
    substitutes: { ...s.substitutes },
    playerNames: { ...s.playerNames },
    innings: s.innings.map((i) => ({ ...i, retirements: (i.retirements ?? []).map((r) => ({ ...r })), balls: i.balls })),
  };
}

function currentInnings(s: MatchState): InningsState | null {
  return s.innings[s.innings.length - 1] ?? null;
}

function liveInnings(s: MatchState): InningsState {
  const inn = currentInnings(s);
  if (s.status !== "live" || !inn || inn.status !== "live") fail("No innings in progress.");
  return inn;
}

function xiOf(s: MatchState, teamId: string): string[] {
  return s.playingXi[teamId] ?? [];
}

function teamName(s: MatchState, teamId: string | null | undefined): string {
  if (teamId && s.sideA.teamId === teamId) return s.sideA.name;
  if (teamId && s.sideB.teamId === teamId) return s.sideB.name;
  return "Team";
}

function lastSeq(inn: InningsState): number {
  return inn.balls[inn.balls.length - 1]?.seq ?? 0;
}

/** Derived totals of one innings of this match (R-SCO-32: playing = playing list now). */
export function summarizeInnings(s: MatchState, inn: InningsState): InningsSummary {
  const xi = xiOf(s, inn.battingTeamId);
  return deriveInnings(inn.balls, {
    rules: s.rules,
    target: inn.target,
    oversLimit: inn.oversLimit,
    battingXiSize: xi.length || undefined,
    atCrease: [inn.strikerId, inn.nonStrikerId],
    retirements: inn.retirements ?? [],
  });
}

/**
 * Batters who could come in (R-SCO-14): `fresh` = in the playing list, not out,
 * not at the crease, not retired; `retired` = currently retired (hurt / not
 * out), in the order they retired — offered only when no fresh batter is left.
 */
export function batterPool(s: MatchState, inn: InningsState, sum: InningsSummary = summarizeInnings(s, inn)): { fresh: string[]; retired: string[] } {
  const at = new Set([inn.strikerId, inn.nonStrikerId].filter(Boolean) as string[]);
  const cards = new Map(sum.batting.map((c) => [c.playerId, c]));
  const fresh = xiOf(s, inn.battingTeamId).filter((id) => !at.has(id) && !cards.get(id)?.out && !cards.get(id)?.retired);
  const retired = sum.retiredBatterIds.filter((id) => !at.has(id) && !cards.get(id)?.out);
  return { fresh, retired };
}

/** Eligible next batters: fresh ones, else retired ones in retirement order (R-SCO-14, G-08). */
export function availableBatters(s: MatchState, inn: InningsState, sum?: InningsSummary): string[] {
  const pool = batterPool(s, inn, sum);
  return pool.fresh.length ? pool.fresh : pool.retired;
}

/** Last batter alone (R-SCO-16): rule on, no fresh batter left, exactly one batter at the crease. */
function canBatAlone(s: MatchState, inn: InningsState, pool: { fresh: string[] }): boolean {
  return lastBatterCanBat(s.rules) && pool.fresh.length === 0 && !!inn.strikerId !== !!inn.nonStrikerId;
}

/** Keep each retirement's `returned` flag in sync with the balls and the crease. */
function syncReturned(inn: InningsState) {
  inn.retirements = inn.retirements.map((r) => ({
    ...r,
    returned:
      r.kind !== "retired-out" &&
      (inn.strikerId === r.playerId ||
        inn.nonStrikerId === r.playerId ||
        inn.balls.some((b) => b.seq > r.afterSeq && (b.strikerId === r.playerId || b.nonStrikerId === r.playerId))),
  }));
}

function computeResult(s: MatchState): MatchResult | null {
  const [i1, i2] = s.innings;
  if (!i1 || !i2) return null;
  return deriveResult(
    { teamId: i1.battingTeamId, teamName: teamName(s, i1.battingTeamId), summary: summarizeInnings(s, i1) },
    { teamId: i2.battingTeamId, teamName: teamName(s, i2.battingTeamId), summary: summarizeInnings(s, i2) },
  );
}

function closeInnings(s: MatchState, inn: InningsState, reason: InningsEndReason, at: string) {
  inn.status = "completed";
  inn.endReason = reason;
  inn.strikerId = null;
  inn.nonStrikerId = null;
  inn.bowlerId = null;
  if (inn.number >= 2) {
    s.status = "completed";
    s.result = computeResult(s);
    s.completedAt = at;
  } else {
    s.status = "innings-break";
  }
}

/** After a change: end the innings if it's over, else put a lone last batter on strike. */
function settle(s: MatchState, inn: InningsState, at: string) {
  syncReturned(inn);
  const sum = summarizeInnings(s, inn);
  if (sum.isComplete) {
    closeInnings(s, inn, sum.completionReason!, at);
    return;
  }
  if (lastBatterCanBat(s.rules)) {
    const pool = batterPool(s, inn, sum);
    const at2 = [inn.strikerId, inn.nonStrikerId].filter(Boolean) as string[];
    if (pool.fresh.length === 0 && pool.retired.length === 0 && at2.length === 1) {
      inn.strikerId = at2[0];
      inn.nonStrikerId = null;
    }
  }
}

function closeOpenInnings(s: MatchState) {
  const inn = currentInnings(s);
  if (inn && inn.status === "live") {
    inn.status = "completed";
    inn.endReason = "manual";
  }
}

// ─── Reducer ────────────────────────────────────────────────────────────────

/** Apply one event. Returns a NEW state with version + 1; throws ScoringError. */
export function applyEvent(state: MatchState, ev: ScoringEvent): MatchState {
  const s = cloneState(state);
  switch (ev.type) {
    case "start":
      onStart(s, ev.payload, ev.at);
      break;
    case "crease":
      onCrease(s, ev.payload);
      break;
    case "swap":
      onSwap(s);
      break;
    case "ball":
      onBall(s, ev.payload, ev.id, ev.at);
      break;
    case "undo":
      onUndo(s, ev.payload.ballId);
      break;
    case "retire":
      onRetire(s, ev.payload, ev.at);
      break;
    case "addPlayer":
      onAddPlayer(s, ev.payload);
      break;
    case "endInnings":
      closeInnings(s, liveInnings(s), ev.payload?.reason === "no-batters" ? "no-batters" : "manual", ev.at);
      break;
    case "startInnings":
      onStartInnings(s);
      break;
    case "adjust":
      onAdjust(s, ev.payload, ev.at);
      break;
    case "decideTie": {
      const before = snapshot(s, "decideTie");
      onDecideTie(s, ev.payload);
      s.previous = before;
      break;
    }
    case "abandon": {
      if (s.status === "completed") fail("A completed match can't be abandoned.");
      if (s.status === "abandoned") fail("This match is already abandoned.");
      const before = snapshot(s, "abandon");
      closeOpenInnings(s);
      s.status = "abandoned";
      s.result = abandonedResult(ev.payload?.reason);
      s.completedAt = ev.at;
      s.previous = before;
      break;
    }
    case "walkover": {
      const before = snapshot(s, "walkover");
      onWalkover(s, ev.payload, ev.at);
      s.previous = before;
      break;
    }
    case "playerOfMatch":
      onPlayerOfMatch(s, ev.payload.playerId);
      break;
    case "reopen":
      onReopen(s);
      break;
    default:
      fail("Unknown scoring event.", "bad-request");
  }
  // Any other change makes the snapshot stale (e.g. an undone ball after a tie decision).
  if (s.previous && !KEEPS_SNAPSHOT.has(ev.type)) s.previous = null;
  s.version = state.version + 1;
  return s;
}

const KEEPS_SNAPSHOT: ReadonlySet<ScoringEvent["type"]> = new Set(["abandon", "walkover", "decideTie", "playerOfMatch"]);

function snapshot(s: MatchState, cause: ResultSnapshot["cause"]): ResultSnapshot {
  const inn = currentInnings(s);
  return {
    cause,
    status: s.status,
    result: s.result,
    completedAt: s.completedAt,
    playerOfMatchId: s.playerOfMatchId,
    openInnings: inn && inn.status === "live" ? { index: s.innings.length - 1, status: inn.status, endReason: inn.endReason } : null,
  };
}

/** R-MST-04: "Reopen match" reverses abandon / walkover (award) / tie decision exactly. */
function onReopen(s: MatchState) {
  const p = s.previous;
  if (!p) fail("There is no result to undo. Use Undo last ball for balls.");
  s.status = p.status;
  s.result = p.result;
  s.completedAt = p.completedAt;
  s.playerOfMatchId = p.playerOfMatchId;
  if (p.openInnings) {
    const inn = s.innings[p.openInnings.index];
    if (inn) {
      inn.status = p.openInnings.status;
      inn.endReason = p.openInnings.endReason;
    }
  }
  s.previous = null;
}

/** Apply events in order; stops at the first refused one (earlier ones stay applied). */
export function applyEvents(
  state: MatchState,
  evs: ScoringEvent[],
): { state: MatchState; applied: string[]; error?: { eventId: string; message: string } } {
  let cur = state;
  const applied: string[] = [];
  for (const ev of evs) {
    try {
      cur = applyEvent(cur, ev);
      applied.push(ev.id);
    } catch (e) {
      if (e instanceof ScoringError) return { state: cur, applied, error: { eventId: ev.id, message: e.message } };
      throw e;
    }
  }
  return { state: cur, applied };
}

function onStart(s: MatchState, p: Extract<ScoringEvent, { type: "start" }>["payload"], at: string) {
  if (s.status !== "scheduled") fail("This match has already started.");
  const a = s.sideA.teamId;
  const b = s.sideB.teamId;
  if (!a || !b) fail("Both teams must be known before the match can start.");
  if (a === b) fail("A team can't play itself.");
  if (p.tossWinnerId !== a && p.tossWinnerId !== b) fail("The toss winner must be one of the two teams.");
  const max = s.rules.playersPerSide;
  const xi: Record<string, string[]> = {};
  const subs: Record<string, string[]> = {};
  for (const t of [a, b]) {
    xi[t] = [...new Set(p.playingXi[t] ?? [])];
    subs[t] = [...new Set(p.substitutes?.[t] ?? [])].filter((id) => !xi[t].includes(id));
    if (xi[t].length < 2) fail("Each team needs at least 2 players.");
    if (xi[t].length > max) fail(`At most ${max} players per side.`);
  }
  const aAll = new Set([...xi[a], ...subs[a]]);
  if ([...xi[b], ...subs[b]].some((id) => aAll.has(id))) fail("A player can't play for both teams.");

  if (p.oversLimit != null) {
    if (!Number.isInteger(p.oversLimit) || p.oversLimit < 1 || p.oversLimit > 50) fail("Overs must be between 1 and 50.");
    const r = s.rules;
    // Auto limit (0, or the default for the old overs) follows the new overs (R-CFG-03/10).
    const auto = !r.maxOversPerBowler || r.maxOversPerBowler === defaultMaxOversPerBowler(r.oversPerInnings);
    s.rules = {
      ...r,
      oversPerInnings: p.oversLimit,
      maxOversPerBowler: !r.maxOversPerBowler ? 0 : auto ? defaultMaxOversPerBowler(p.oversLimit) : Math.min(r.maxOversPerBowler, p.oversLimit),
    };
  }
  const batting = p.tossDecision === "bat" ? p.tossWinnerId : p.tossWinnerId === a ? b : a;
  const bowling = batting === a ? b : a;
  s.toss = { winnerTeamId: p.tossWinnerId, decision: p.tossDecision };
  s.playingXi = xi;
  s.substitutes = subs;
  s.status = "live";
  s.startedAt = at;
  s.result = null;
  s.innings = [newInnings(1, batting, bowling, null, null)];
}

function newInnings(number: number, battingTeamId: string, bowlingTeamId: string, target: number | null, oversLimit: number | null): InningsState {
  return {
    number,
    battingTeamId,
    bowlingTeamId,
    target,
    oversLimit,
    status: "live",
    endReason: null,
    strikerId: null,
    nonStrikerId: null,
    bowlerId: null,
    retirements: [],
    balls: [],
  };
}

function onCrease(s: MatchState, p: Extract<ScoringEvent, { type: "crease" }>["payload"]) {
  const inn = liveInnings(s);
  const sum = summarizeInnings(s, inn);
  const cards = new Map(sum.batting.map((c) => [c.playerId, c]));
  const batXi = xiOf(s, inn.battingTeamId);
  const pool = batterPool(s, inn, sum);
  const next: Crease = {
    strikerId: p.strikerId !== undefined ? p.strikerId : inn.strikerId,
    nonStrikerId: p.nonStrikerId !== undefined ? p.nonStrikerId : inn.nonStrikerId,
    bowlerId: p.bowlerId !== undefined ? p.bowlerId : inn.bowlerId,
  };
  for (const key of ["strikerId", "nonStrikerId"] as const) {
    const id = p[key];
    if (!id || id === inn.strikerId || id === inn.nonStrikerId) continue;
    if (!batXi.includes(id)) fail("That player isn't in the batting side's playing list.");
    const card = cards.get(id);
    if (card?.out) fail("That batter is already out.");
    if (card?.retired) {
      const r = [...inn.retirements].reverse().find((x) => x.playerId === id && x.kind !== "retired-out");
      const justRetired = !!r && r.afterSeq === lastSeq(inn);
      if (justRetired) {
        // No ball since: treat as correcting the retirement.
        inn.retirements = inn.retirements.filter((x) => x !== r);
      } else if (pool.fresh.length > 0) {
        fail(`${s.playerNames[id] ?? "That batter"} retired: they can come back only when no other batter is left.`);
      }
    }
  }
  if (next.strikerId && next.strikerId === next.nonStrikerId) fail("Striker and non-striker must be different.");
  if (p.bowlerId && p.bowlerId !== inn.bowlerId) {
    if (!xiOf(s, inn.bowlingTeamId).includes(p.bowlerId)) fail("That player isn't in the bowling side's playing list.");
    // R-SCO-12/13/15: also for a mid-over replacement; consecutive overs are never allowed.
    const why = blockedBowlers(sum, s.rules, { ignoreQuota: !!p.allowExtraOver }).get(p.bowlerId);
    if (why) fail(`That bowler can't bowl now: ${why.toLowerCase()}.`);
  }
  inn.strikerId = next.strikerId;
  inn.nonStrikerId = next.nonStrikerId;
  inn.bowlerId = next.bowlerId;
  syncReturned(inn);
}

function onSwap(s: MatchState) {
  const inn = liveInnings(s);
  const pool = batterPool(s, inn);
  if (lastBatterCanBat(s.rules) && pool.fresh.length === 0 && pool.retired.length === 0 && !!inn.strikerId !== !!inn.nonStrikerId)
    fail("The last batter stays on strike.");
  [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
}

function onBall(s: MatchState, p: Extract<ScoringEvent, { type: "ball" }>["payload"], id: string, at: string) {
  const inn = liveInnings(s);
  if (s.innings.some((i) => i.balls.some((b) => b.id === id))) fail("This ball was already recorded.", "duplicate");
  const sum = summarizeInnings(s, inn);
  if (sum.isComplete) fail("This innings is already over.");
  const pool = batterPool(s, inn, sum);
  const crease: Crease = { strikerId: inn.strikerId, nonStrikerId: inn.nonStrikerId, bowlerId: inn.bowlerId };
  const extras: Extras = { ...NO_EXTRAS, ...p.extras };
  const err = validateBall({ batRuns: p.batRuns, extras, wicket: p.wicket ?? null }, crease, sum.nextBallIsFreeHit, {
    allowAlone: canBatAlone(s, inn, pool),
  });
  if (err) fail(err);
  const fielder = p.wicket?.fielderId;
  if (fielder && ![...xiOf(s, inn.bowlingTeamId), ...(s.substitutes[inn.bowlingTeamId] ?? [])].includes(fielder))
    fail("The fielder must be in the fielding side.");

  const ball: BallRecord = {
    id,
    at,
    seq: lastSeq(inn) + 1,
    strikerId: crease.strikerId!,
    nonStrikerId: crease.nonStrikerId,
    bowlerId: crease.bowlerId!,
    batRuns: p.batRuns,
    extras,
    wicket: p.wicket ? { kind: p.wicket.kind, playerOutId: p.wicket.playerOutId, fielderId: p.wicket.fielderId ?? null } : null,
    freeHit: sum.nextBallIsFreeHit,
  };
  inn.balls = [...inn.balls, ball];
  const next = creaseAfterBall(ball, sum.legalBalls + (isLegal(ball) ? 1 : 0), s.rules);
  inn.strikerId = next.strikerId;
  inn.nonStrikerId = next.nonStrikerId;
  inn.bowlerId = next.bowlerId;
  settle(s, inn, at);
}

/**
 * Undo the last ball exactly (R-SCO-33/34): crease, free hit, over, innings and
 * match status come back. If the current innings 2 is still empty, the first
 * undo only steps back to the innings break; the next removes innings 1's last ball.
 */
function onUndo(s: MatchState, ballId: string) {
  if (s.status === "scheduled" || s.status === "abandoned") fail("Nothing to undo.");
  if (s.result?.method === "walkover") fail("Nothing to undo.");
  let last: BallRecord | null = null;
  for (let i = s.innings.length - 1; i >= 0 && !last; i--) last = s.innings[i].balls[s.innings[i].balls.length - 1] ?? null;
  if (!last) fail("Nothing to undo.");
  if (ballId !== last.id) fail("Only the last ball can be undone. Reload the latest score.");
  const inn = currentInnings(s)!;
  s.result = null;
  s.completedAt = null;
  s.playerOfMatchId = null;
  if (inn.balls.length === 0) {
    s.innings = s.innings.slice(0, -1);
    s.status = "innings-break";
    return;
  }
  const removed = inn.balls[inn.balls.length - 1];
  inn.balls = inn.balls.slice(0, -1);
  inn.retirements = inn.retirements.filter((r) => r.afterSeq < removed.seq);
  inn.strikerId = removed.strikerId;
  inn.nonStrikerId = removed.nonStrikerId;
  inn.bowlerId = removed.bowlerId;
  inn.status = "live";
  inn.endReason = null;
  s.status = "live";
  syncReturned(inn);
}

function onRetire(s: MatchState, p: Extract<ScoringEvent, { type: "retire" }>["payload"], at: string) {
  const inn = liveInnings(s);
  if (!RETIREMENT_KINDS.includes(p.kind)) fail("Unknown kind of retirement.");
  if (!p.playerId || (p.playerId !== inn.strikerId && p.playerId !== inn.nonStrikerId)) fail("Only a batter at the crease can retire.");
  // A crease event (R-SCO-30): no ball, no ball faced, no bowler figures; can happen mid-over.
  inn.retirements = [...inn.retirements, { playerId: p.playerId, kind: p.kind, afterSeq: lastSeq(inn), returned: false }];
  if (inn.strikerId === p.playerId) inn.strikerId = null;
  else inn.nonStrikerId = null;
  settle(s, inn, at);
}

function onAddPlayer(s: MatchState, p: Extract<ScoringEvent, { type: "addPlayer" }>["payload"]) {
  if (s.status === "scheduled") fail("Start the match first (pick the players at the toss).");
  if (s.status === "completed" || s.status === "abandoned") fail("This match is over.");
  if (p.teamId !== s.sideA.teamId && p.teamId !== s.sideB.teamId) fail("Pick one of the two teams.");
  if (!p.playerId) fail("Pick a player.");
  const inMatch = [...Object.values(s.playingXi), ...Object.values(s.substitutes)].some((l) => l.includes(p.playerId));
  if (inMatch) fail("That player is already in this match.");
  if (p.as === "playing") {
    if (s.innings.some((i) => i.battingTeamId === p.teamId && i.status === "completed")) fail("This side has finished batting.");
    const xi = xiOf(s, p.teamId);
    if (xi.length >= 11) fail("At most 11 players per side.");
    s.playingXi = { ...s.playingXi, [p.teamId]: [...xi, p.playerId] };
  } else {
    s.substitutes = { ...s.substitutes, [p.teamId]: [...(s.substitutes[p.teamId] ?? []), p.playerId] };
  }
  s.playerNames = { ...s.playerNames, [p.playerId]: p.name };
}

function onStartInnings(s: MatchState) {
  if (s.status !== "innings-break") fail("The first innings isn't finished yet.");
  const prev = currentInnings(s)!;
  if (prev.number >= 2) fail("Both innings are done.");
  const s1 = summarizeInnings(s, prev);
  s.innings = [...s.innings, newInnings(2, prev.bowlingTeamId, prev.battingTeamId, s1.runs + 1, prev.oversLimit)];
  s.status = "live";
}

function onAdjust(s: MatchState, p: Extract<ScoringEvent, { type: "adjust" }>["payload"], at: string) {
  const inn = s.innings.find((i) => i.number === p.inningsNumber);
  if (!inn) fail(s.status === "innings-break" ? "Start the next innings first, then change its overs or target." : "No such innings.");
  const live = inn.status === "live" && s.status === "live";
  if (p.oversLimit !== undefined) {
    if (!live) fail("Overs can only be changed while the innings is in progress.");
    if (p.oversLimit === null) inn.oversLimit = null;
    else {
      if (!Number.isInteger(p.oversLimit) || p.oversLimit < 1 || p.oversLimit > 50) fail("Overs must be between 1 and 50.");
      const sum = summarizeInnings(s, inn);
      const started = Math.floor(sum.legalBalls / BALLS_PER_OVER) + (sum.thisOver.length > 0 ? 1 : 0);
      if (p.oversLimit < started) fail(`Can't go below the ${started} overs already started.`);
      inn.oversLimit = p.oversLimit;
    }
  }
  if (p.target !== undefined) {
    if (inn.number !== 2) fail("Only the chasing side has a target.");
    if (p.target === null) inn.target = summarizeInnings(s, s.innings[0]).runs + 1;
    else {
      if (!Number.isInteger(p.target) || p.target < 1) fail("The target must be at least 1.");
      inn.target = p.target;
    }
    if (!live && s.status === "completed" && (!s.result?.method || s.result.method === "normal")) s.result = computeResult(s);
  }
  if (live) settle(s, inn, at);
}

function onDecideTie(s: MatchState, p: Extract<ScoringEvent, { type: "decideTie" }>["payload"]) {
  if (s.status !== "completed" || s.result?.type !== "tie") fail("Only a tied match needs a tie-break.");
  if (p.winnerTeamId !== s.sideA.teamId && p.winnerTeamId !== s.sideB.teamId) fail("Pick one of the two teams.");
  if (p.method !== "super-over" && p.method !== "decision") fail("Pick super over or decision.");
  const tie = computeResult(s) ?? s.result;
  s.result = decidedTieResult(tie, { teamId: p.winnerTeamId, teamName: teamName(s, p.winnerTeamId) }, p.method, p.reason);
}

function onWalkover(s: MatchState, p: Extract<ScoringEvent, { type: "walkover" }>["payload"], at: string) {
  if (s.status === "completed") fail("This match already has a result.");
  if (s.status !== "scheduled" && !p.reason) fail("A walkover is only possible before the match starts. Give a reason to award the match.");
  if (!p.winnerTeamId || (p.winnerTeamId !== s.sideA.teamId && p.winnerTeamId !== s.sideB.teamId)) fail("Pick one of the two teams.");
  closeOpenInnings(s);
  s.status = "completed";
  s.result = walkoverResult({ teamId: p.winnerTeamId, teamName: teamName(s, p.winnerTeamId) }, p.reason);
  s.completedAt = at;
}

function onPlayerOfMatch(s: MatchState, playerId: string | null) {
  if (s.status !== "completed") fail("Pick the player of the match once the match is completed.");
  if (playerId !== null && ![...Object.values(s.playingXi), ...Object.values(s.substitutes)].some((l) => l.includes(playerId)))
    fail("Pick a player from this match.");
  s.playerOfMatchId = playerId;
}

// ─── Views ──────────────────────────────────────────────────────────────────

export type LivePrompt = "start" | "pick-batter" | "pick-bowler" | "innings-break" | "retire-suggested" | "decide-tie" | "match-over";

export interface InningsView {
  number: number;
  battingTeamId: string;
  bowlingTeamId: string;
  status: InningsState["status"];
  endReason: InningsEndReason | null;
  summary: InningsSummary;
}

export interface LiveView {
  status: MatchStatus;
  innings: InningsView[];
  /** The innings in progress, else the last one (null before the start). */
  current: InningsView | null;
  crease: Crease;
  freeHitNext: boolean;
  /** Bowlers who can't bowl now → reason ("Bowled the last over", "Bowled their 2 overs"). */
  blockedBowlers: Record<string, string>;
  /** Bowling side's players who may bowl now. */
  eligibleBowlers: string[];
  /** No eligible bowler left: the UI may offer "Allow extra over?" (crease with allowExtraOver). */
  extraOverNeeded: boolean;
  /** Eligible next batters (R-SCO-14): fresh first; retired ones only when no one else is left. */
  availableBatters: string[];
  /** Currently retired batters, in the order they retired. */
  retiredBatters: string[];
  /** The last batter may bat alone now (no non-striker). */
  canBatAlone: boolean;
  needsBatter: boolean;
  needsBowler: boolean;
  /** Batters at the crease who reached rules.retireAtRuns and haven't retired yet (R-SCO-28). */
  retireSuggested: string[];
  prompts: LivePrompt[];
  /** "Need 12 runs off 9 balls" while chasing. */
  chase: string | null;
  /** Balls of the over in progress. */
  thisOver: BallRecord[];
  /** The ball an undo would remove (for "Undo: 4 by Kasun off Mangala?"). */
  lastBall: BallRecord | null;
  /** "Reopen match" is possible: the last abandon / walkover / tie decision can be undone. */
  canReopen: boolean;
  result: MatchResult | null;
}

export function liveView(state: MatchState): LiveView {
  const views: InningsView[] = state.innings.map((inn) => ({
    number: inn.number,
    battingTeamId: inn.battingTeamId,
    bowlingTeamId: inn.bowlingTeamId,
    status: inn.status,
    endReason: inn.endReason,
    summary: summarizeInnings(state, inn),
  }));
  const inn = currentInnings(state);
  const current = views[views.length - 1] ?? null;
  const live = !!inn && inn.status === "live" && state.status === "live";
  let lastBall: BallRecord | null = null;
  for (let i = state.innings.length - 1; i >= 0 && !lastBall; i--) lastBall = state.innings[i].balls[state.innings[i].balls.length - 1] ?? null;

  const view: LiveView = {
    status: state.status,
    innings: views,
    current,
    crease: { strikerId: inn?.strikerId ?? null, nonStrikerId: inn?.nonStrikerId ?? null, bowlerId: inn?.bowlerId ?? null },
    freeHitNext: live && !!current?.summary.nextBallIsFreeHit,
    blockedBowlers: {},
    eligibleBowlers: [],
    extraOverNeeded: false,
    availableBatters: [],
    retiredBatters: current?.summary.retiredBatterIds ?? [],
    canBatAlone: false,
    needsBatter: false,
    needsBowler: false,
    retireSuggested: [],
    prompts: [],
    chase: live && current ? chaseText(current.summary) : null,
    thisOver: (live && current ? current.summary.thisOver : []) as BallRecord[],
    lastBall,
    canReopen: !!state.previous,
    result: state.result,
  };

  if (state.status === "scheduled") view.prompts.push("start");
  if (state.status === "innings-break") view.prompts.push("innings-break");
  if (state.status === "completed" || state.status === "abandoned") {
    if (state.result?.type === "tie" && !state.result.winnerTeamId) view.prompts.push("decide-tie");
    view.prompts.push("match-over");
  }
  if (!live || !inn || !current) return view;

  const sum = current.summary;
  const pool = batterPool(state, inn, sum);
  const blocked = blockedBowlers(sum, state.rules);
  view.blockedBowlers = Object.fromEntries(blocked);
  view.eligibleBowlers = xiOf(state, inn.bowlingTeamId).filter((id) => !blocked.has(id));
  view.extraOverNeeded = !inn.bowlerId && view.eligibleBowlers.length === 0;
  view.availableBatters = pool.fresh.length ? pool.fresh : pool.retired;
  view.canBatAlone = canBatAlone(state, inn, pool);
  view.needsBatter = (!inn.strikerId || (!inn.nonStrikerId && !view.canBatAlone)) && view.availableBatters.length > 0;
  view.needsBowler = !inn.bowlerId;
  const n = retireAtRuns(state.rules);
  if (n !== null) {
    const cards = new Map(sum.batting.map((c) => [c.playerId, c]));
    view.retireSuggested = [inn.strikerId, inn.nonStrikerId].filter(
      (id): id is string => !!id && (cards.get(id)?.runs ?? 0) >= n && !inn.retirements.some((r) => r.playerId === id && r.kind === "retired"),
    );
  }
  if (view.needsBatter) view.prompts.push("pick-batter");
  if (view.needsBowler) view.prompts.push("pick-bowler");
  if (view.retireSuggested.length) view.prompts.push("retire-suggested");
  return view;
}

/**
 * Who won, for bracket progression (R-BRK-01/02): `decided` only when the match
 * is completed and a winner is known (a win, a walkover, or a tie settled by a
 * super over / decision). A plain tie or no result is not decided.
 */
export function matchOutcome(state: MatchState): { winnerTeamId: string | null; loserTeamId: string | null; decided: boolean } {
  const winner = state.status === "completed" ? (state.result?.winnerTeamId ?? null) : null;
  if (!winner) return { winnerTeamId: null, loserTeamId: null, decided: false };
  const loser = winner === state.sideA.teamId ? state.sideB.teamId : state.sideA.teamId;
  return { winnerTeamId: winner, loserTeamId: loser, decided: true };
}
