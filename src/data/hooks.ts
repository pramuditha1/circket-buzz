"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";
import type { ID, Player, Team } from "@/domain/types";

/**
 * Reactive reads. Each hook re-renders automatically when the underlying
 * IndexedDB data changes (from any component or tab). `undefined` = loading.
 */

export function usePlayers(includeArchived = false): Player[] | undefined {
  return useLiveQuery(async () => {
    const all = await db.players.orderBy("name").toArray();
    return includeArchived ? all : all.filter((p) => !p.archived);
  }, [includeArchived]);
}

export function useTeams(includeArchived = false): Team[] | undefined {
  return useLiveQuery(async () => {
    const all = await db.teams.orderBy("name").toArray();
    return includeArchived ? all : all.filter((t) => !t.archived);
  }, [includeArchived]);
}

/** `null` = not found, `undefined` = loading. */
export function useTeam(id: ID | null): Team | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.teams.get(id)) ?? null) : null), [id]);
}

export function useCounts() {
  return useLiveQuery(async () => {
    const [players, teams, tournaments, matches] = await Promise.all([
      db.players.filter((p) => !p.archived).count(),
      db.teams.filter((t) => !t.archived).count(),
      db.tournaments.count(),
      db.matches.where("status").equals("completed").count(),
    ]);
    return { players, teams, tournaments, matches };
  });
}

export function useMeta<T>(key: string): T | undefined {
  return useLiveQuery(async () => (await db.meta.get(key))?.value as T | undefined, [key]);
}

/** playerId → teams the player is in (for "also plays for" hints). */
export function usePlayerTeamsIndex(): Map<ID, Team[]> | undefined {
  return useLiveQuery(async () => {
    const teams = await db.teams.filter((t) => !t.archived).toArray();
    const map = new Map<ID, Team[]>();
    for (const t of teams) {
      for (const pid of t.playerIds) {
        const list = map.get(pid) ?? [];
        list.push(t);
        map.set(pid, list);
      }
    }
    return map;
  });
}
