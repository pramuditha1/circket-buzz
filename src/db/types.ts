/**
 * MongoDB document shapes (server-side only). All `_id`s are uuid strings.
 * Client code uses the view types in `src/contracts/*` instead.
 */
import type { MatchState } from "@/domain/match-engine";
import type { BattingHand, BowlingStyle, MatchRules, PlayerRole, PointsRules, TournamentStatus } from "@/domain/types";

export interface UserDoc {
  _id: string;
  username: string;
  usernameLower: string;
  passwordHash: string;
  isSuper: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  disabled: boolean;
  createdAt: Date;
  createdBy: string | null;
  updatedAt: Date;
  lastLoginAt: Date | null;
}

export interface InviteDoc {
  _id: string;
  tokenHash: string;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  usedBy: string | null;
  revokedAt: Date | null;
}

export interface LoginAttemptDoc {
  _id: string;
  count: number;
  firstAt: Date;
  expiresAt: Date;
}

export interface TeamDoc {
  _id: string;
  name: string;
  nameLower: string;
  shortName: string;
  colour: string;
  icon: string;
  logoUrl?: string | null;
  posterUrl?: string | null;
  captainId: string | null;
  keeperId: string | null;
  archived: boolean;
  seedKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PlayerDoc {
  _id: string;
  name: string;
  nameLower: string;
  teamId: string | null;
  position: number;
  role: PlayerRole;
  battingHand: BattingHand;
  bowlingStyle: BowlingStyle;
  jerseyNo: number | null;
  isGuest: boolean;
  archived: boolean;
  seedKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TournamentDoc {
  _id: string;
  name: string;
  venue: string | null;
  startDate: string | null;
  status: TournamentStatus;
  rules: MatchRules;
  points: PointsRules;
  teamIds: string[];
  groups: { name: string; teamIds: string[] }[];
  nextMatchNo: number;
  createdBy: string;
  seedKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MatchDoc extends MatchState {
  _id: string;
  tournamentId: string | null;
  matchNo: number | null;
  stage: string;
  round: number;
  groupName: string | null;
  scheduledAt: Date | null;
  venue: string | null;
  appliedEventIds: string[];
  lastScorer: { userId: string; username: string; at: Date } | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export type PublicSettingsDoc = { _id: "public"; pollMs: number; sMaxAge: number; swr: number; updatedAt: Date; updatedBy: string };
export type SeedSettingsDoc = { _id: "seed"; doneAt: Date; seedVersion: number };
export type SettingsDoc = PublicSettingsDoc | SeedSettingsDoc;
