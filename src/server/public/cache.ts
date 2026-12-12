/**
 * Per-instance caches that keep guest polling cheap on Atlas M0 (§5.3):
 * - microCache: shares one in-flight load between concurrent requests for ~1 s.
 * - getMatchDocs: version-probe cache; re-reads a match doc only when its `version` changed.
 * - getTeamsMap: team refs, 30 s.
 */
import type { Filter, Sort } from "mongodb";
import type { PublicTeamRef } from "@/contracts/public";
import { cols } from "@/db/collections";
import type { MatchDoc } from "@/db/types";

// ─── micro cache ────────────────────────────────────────────────────────────

const micro = new Map<string, { exp: number; p: Promise<unknown> }>();

export function microCache<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = micro.get(key);
  if (hit && hit.exp > now) return hit.p as Promise<T>;
  const p = load();
  micro.set(key, { exp: now + ttlMs, p });
  // Never cache failures.
  p.catch(() => {
    if (micro.get(key)?.p === p) micro.delete(key);
  });
  if (micro.size > 500) {
    for (const [k, v] of micro) if (v.exp <= now) micro.delete(k);
  }
  return p;
}

// ─── version-probe cache of match docs ──────────────────────────────────────

const MAX_DOCS = 300;
const docs = new Map<string, MatchDoc>(); // insertion order = LRU order

/** Test hook: how many full-doc reads the cache made. */
export const matchCacheStats = { fullReads: 0, probes: 0 };

function touch(id: string, d: MatchDoc) {
  docs.delete(id);
  docs.set(id, d);
  while (docs.size > MAX_DOCS) docs.delete(docs.keys().next().value as string);
}

/** Matching docs (without appliedEventIds), in the probe's sort order. */
export async function getMatchDocs(filter: Filter<MatchDoc>, opts: { limit?: number; sort?: Sort } = {}): Promise<MatchDoc[]> {
  const { matches } = await cols();
  let cursor = matches.find(filter, { projection: { _id: 1, version: 1 } });
  if (opts.sort) cursor = cursor.sort(opts.sort);
  if (opts.limit) cursor = cursor.limit(opts.limit);
  const probe = await cursor.toArray();
  matchCacheStats.probes++;
  const stale = probe.filter((p) => docs.get(p._id)?.version !== p.version).map((p) => p._id);
  if (stale.length) {
    matchCacheStats.fullReads += stale.length;
    const fresh = await matches.find({ _id: { $in: stale } }, { projection: { appliedEventIds: 0 } }).toArray();
    for (const d of fresh) touch(d._id, d);
  }
  const out: MatchDoc[] = [];
  for (const p of probe) {
    const d = docs.get(p._id);
    if (d) out.push(d);
  }
  return out;
}

export async function getMatchDoc(id: string): Promise<MatchDoc | null> {
  const [d] = await getMatchDocs({ _id: id });
  return d ?? null;
}

export function forgetMatch(id: string): void {
  docs.delete(id);
}

// ─── teams ──────────────────────────────────────────────────────────────────

/**
 * Team refs, refreshed by a cheap probe (team count + newest `updatedAt`, ~60 B per team) at most
 * once every PROBE_MS per instance, and re-read in full only when that changes. A create, rename
 * or logo change in ANY instance shows on the next guest poll (QA B4).
 */
const PROBE_MS = 2_000;
let teamsCache: { checkedAt: number; sig: string; map: Map<string, PublicTeamRef> } | null = null;
let teamsLoad: Promise<Map<string, PublicTeamRef>> | null = null;

async function loadTeams(): Promise<Map<string, PublicTeamRef>> {
  const { teams } = await cols();
  const probe = await teams.find({}, { projection: { _id: 1, updatedAt: 1 } }).toArray();
  const times = probe.map((t) => t.updatedAt?.getTime?.() ?? 0);
  const sig = `${probe.length}:${Math.max(0, ...times)}:${times.reduce((a, b) => a + b, 0)}`;
  if (teamsCache && teamsCache.sig === sig) {
    teamsCache = { ...teamsCache, checkedAt: Date.now() };
    return teamsCache.map;
  }
  const all = await teams
    .find({}, { projection: { _id: 1, name: 1, shortName: 1, colour: 1, icon: 1, logoUrl: 1, posterUrl: 1 } })
    .toArray();
  const map = new Map<string, PublicTeamRef>(
    all.map((t) => [
      t._id,
      { id: t._id, name: t.name, shortName: t.shortName, colour: t.colour, icon: t.icon, logoUrl: t.logoUrl ?? null, posterUrl: t.posterUrl ?? null },
    ]),
  );
  teamsCache = { checkedAt: Date.now(), sig, map };
  teamsStats.fullReads++;
  return map;
}

/** Test hook. */
export const teamsStats = { fullReads: 0 };

export function getTeamsMap(): Promise<Map<string, PublicTeamRef>> {
  if (teamsCache && Date.now() - teamsCache.checkedAt < PROBE_MS) return Promise.resolve(teamsCache.map);
  if (!teamsLoad) {
    teamsLoad = loadTeams().finally(() => {
      teamsLoad = null;
    });
  }
  return teamsLoad;
}

/** Same instance: skip the wait for the next probe. */
export function forgetTeams(): void {
  if (teamsCache) teamsCache = { ...teamsCache, checkedAt: 0 };
}

/** Tests: clear everything. */
export function resetPublicCaches(): void {
  micro.clear();
  docs.clear();
  teamsCache = null;
  teamsStats.fullReads = 0;
  matchCacheStats.fullReads = 0;
  matchCacheStats.probes = 0;
}
