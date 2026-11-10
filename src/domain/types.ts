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
  maxOversPerBowler: number;
  /** Penalty runs for a wide (usually 1). */
  wideRuns: number;
  /** Penalty runs for a no-ball (usually 1). */
  noBallRuns: number;
  freeHit: boolean;
  /** Last batter may bat alone, so all-out = players wickets. */
  lastManStands: boolean;
}

export interface PointsRules {
  win: number;
  tie: number;
  noResult: number;
  loss: number;
}

// ─── Tournaments, divisions, matches ────────────────────────────────────────

export const TOURNAMENT_FORMATS = ["league", "knockout", "groups"] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];

export type TournamentStatus = "draft" | "live" | "completed";
export type DivisionStatus = "draft" | "drawn" | "completed";

export type MatchStage =
  | "friendly"
  | "league"
  | "group"
  | "round"
  | "quarterfinal"
  | "semifinal"
  | "final";

export type MatchStatus = "scheduled" | "live" | "innings-break" | "completed" | "abandoned";

/** Where a knockout slot's team comes from once earlier results are known. */
export type TeamSlotSource =
  | { kind: "match"; matchId: ID; outcome: "winner" | "loser" }
  | { kind: "group"; group: string; position: number };

export type TossDecision = "bat" | "bowl";

export type InningsEndReason = "overs" | "all-out" | "target" | "manual";

export interface MatchResult {
  type: "win" | "tie" | "no-result";
  /** For a tie this is the super-over / tie-break winner (knockouts), if any. */
  winnerTeamId?: ID;
  byRuns?: number;
  byWickets?: number;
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
  "obstructing",
  "timed-out",
] as const;
export type DismissalKind = (typeof DISMISSAL_KINDS)[number];

export interface Wicket {
  kind: DismissalKind;
  playerOutId: ID;
  fielderId?: ID | null;
}

/** One delivery. Immutable once recorded; every total is derived from these. */
export interface BallEvent {
  seq: number;
  strikerId: ID;
  nonStrikerId: ID;
  bowlerId: ID;
  /** Runs credited to the striker. */
  batRuns: number;
  extras: Extras;
  wicket?: Wicket | null;
  freeHit?: boolean;
}

export const NO_EXTRAS: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 };
