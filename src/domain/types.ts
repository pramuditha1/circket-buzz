/**
 * Crease domain vocabulary: pure types shared by the database schema, server
 * services and UI. No React, no database imports.
 */

export type ID = string;

// ─── Players ────────────────────────────────────────────────────────────────

export const PLAYER_ROLES = ["batter", "bowler", "allrounder", "keeper"] as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];

export const BATTING_HANDS = ["right", "left"] as const;
export type BattingHand = (typeof BATTING_HANDS)[number];

export const BOWLING_STYLES = ["none", "pace", "spin"] as const;
export type BowlingStyle = (typeof BOWLING_STYLES)[number];

export const GENDERS = ["male", "female"] as const;
export type Gender = (typeof GENDERS)[number];

// ─── Team classification ────────────────────────────────────────────────────

/** Who may play: boys/men only, girls/women only, or open/mixed. */
export const TEAM_CATEGORIES = ["male", "female", "open"] as const;
export type TeamCategory = (typeof TEAM_CATEGORIES)[number];

export const AGE_GROUP_KEYS = ["u11", "u13", "u15", "u17", "u19", "open", "o40"] as const;
export type AgeGroupKey = (typeof AGE_GROUP_KEYS)[number];

// ─── Rules ──────────────────────────────────────────────────────────────────

export interface MatchRules {
  oversPerInnings: number;
  playersPerSide: number;
  /**
   * Max overs a bowler may bowl in (a part over counts, R-SCO-15).
   * 0 = auto: ceil(overs ÷ 5) of the innings' (possibly reduced) overs limit (R-CFG-03/10).
   */
  maxOversPerBowler: number;
  /** Penalty runs for a wide (usually 1). */
  wideRuns: number;
  /** Penalty runs for a no-ball (usually 1). */
  noBallRuns: number;
  freeHit: boolean;
  /**
   * Last batter may bat alone (R-CFG-07 / R-SCO-16), so all-out = playing-list size wickets.
   * Read it through `lastBatterCanBat(rules)`, which also honours the `lastBatterCanBat` alias.
   */
  lastManStands: boolean;
  /** Alias of `lastManStands` (v2 name). When set it wins over `lastManStands`. */
  lastBatterCanBat?: boolean;
  /** Retire at N runs ("retired not out", kids rule R-CFG-08). null/undefined/0 = off. */
  retireAtRuns?: number | null;
}

export interface PointsRules {
  win: number;
  tie: number;
  noResult: number;
  loss: number;
  /** Walkover points (R-CFG-12). Default: `win` / `loss`. */
  walkoverWin?: number;
  walkoverLoss?: number;
}

// ─── Tournaments, divisions, matches ────────────────────────────────────────

export const TOURNAMENT_FORMATS = ["league", "knockout", "groups"] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];

export type TournamentStatus = "draft" | "live" | "completed";
export type DivisionStatus = "draft" | "drawn" | "completed";

export type KnownMatchStage = "friendly" | "league" | "group" | "round" | "quarterfinal" | "semifinal" | "final";
/** v2: a free label ("Group A", "Semi Final", …). Known v1 values kept for old UI code. */
export type MatchStage = KnownMatchStage | (string & {});

/** scheduled → live → innings-break → live → completed; walkover = completed with method "walkover"; * → abandoned. */
export type MatchStatus = "scheduled" | "live" | "innings-break" | "completed" | "abandoned";

/** @deprecated v1 draw board; v2 uses `SideSource` from `match-engine.ts`. */
export type TeamSlotSource =
  | { kind: "match"; matchId: ID; outcome: "winner" | "loser" }
  | { kind: "group"; group: string; position: number };

export type TossDecision = "bat" | "bowl";

/**
 * Why an innings ended (R-SCO-31). "no-batters" = the remaining batters are retired and can't
 * return (scorer confirms); it is treated as all out (NRR charges the full overs).
 */
export type InningsEndReason = "overs" | "all-out" | "target" | "manual" | "no-batters";

/**
 * How the result was reached:
 * - normal: on the field (win by runs/wickets, or a tie);
 * - super-over / decision: a tie settled by a super over or an admin decision (type stays "tie",
 *   `winnerTeamId` = tie-break winner, R-RES-03/04/05);
 * - walkover: one side didn't turn up, or the admin awarded the match (type "win"; win/loss
 *   points, excluded from NRR, R-RES-06/08);
 * - abandoned: no result (R-RES-06).
 */
export type ResultMethod = "normal" | "super-over" | "decision" | "walkover" | "abandoned";

export interface MatchResult {
  type: "win" | "tie" | "no-result";
  /** For a tie this is the super-over / tie-break winner (knockouts), if any. */
  winnerTeamId?: ID;
  byRuns?: number;
  byWickets?: number;
  /** Win by wickets: legal balls left in the chase (R-RES-02). */
  ballsLeft?: number;
  /** The chase had a revised target (R-RES-07). */
  revisedTarget?: boolean;
  method?: ResultMethod;
  /** Admin's note (tie decision, abandon, award). */
  reason?: string;
  summary: string;
}

// ─── Scoring events ─────────────────────────────────────────────────────────

export interface Extras {
  /** Total wide runs (penalty + any runs taken). */
  wides: number;
  /** No-ball penalty runs only (bat runs off a no-ball go to `batRuns`). */
  noBalls: number;
  byes: number;
  legByes: number;
  penalty: number;
}

export const DISMISSAL_KINDS = [
  "bowled",
  "caught",
  "lbw",
  "run-out",
  "stumped",
  "hit-wicket",
  "retired-hurt",
  "retired-out",
  "retired-not-out",
  "obstructing",
  "timed-out",
] as const;
export type DismissalKind = (typeof DISMISSAL_KINDS)[number];

export interface Wicket {
  kind: DismissalKind;
  playerOutId: ID;
  fielderId?: ID | null;
}

/**
 * Retirements are crease events, never deliveries (R-SCO-30): they live in the innings'
 * `retirements` list, not in `balls`. "retired" = retired not out (retire at N, R-CFG-08) and
 * "retired-hurt" are not wickets and the batter may return (R-SCO-14/29); "retired-out" is a
 * wicket (R-SCO-23).
 */
export const RETIREMENT_KINDS = ["retired", "retired-hurt", "retired-out"] as const;
export type RetirementKind = (typeof RETIREMENT_KINDS)[number];

export interface RetirementEntry {
  playerId: ID;
  kind: RetirementKind;
  /** Seq of the ball it happened after (0 = before the first ball). */
  afterSeq: number;
}

/**
 * One delivery. Immutable once recorded; every total is derived from these.
 * striker / non-striker / bowler are the crease **before** the ball (undo restores them).
 * The non-striker is null only when the last batter bats alone (R-SCO-16).
 */
export interface BallEvent {
  seq: number;
  strikerId: ID;
  nonStrikerId: ID | null;
  bowlerId: ID;
  /** Runs credited to the striker. */
  batRuns: number;
  extras: Extras;
  wicket?: Wicket | null;
  freeHit?: boolean;
}

export const NO_EXTRAS: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 };
