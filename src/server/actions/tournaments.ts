"use server";

import { z } from "zod";
import type { ActionResult } from "@/contracts/actions";
import type { GroupInput, Tournament, TournamentInput, TournamentPatch } from "@/contracts/models";
import { createTournament, deleteTournament, setGroups, setTournamentTeams, updateTournament } from "@/server/services/tournaments";
import { GroupSchema, Id, TournamentInputSchema, TournamentPatchSchema } from "@/server/validation";
import { adminAction } from "./_run";

export async function createTournamentAction(input: TournamentInput): Promise<ActionResult<{ id: string }>> {
  return adminAction(async (by) => createTournament(TournamentInputSchema.parse(input), by));
}

/** A rules change also updates the rules of this tournament's scheduled matches. */
export async function updateTournamentAction(id: string, patch: TournamentPatch): Promise<ActionResult<Tournament>> {
  return adminAction(async () => updateTournament(Id.parse(id), TournamentPatchSchema.parse(patch)));
}

/** Only while no match has started; also deletes its scheduled matches. */
export async function deleteTournamentAction(id: string): Promise<ActionResult<null>> {
  return adminAction(async () => {
    await deleteTournament(Id.parse(id));
    return null;
  });
}

export async function setTournamentTeamsAction(id: string, teamIds: string[]): Promise<ActionResult<Tournament>> {
  return adminAction(async () => setTournamentTeams(Id.parse(id), z.array(Id).max(64).parse(teamIds)));
}

export async function setGroupsAction(id: string, groups: GroupInput[]): Promise<ActionResult<Tournament>> {
  return adminAction(async () => setGroups(Id.parse(id), z.array(GroupSchema).max(16).parse(groups)));
}
