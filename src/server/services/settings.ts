import type { LiveSpeed, RuntimeSettings } from "@/contracts/models";
import { cols } from "@/db/collections";
import type { PublicSettingsDoc } from "@/db/types";
import type { AdminUser } from "@/server/auth-core";

export const NORMAL_SPEED: RuntimeSettings = { pollMs: 3000, sMaxAge: 2, swr: 10 };
export const SAVER_SPEED: RuntimeSettings = { pollMs: 10000, sMaxAge: 5, swr: 30 };
const TTL_MS = 30_000;

let cache: { at: number; p: Promise<RuntimeSettings> } | null = null;

/** Live-update speed for guests (30 s in-process cache). Missing doc = normal. */
export function getRuntimeSettings(): Promise<RuntimeSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.p;
  const p = (async () => {
    const { settings } = await cols();
    const d = (await settings.findOne({ _id: "public" })) as PublicSettingsDoc | null;
    if (!d) return NORMAL_SPEED;
    return { pollMs: d.pollMs, sMaxAge: d.sMaxAge, swr: d.swr };
  })();
  cache = { at: Date.now(), p };
  p.catch(() => {
    if (cache?.p === p) cache = null;
  });
  return p;
}

export async function getLiveSpeed(): Promise<LiveSpeed> {
  const s = await getRuntimeSettings();
  return s.pollMs >= SAVER_SPEED.pollMs ? "saver" : "normal";
}

export async function setLiveSpeed(speed: LiveSpeed, by: AdminUser): Promise<void> {
  const v = speed === "saver" ? SAVER_SPEED : NORMAL_SPEED;
  const { settings } = await cols();
  await settings.updateOne(
    { _id: "public" },
    { $set: { pollMs: v.pollMs, sMaxAge: v.sMaxAge, swr: v.swr, updatedAt: new Date(), updatedBy: by.userId } },
    { upsert: true },
  );
  cache = null;
}

/** Settings page: is the database reachable, and how fast? */
export async function pingDb(): Promise<{ ok: boolean; ms: number }> {
  const t = Date.now();
  try {
    const { settings } = await cols();
    await settings.findOne({ _id: "public" }, { projection: { _id: 1 } });
    return { ok: true, ms: Date.now() - t };
  } catch {
    return { ok: false, ms: Date.now() - t };
  }
}
