/**
 * Crease domain model.
 *
 * Pure types only: no React, no Dexie. Every persisted entity has a UUID `id`
 * and ISO `createdAt` / `updatedAt` timestamps (used when merging backups).
 */

export type ID = string;
export type ISODate = string;

export interface Timestamps {
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ─── Players ────────────────────────────────────────────────────────────────

export const PLAYER_ROLES = ["batter", "bowler", "allrounder", "keeper"] as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];

export const BATTING_HANDS = ["right", "left"] as const;
export type BattingHand = (typeof BATTING_HANDS)[number];

export const BOWLING_STYLES = ["none", "pace", "spin"] as const;
export type BowlingStyle = (typeof BOWLING_STYLES)[number];

export interface Player extends Timestamps {
  id: ID;
  name: string;
  role: PlayerRole;
  battingHand: BattingHand;
  bowlingStyle: BowlingStyle;
  jerseyNo?: number;
  archived: boolean;
}

// ─── Teams ──────────────────────────────────────────────────────────────────

export interface Team extends Timestamps {
  id: ID;
  name: string;
  /** 2–4 letter code shown on badges and scoreboards, e.g. "LIO". */
  shortName: string;
  /** Key into the team colour palette (see `lib/palette.ts`). */
  colour: string;
  /** Key into the team badge icon set (see `components/team-icons.tsx`). */
  icon: string;
  /** Squad, in display order. */
  playerIds: ID[];
  captainId?: ID;
  keeperId?: ID;
  archived: boolean;
}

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
  /** Last batter may bat alone, so all-out = playersPerSide wickets. */
  lastManStands: boolean;
}

export interface PointsRules {
  win: number;
  tie: number;
  noResult: number;
  loss: number;
}

// ─── Tournaments ────────────────────────────────────────────────────────────

export const TOURNAMENT_FORMATS = ["league", "knockout", "groups"] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];

export type TournamentStatus = "draft" | "scheduled" | "live" | "completed";

export interface TournamentGroup {
  name: string; // "A", "B", …
  teamIds: ID[];
}

export interface Tournament extends Timestamps {
  id: ID;
  name: string;
  format: TournamentFormat;
  rules: MatchRules;
  points: PointsRules;
  teamIds: ID[];
  /** League: play everyone twice. */
  doubleRoundRobin: boolean;
  /** Groups format only. */
  groups?: TournamentGroup[];
  qualifiersPerGroup?: number;
  status: TournamentStatus;
  venue?: string;
  startDate?: ISODate;
}

// ─── Matches ────────────────────────────────────────────────────────────────

export type MatchStage =
  | "friendly"
  | "league"
  | "group"
  | "round"
  | "quarterfinal"
  | "semifinal"
  | "final";

export type MatchStatus =
  | "scheduled"
  | "live"
  | "innings-break"
  | "completed"
  | "abandoned";

/** Where a knockout slot's team comes from once earlier results are known. */
export type TeamSlotSource =
  | { kind: "match"; matchId: ID; outcome: "winner" | "loser" }
  | { kind: "group"; group: string; position: number };

export type TossDecision = "bat" | "bowl";

export interface MatchResult {
  type: "win" | "tie" | "no-result";
  winnerTeamId?: ID;
  /** Winner batted first → runs; winner chased → wickets. */
  byRuns?: number;
  byWickets?: number;
  summary: string;
}

export interface Match extends Timestamps {
  id: ID;
  /** Absent for a quick/friendly match. */
  tournamentId?: ID;
  stage: MatchStage;
  round: number;
  /** Sort order within the tournament fixture list. */
  order: number;
  label?: string; // e.g. "Semi-final 1"
  group?: string;
  teamAId?: ID;
  teamBId?: ID;
  teamAFrom?: TeamSlotSource;
  teamBFrom?: TeamSlotSource;
  venue?: string;
  scheduledAt?: ISODate;
  /** Snapshot of rules at creation: later edits to the tournament don't rewrite history. */
  rules: MatchRules;
  toss?: { winnerTeamId: ID; decision: TossDecision };
  /** teamId → player ids picked for this match. */
  playingXI?: Record<ID, ID[]>;
  status: MatchStatus;
  result?: MatchResult;
}

// ─── Innings & balls (event-sourced scoring) ────────────────────────────────

export type InningsEndReason = "overs" | "all-out" | "target" | "manual";

export interface Innings extends Timestamps {
  id: ID;
  matchId: ID;
  number: number; // 1, 2 (3+ reserved for super overs)
  battingTeamId: ID;
  bowlingTeamId: ID;
  /** Runs needed to win (2nd innings). */
  target?: number;
  /** Override for rain-shortened innings. */
  oversLimit?: number;
  status: "live" | "completed";
  endReason?: InningsEndReason;
  /** Crease state: who is at the wicket right now (updated after every ball). */
  strikerId?: ID;
  nonStrikerId?: ID;
  bowlerId?: ID;
}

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
  fielderId?: ID;
}

/** One delivery (or penalty event). Immutable once recorded; all totals are derived. */
export interface Ball extends Timestamps {
  id: ID;
  matchId: ID;
  inningsId: ID;
  /** 1-based order within the innings. */
  seq: number;
  strikerId: ID;
  nonStrikerId: ID;
  bowlerId: ID;
  /** Runs credited to the striker. */
  batRuns: number;
  extras: Extras;
  wicket?: Wicket;
  freeHit?: boolean;
}

// ─── Meta (key/value) ───────────────────────────────────────────────────────

export interface MetaEntry {
  key: string;
  value: unknown;
}

export const META_KEYS = {
  lastBackupAt: "lastBackupAt",
  matchesSinceBackup: "matchesSinceBackup",
} as const;
