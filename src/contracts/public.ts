/**
 * Guest (public, read-only) JSON shapes. Returned by `/api/public/*` and by the loaders in
 * `src/server/public/loaders.ts` (Server Components call the loaders directly for first paint).
 * No raw balls, no event ids, nothing secret. Owned by Dev A; additive changes only.
 */
import type { BatterCard, BowlerCard, FallOfWicket } from "@/domain/scoring";
import type { LeaderboardEntry, LeaderboardKey, PlayerStats, TableRow } from "@/domain/stats";
import type {
  Extras,
  InningsEndReason,
  MatchResult,
  MatchRules,
  MatchStatus,
  PointsRules,
  TossDecision,
  TournamentStatus,
} from "@/domain/types";
import type { Player } from "./models";

export interface PublicTeamRef {
  id: string;
  name: string;
  shortName: string;
  colour: string;
  icon: string;
  logoUrl: string | null;
  posterUrl: string | null;
}

export interface PublicSide {
  teamId: string | null;
  /** Team name, or "Winner of Match 3" / "TBD" while unresolved. */
  label: string;
  team: PublicTeamRef | null;
  from: { matchNo: number; take: "winner" | "loser" } | null;
}

export interface PublicBatter extends BatterCard {
  name: string;
  /** dismissalText(), e.g. "c Kasun b Gayan", "not out", "retired hurt". */
  howOut: string;
}

export interface PublicBowler extends BowlerCard {
  name: string;
  /** "2.3" */
  overs: string;
}

export interface PublicInnings {
  number: number;
  battingTeamId: string;
  bowlingTeamId: string;
  status: "live" | "completed";
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  oversLimit: number | null;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  runRate: number;
  requiredRate: number | null;
  extras: Extras & { total: number };
  batting: PublicBatter[];
  bowling: PublicBowler[];
  fallOfWickets: (FallOfWicket & { name: string; overs: string })[];
  partnership: { runs: number; balls: number };
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  /** ballLabel() of the over in progress. */
  thisOver: string[];
  /** ballLabel() of the last 12 deliveries, oldest first. */
  recent: string[];
  freeHitNext: boolean;
  endReason: InningsEndReason | null;
}

export interface PublicMatch {
  id: string;
  version: number;
  updatedAt: string;
  pollMs: number;
  tournament: { id: string; name: string } | null;
  matchNo: number | null;
  stage: string;
  round: number;
  groupName: string | null;
  sides: [PublicSide, PublicSide];
  status: MatchStatus;
  result: MatchResult | null;
  toss: { winnerTeamId: string; decision: TossDecision } | null;
  rules: MatchRules;
  scheduledAt: string | null;
  venue: string | null;
  innings: PublicInnings[];
  playerOfMatch: { id: string; name: string } | null;
  /** Playing lists (teamId → players), for the scorecard's "Did not bat". */
  playingXi: Record<string, { id: string; name: string }[]>;
}

export interface PublicMatchCard {
  id: string;
  version: number;
  matchNo: number | null;
  stage: string;
  round: number;
  groupName: string | null;
  sides: [PublicSide, PublicSide];
  status: MatchStatus;
  result: MatchResult | null;
  scheduledAt: string | null;
  venue: string | null;
  scores: { teamId: string; runs: number; wickets: number; overs: string }[];
  tournament: { id: string; name: string } | null;
}

export interface PublicTournament {
  id: string;
  /** Changes whenever the tournament or any of its matches changes. */
  version: string;
  pollMs: number;
  name: string;
  status: TournamentStatus;
  venue: string | null;
  startDate: string | null;
  rules: MatchRules;
  points: PointsRules;
  teams: PublicTeamRef[];
  groups: { name: string; teamIds: string[] }[];
  /** Sorted by matchNo (bracket input). */
  matches: PublicMatchCard[];
  /** One per group; a single one with groupName null when there are no groups. */
  tables: { groupName: string | null; rows: TableRow[] }[];
}

export interface PublicLive {
  version: string;
  pollMs: number;
  live: PublicMatchCard[];
  upcoming: PublicMatchCard[];
  recent: PublicMatchCard[];
}

export interface PublicStats {
  version: string;
  pollMs: number;
  boards: {
    key: LeaderboardKey;
    title: string;
    unit: string;
    entries: (LeaderboardEntry & { name: string; teamName: string | null })[];
  }[];
}

export interface PublicTeamSummary extends PublicTeamRef {
  playerCount: number;
  captainId: string | null;
}

export interface PublicTeamPage {
  team: PublicTeamRef & { captainId: string | null; keeperId: string | null };
  players: Player[];
  matches: PublicMatchCard[];
}

export interface PublicPlayerListItem {
  id: string;
  name: string;
  teamId: string | null;
  team: PublicTeamRef | null;
}

export interface PublicPlayerPage {
  player: Player;
  team: PublicTeamRef | null;
  stats: PlayerStats;
  matches: PublicMatchCard[];
}
