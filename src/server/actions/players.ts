"use server";

import type { ActionResult } from "@/contracts/actions";
import type { Player, PlayerInput, PlayerPatch } from "@/contracts/models";
import { createPlayer, removePlayer, updatePlayer } from "@/server/services/players";
import { Id, PlayerInputSchema, PlayerPatchSchema } from "@/server/validation";
import { adminAction } from "./_run";

export async function createPlayerAction(input: PlayerInput): Promise<ActionResult<Player>> {
  return adminAction(async () => createPlayer(PlayerInputSchema.parse(input)));
}

/** A rename also updates the name shown in every match that player is in. */
export async function updatePlayerAction(id: string, patch: PlayerPatch): Promise<ActionResult<Player>> {
  return adminAction(async () => updatePlayer(Id.parse(id), PlayerPatchSchema.parse(patch)));
}

/** "deleted" when the player never played; "archived" otherwise. */
export async function removePlayerAction(id: string): Promise<ActionResult<"deleted" | "archived">> {
  return adminAction(async () => removePlayer(Id.parse(id)));
}
