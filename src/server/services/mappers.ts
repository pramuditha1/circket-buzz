/** Doc → client-safe view mappers. */
import type { FixtureView, Player, Team, Tournament } from "@/contracts/models";
import type { MatchDoc, PlayerDoc, TeamDoc, TournamentDoc } from "@/db/types";
import { DEFAULT_POINTS } from "@/domain/defaults";

export function toTeam(d: TeamDoc, playerIds: string[] = []): Team {
  return {
    id: d._id,
    name: d.name,
    shortName: d.shortName,
    colour: d.colour,
    icon: d.icon,
    logoUrl: d.logoUrl ?? null,
    posterUrl: d.posterUrl ?? null,
    captainId: d.captainId ?? null,
    keeperId: d.keeperId ?? null,
    archived: !!d.archived,
    playerIds,
  };
}

export function toPlayer(d: PlayerDoc): Player {
  return {
    id: d._id,
    name: d.name,
    teamId: d.teamId ?? null,
    position: d.position ?? 0,
    role: d.role,
    battingHand: d.battingHand,
    bowlingStyle: d.bowlingStyle,
    jerseyNo: d.jerseyNo ?? null,
    isGuest: !!d.isGuest,
    archived: !!d.archived,
  };
}

export function toTournament(d: TournamentDoc): Tournament {
  return {
    id: d._id,
    name: d.name,
    venue: d.venue ?? null,
    startDate: d.startDate ?? null,
    status: d.status,
    rules: d.rules,
    points: { ...DEFAULT_POINTS, ...d.points },
    teamIds: d.teamIds ?? [],
    groups: d.groups ?? [],
    nextMatchNo: d.nextMatchNo ?? 1,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

export function toFixture(d: MatchDoc): FixtureView {
  return {
    id: d._id,
    version: d.version,
    tournamentId: d.tournamentId,
    matchNo: d.matchNo,
    stage: d.stage,
    round: d.round,
    groupName: d.groupName,
    sideA: d.sideA,
    sideB: d.sideB,
    status: d.status,
    result: d.result,
    rules: d.rules,
    scheduledAt: d.scheduledAt ? d.scheduledAt.toISOString() : null,
    venue: d.venue,
    startedAt: d.startedAt,
    completedAt: d.completedAt,
    updatedAt: d.updatedAt.toISOString(),
    lastScorer: d.lastScorer ? { username: d.lastScorer.username, at: d.lastScorer.at.toISOString() } : null,
  };
}
