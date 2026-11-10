import { db } from "@/data/db";
import { buildPlayer, cleanName } from "@/data/repositories/players";
import { suggestShortName } from "@/domain/defaults";
import type { ID, Player, PlayerRole, Team } from "@/domain/types";
import { TEAM_COLOURS } from "@/lib/palette";
import { TEAM_ICON_KEYS } from "@/lib/team-icon-keys";
import { newId, nowIso } from "@/lib/utils";

export interface NewTeamInput {
  name: string;
  shortName?: string;
  colour?: string;
  icon?: string;
}

export type TeamPatch = Partial<
  Pick<Team, "name" | "shortName" | "colour" | "icon" | "playerIds" | "captainId" | "keeperId" | "archived">
>;

export function buildTeam(input: NewTeamInput, existingCount = 0): Team {
  const ts = nowIso();
  const name = cleanName(input.name);
  return {
    id: newId(),
    name,
    shortName: (input.shortName || suggestShortName(name)).toUpperCase().slice(0, 4),
    colour: input.colour ?? TEAM_COLOURS[existingCount % TEAM_COLOURS.length].key,
    icon: input.icon ?? TEAM_ICON_KEYS[existingCount % TEAM_ICON_KEYS.length],
    playerIds: [],
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
}

export async function createTeam(input: NewTeamInput): Promise<Team> {
  if (!cleanName(input.name)) throw new Error("Team name is required");
  const team = buildTeam(input, await db.teams.count());
  await db.teams.add(team);
  return team;
}

export async function updateTeam(id: ID, patch: TeamPatch): Promise<void> {
  const next: TeamPatch & { updatedAt: string } = { ...patch, updatedAt: nowIso() };
  if (next.name !== undefined) {
    next.name = cleanName(next.name);
    if (!next.name) throw new Error("Team name is required");
  }
  if (next.shortName !== undefined) next.shortName = next.shortName.toUpperCase().slice(0, 4);
  await db.teams.update(id, next);
}

async function mutateSquad(teamId: ID, fn: (team: Team) => Partial<Team>): Promise<void> {
  await db.transaction("rw", db.teams, async () => {
    const team = await db.teams.get(teamId);
    if (!team) throw new Error("Team not found");
    await db.teams.update(teamId, { ...fn(team), updatedAt: nowIso() });
  });
}

export function addToSquad(teamId: ID, playerId: ID) {
  return mutateSquad(teamId, (t) => ({
    playerIds: t.playerIds.includes(playerId) ? t.playerIds : [...t.playerIds, playerId],
  }));
}

export function removeFromSquad(teamId: ID, playerId: ID) {
  return mutateSquad(teamId, (t) => ({
    playerIds: t.playerIds.filter((p) => p !== playerId),
    captainId: t.captainId === playerId ? undefined : t.captainId,
    keeperId: t.keeperId === playerId ? undefined : t.keeperId,
  }));
}

/** Toggle captain: tapping the current captain clears it. */
export function toggleCaptain(teamId: ID, playerId: ID) {
  return mutateSquad(teamId, (t) => ({
    captainId: t.captainId === playerId ? undefined : playerId,
  }));
}

/** Toggle wicket-keeper: tapping the current keeper clears it. */
export function toggleKeeper(teamId: ID, playerId: ID) {
  return mutateSquad(teamId, (t) => ({
    keeperId: t.keeperId === playerId ? undefined : playerId,
  }));
}

/** Create new players straight into a team's squad (inline quick-add / bulk paste). */
export async function createPlayersInSquad(
  teamId: ID,
  names: string[],
  role?: PlayerRole,
): Promise<Player[]> {
  const players = names.filter((n) => cleanName(n)).map((name) => buildPlayer({ name, role }));
  await db.transaction("rw", db.players, db.teams, async () => {
    const team = await db.teams.get(teamId);
    if (!team) throw new Error("Team not found");
    await db.players.bulkAdd(players);
    await db.teams.update(teamId, {
      playerIds: [...team.playerIds, ...players.map((p) => p.id)],
      updatedAt: nowIso(),
    });
  });
  return players;
}

export async function isTeamUsed(id: ID): Promise<boolean> {
  const [inTournament, inMatch] = await Promise.all([
    db.tournaments.filter((t) => t.teamIds.includes(id)).count(),
    db.matches.filter((m) => m.teamAId === id || m.teamBId === id).count(),
  ]);
  return inTournament + inMatch > 0;
}

/** Teams used in a tournament or match are archived; unused teams are deleted (players are kept). */
export async function removeTeam(id: ID): Promise<"deleted" | "archived"> {
  return db.transaction("rw", db.teams, db.tournaments, db.matches, async () => {
    if (await isTeamUsed(id)) {
      await db.teams.update(id, { archived: true, updatedAt: nowIso() });
      return "archived" as const;
    }
    await db.teams.delete(id);
    return "deleted" as const;
  });
}
