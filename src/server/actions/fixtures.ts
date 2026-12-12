"use server";

import { z } from "zod";
import type { ActionResult } from "@/contracts/actions";
import type { FixtureInput, FriendlyInput, SlotSyncResult } from "@/contracts/models";
import {
  addFixture,
  createFriendly,
  createGroupMatches,
  deleteFixture,
  deleteFriendly,
  updateFixture,
} from "@/server/services/fixtures";
import { FixtureInputSchema, FixturePatchSchema, FriendlyInputSchema, Id } from "@/server/validation";
import { adminAction } from "./_run";

export async function addFixtureAction(tournamentId: string, input: FixtureInput): Promise<ActionResult<{ id: string; matchNo: number } & SlotSyncResult>> {
  return adminAction(async (by) => addFixture(Id.parse(tournamentId), FixtureInputSchema.parse(input), by));
}

/** Scheduled matches only. */
export async function updateFixtureAction(matchId: string, patch: Partial<FixtureInput>): Promise<ActionResult<SlotSyncResult>> {
  return adminAction(async (by) => updateFixture(Id.parse(matchId), FixturePatchSchema.parse(patch), by));
}

/** Scheduled matches only; refused while another match takes "Winner/Loser of" it. */
export async function deleteFixtureAction(matchId: string): Promise<ActionResult<SlotSyncResult>> {
  return adminAction(async (by) => deleteFixture(Id.parse(matchId), by));
}

/** Round robin inside a group; pairs that already have a match are skipped. */
export async function createGroupMatchesAction(
  tournamentId: string,
  groupName: string,
  opts: { double?: boolean } = {},
): Promise<ActionResult<{ created: number; skipped: number }>> {
  return adminAction(async (by) =>
    createGroupMatches(Id.parse(tournamentId), z.string().trim().min(1).max(20).parse(groupName), { double: opts?.double === true }, by),
  );
}

export async function createFriendlyAction(input: FriendlyInput): Promise<ActionResult<{ id: string }>> {
  return adminAction(async (by) => createFriendly(FriendlyInputSchema.parse(input), by));
}

/** Friendlies only (any state, e.g. a test match). */
export async function deleteFriendlyAction(matchId: string): Promise<ActionResult<null>> {
  return adminAction(async (by) => {
    await deleteFriendly(Id.parse(matchId), by);
    return null;
  });
}
