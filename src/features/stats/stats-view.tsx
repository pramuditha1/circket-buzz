"use client";

import type { PublicStats } from "@/contracts/public";
import { usePoll } from "@/lib/use-poll";
import { Leaderboards } from "./leaderboards";

/** Overall leaderboards (all leagues), refreshed every 30 s while visible. */
export function StatsView({ initial }: { initial: PublicStats }) {
  const { data } = usePoll<PublicStats>("/api/public/stats", { initial, intervalMs: 30000 });
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-1 text-2xl font-extrabold tracking-tight">Stats</h1>
      <p className="mb-4 text-muted-foreground">Top players across all leagues.</p>
      <Leaderboards stats={data} />
    </div>
  );
}
