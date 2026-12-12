/**
 * Client-safe "view" models returned by services and Server Actions, and the input shapes the
 * admin forms send. Views use `id` (never Mongo `_id`) and ISO strings for dates.
 * Owned by Dev A; read-only for the UI developers (additive changes only).
 */
import type { MatchSide, SideSource } from "@/domain/match-engine";
import type {
  BattingHand,
  BowlingStyle,
  MatchResult,
  MatchRules,
  MatchStatus,
  PlayerRole,
  PointsRules,
  TournamentStatus,
} from "@/domain/types";

// ─── Teams and players ──────────────────────────────────────────────────────

export interface Team {
  id: string;
  name: string;
  shortName: string;
  /** Palette key from src/lib/palette.ts. */
  colour: string;
  /** Icon key from src/lib/team-icon-keys.ts. */
  icon: string;
  /** Team logo image (e.g. "/teams/logos/stars.webp"), or null. */
  logoUrl: string | null;
  /** Team poster image (e.g. "/teams/posters/stars.webp"), or null. */
  posterUrl: string | null;
  captainId: string | null;
  keeperId: string | null;
  archived: boolean;
  /** Players of this team in list order (non-archived). */
  playerIds: string[];
}

export interface Player {
  id: string;
  name: string;
  teamId: string | null;
  position: number;
  role: PlayerRole;
  battingHand: BattingHand;
  bowlingStyle: BowlingStyle;
  jerseyNo: number | null;
  isGuest: boolean;
  archived: boolean;
}

export interface TeamInput {
  name: string;
  shortName?: string;
  colour?: string;
  icon?: string;
  logoUrl?: string | null;
  posterUrl?: string | null;
}
export type TeamPatch = Partial<TeamInput> & { archived?: boolean };

export interface PlayerInput {
  name: string;
  teamId?: string | null;
  role?: PlayerRole;
  battingHand?: BattingHand;
  bowlingStyle?: BowlingStyle;
  jerseyNo?: number | null;
  isGuest?: boolean;
}
/** Team membership changes go through addPlayerToTeam / removePlayerFromTeam, not a patch. */
export type PlayerPatch = Partial<Omit<PlayerInput, "teamId">> & { archived?: boolean };

// ─── Tournaments ────────────────────────────────────────────────────────────

export interface GroupInput {
  /** "A", "B", … */
  name: string;
  teamIds: string[];
}

export interface Tournament {
  id: string;
  name: string;
  venue: string | null;
  /** YYYY-MM-DD */
  startDate: string | null;
  status: TournamentStatus;
  rules: MatchRules;
  points: PointsRules;
  teamIds: string[];
  groups: GroupInput[];
  nextMatchNo: number;
  createdAt: string;
  updatedAt: string;
}

export interface TournamentListItem extends Tournament {
  teamCount: number;
  matchCount: number;
  liveCount: number;
}

export interface TournamentInput {
  name: string;
  venue?: string | null;
  startDate?: string | null;
  rules: MatchRules;
  points?: PointsRules;
  teamIds: string[];
  groups?: GroupInput[];
}

export interface TournamentPatch {
  name?: string;
  venue?: string | null;
  startDate?: string | null;
  status?: TournamentStatus;
  /** Also updates the rules of this tournament's scheduled matches. */
  rules?: MatchRules;
  points?: PointsRules;
}

// ─── Fixtures (matches seen by the admin fixtures manager) ──────────────────

export interface FixtureInput {
  /** Free label: "Group A", "Semi Final", "Final", … */
  stage: string;
  /** Bracket column, 1 = leftmost. Default: Group 1, Quarter Final 2, Semi Final 3, Final 4, else 1. */
  round?: number;
  groupName?: string | null;
  sideA: SideSource;
  sideB: SideSource;
  /** ISO date-time. */
  scheduledAt?: string | null;
  venue?: string | null;
  /** Overrides on top of the tournament rules. */
  rules?: Partial<MatchRules>;
}

export interface FriendlyInput {
  teamAId: string;
  teamBId: string;
  rules: MatchRules;
  venue?: string | null;
  scheduledAt?: string | null;
}

export interface FixtureView {
  id: string;
  version: number;
  tournamentId: string | null;
  matchNo: number | null;
  stage: string;
  round: number;
  groupName: string | null;
  sideA: MatchSide;
  sideB: MatchSide;
  status: MatchStatus;
  result: MatchResult | null;
  rules: MatchRules;
  scheduledAt: string | null;
  venue: string | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  /** "Last saved … by …" for handover (R-SYNC-07). */
  lastScorer: { username: string; at: string } | null;
}

/** Fixture writes report bracket slots they could not change (dependent match already started). */
export interface SlotSyncResult {
  warnings: string[];
}

// ─── Admin users and invites ────────────────────────────────────────────────

export interface AdminUserView {
  id: string;
  username: string;
  isSuper: boolean;
  disabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  createdByName: string | null;
  lastLoginAt: string | null;
}

export interface InviteView {
  id: string;
  createdByName: string;
  createdAt: string;
  expiresAt: string;
}

export type LiveSpeed = "normal" | "saver";

export interface RuntimeSettings {
  pollMs: number;
  sMaxAge: number;
  swr: number;
}
