"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PlayerAvatar } from "@/components/player-avatar";
import type { PublicPlayerListItem } from "@/contracts/public";
import { TeamLogo } from "@/features/public/ui/team-logo";

/** All players grouped by team, with a quick name filter. */
export function PlayersView({ players }: { players: PublicPlayerListItem[] }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle ? players.filter((p) => p.name.toLowerCase().includes(needle)) : players;
    const map = new Map<string, { team: PublicPlayerListItem["team"]; items: PublicPlayerListItem[] }>();
    for (const p of list) {
      const key = p.teamId ?? "none";
      if (!map.has(key)) map.set(key, { team: p.team, items: [] });
      map.get(key)!.items.push(p);
    }
    return [...map.values()].sort((a, b) => (a.team?.name ?? "~").localeCompare(b.team?.name ?? "~"));
  }, [players, q]);

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">Players</h1>
      <label className="relative mb-5 block">
        <span className="sr-only">Find a player</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a player"
          className="h-12 w-full rounded-2xl border border-border bg-surface pr-4 pl-12 text-base focus:border-primary focus:outline-none"
        />
      </label>
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.team?.id ?? "none"}>
            <h2 className="mb-2 flex items-center gap-2 text-base font-bold">
              <TeamLogo team={g.team} size="xs" />
              {g.team?.name ?? "No team"}
            </h2>
            <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
              {g.items.map((p) => (
                <li key={p.id}>
                  <Link href={`/players/${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
                    <PlayerAvatar id={p.id} name={p.name} size="sm" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="text-center text-muted-foreground">No player found.</p>}
      </div>
    </div>
  );
}
