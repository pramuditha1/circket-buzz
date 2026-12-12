"use server";

import { z } from "zod";
import type { ActionResult } from "@/contracts/actions";
import type { Player, Team, TeamInput, TeamPatch } from "@/contracts/models";
import { PLAYER_ROLES, type PlayerRole } from "@/domain/types";
import { parseNameList } from "@/server/services/players";
import {
  addPlayerToTeam,
  createPlayersInTeam,
  createTeam,
  removePlayerFromTeam,
  removeTeam,
  reorderTeam,
  toggleCaptain,
  toggleKeeper,
  updateTeam,
} from "@/server/services/teams";
import { Id, TeamInputSchema, TeamPatchSchema } from "@/server/validation";
import { adminAction } from "./_run";

export async function createTeamAction(input: TeamInput): Promise<ActionResult<Team>> {
  return adminAction(async () => createTeam(TeamInputSchema.parse(input)));
}

export async function updateTeamAction(id: string, patch: TeamPatch): Promise<ActionResult<Team>> {
  return adminAction(async () => updateTeam(Id.parse(id), TeamPatchSchema.parse(patch)));
}

/** "deleted" when never used; "archived" when any tournament or match references it. */
export async function removeTeamAction(id: string): Promise<ActionResult<"deleted" | "archived">> {
  return adminAction(async () => removeTeam(Id.parse(id)));
}

export async function toggleCaptainAction(teamId: string, playerId: string): Promise<ActionResult<Team>> {
  return adminAction(async () => toggleCaptain(Id.parse(teamId), Id.parse(playerId)));
}

export async function toggleKeeperAction(teamId: string, playerId: string): Promise<ActionResult<Team>> {
  return adminAction(async () => toggleKeeper(Id.parse(teamId), Id.parse(playerId)));
}

/** `names`: an array, or pasted text (one per line or comma separated). */
export async function createPlayersInTeamAction(
  teamId: string,
  names: string[] | string,
  opts: { role?: PlayerRole } = {},
): Promise<ActionResult<Player[]>> {
  return adminAction(async () => {
    const list = typeof names === "string" ? parseNameList(names) : z.array(z.string().max(80)).max(50).parse(names);
    const role = z.enum(PLAYER_ROLES).optional().parse(opts?.role);
    return createPlayersInTeam(Id.parse(teamId), list, { role });
  });
}

/**
 * Put an existing player in this team. If the player is in another team the result is
 * `{ok:false, code:"conflict"}` unless `move` is true ("Move from <team>").
 */
export async function addPlayerToTeamAction(teamId: string, playerId: string, move?: boolean): Promise<ActionResult<{ movedFrom: string | null }>> {
  return adminAction(async () => addPlayerToTeam(Id.parse(teamId), Id.parse(playerId), { move: move === true }));
}

export async function removePlayerFromTeamAction(teamId: string, playerId: string): Promise<ActionResult<null>> {
  return adminAction(async () => {
    await removePlayerFromTeam(Id.parse(teamId), Id.parse(playerId));
    return null;
  });
}

export async function reorderTeamAction(teamId: string, playerIds: string[]): Promise<ActionResult<null>> {
  return adminAction(async () => {
    await reorderTeam(Id.parse(teamId), z.array(Id).max(100).parse(playerIds));
    return null;
  });
}
