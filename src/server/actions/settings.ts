"use server";

import { z } from "zod";
import type { ActionResult } from "@/contracts/actions";
import type { LiveSpeed } from "@/contracts/models";
import { setLiveSpeed } from "@/server/services/settings";
import { adminAction } from "./_run";

/** "saver" slows every guest's polling to 10 s (Atlas under pressure); "normal" = 3 s. */
export async function setLiveSpeedAction(speed: LiveSpeed): Promise<ActionResult<null>> {
  return adminAction(async (by) => {
    await setLiveSpeed(z.enum(["normal", "saver"]).parse(speed), by);
    return null;
  });
}
