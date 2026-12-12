/**
 * Scoring write protocol (§6.2). The event union and the match state live in the pure engine
 * (`src/domain/match-engine.ts`); this file re-exports them and adds the HTTP shapes of
 * `POST /api/admin/match/[id]/events` and `GET /api/admin/match/[id]`.
 */
import type { MatchState, ScoringEvent } from "@/domain/match-engine";

export type {
  BallRecord,
  InningsState,
  LiveView,
  MatchSide,
  MatchState,
  ResultSnapshot,
  Retirement,
  ScoringEvent,
  SideSource,
} from "@/domain/match-engine";

/** 1..50 events; events[i].seq === baseVersion + i. */
export interface EventsRequest {
  baseVersion: number;
  events: ScoringEvent[];
}

export type EventsResponse =
  // 200
  | { ok: true; version: number; applied: string[]; duplicate?: boolean; warnings?: string[] }
  // 409: the match moved on (another phone scored) — show `match`, drop pending
  | { ok: false; code: "conflict"; error: string; version: number; match: ScorerMatch }
  // 422: event `rejectedEventId` was refused; events before it (in `applied`) were saved
  | { ok: false; code: "invalid"; error: string; rejectedEventId: string; applied: string[]; version: number; match: ScorerMatch }
  // 401 / 404 / 400 (403 "forbidden" when the Origin check fails)
  | { ok: false; code: "unauthorized" | "not-found" | "bad-request" | "forbidden"; error: string };

export interface ScorerMatch extends MatchState {
  id: string;
  tournament: { id: string; name: string } | null;
  matchNo: number | null;
  stage: string;
  groupName: string | null;
  venue: string | null;
  scheduledAt: string | null;
  /** teamId → full team list, for XI / substitutes pickers and addPlayer. */
  squads: Record<string, { id: string; name: string }[]>;
  /** Who saved the last change, for "Last saved … by …" (R-SYNC-07). */
  lastScorer: { username: string; at: string } | null;
  updatedAt: string;
  /** A tournament knockout (not counted in any points table). */
  isKnockout: boolean;
  /**
   * A tie may be settled by super over / decision: knockouts and friendlies. false for league /
   * group matches, where a tie stays a tie (R-RES-03) and the server refuses `decideTie`.
   */
  canDecideTie: boolean;
}
