"use client";

import { Crown, Flame, Hand, Sparkles, Target, TrendingUp, Zap } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BallIcon, BatIcon } from "@/components/cricket-icons";
import { PlayerAvatar } from "@/components/player-avatar";
import type { PublicStats } from "@/contracts/public";
import type { LeaderboardKey } from "@/domain/stats";
import { MIN_BALLS_FOR_ECONOMY, MIN_BALLS_FOR_STRIKE_RATE } from "@/domain/stats";
import { cn } from "@/lib/utils";

const ICONS: Record<LeaderboardKey, ReactNode> = {
  runs: <BatIcon />,
  highest: <Crown />,
  wickets: <BallIcon />,
  bestBowling: <Flame />,
  fielding: <Hand />,
  sixes: <Zap />,
  fours: <Sparkles />,
  strikeRate: <TrendingUp />,
  economy: <Target />,
};

const NOTES: Partial<Record<LeaderboardKey, string>> = {
  strikeRate: `Runs per 100 balls. At least ${MIN_BALLS_FOR_STRIKE_RATE} balls faced.`,
  economy: `Runs given per over. At least ${MIN_BALLS_FOR_ECONOMY} balls bowled.`,
};

/** Simple leaderboard lists: rank, player, team, value. Top 5 per board. */
export function Leaderboards({ stats, limit = 5, className }: { stats: Pick<PublicStats, "boards">; limit?: number; className?: string }) {
  const boards = stats.boards.filter((b) => b.entries.length > 0);
  if (boards.length === 0) {
    return (
      <p className={cn("rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground", className)}>
        Stats appear after the first ball is bowled.
      </p>
    );
  }
  return (
    <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", className)}>
      {boards.map((b) => (
        <section key={b.key} aria-labelledby={`lb-${b.key}`} className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
          <header className="flex items-center gap-2 border-b border-border bg-surface-muted/60 px-4 py-3 [&_svg]:size-5 [&_svg]:text-primary">
            {ICONS[b.key] ?? <Sparkles />}
            <h3 id={`lb-${b.key}`} className="font-bold">
              {b.title}
            </h3>
          </header>
          <ol className="divide-y divide-border">
            {b.entries.slice(0, limit).map((e, i) => (
              <li key={e.playerId}>
                <Link href={`/players/${e.playerId}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <span className={cn("w-5 text-center text-sm font-bold tabular-nums", i === 0 ? "text-primary" : "text-muted-foreground")}>{i + 1}</span>
                  <PlayerAvatar id={e.playerId} name={e.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{e.name}</span>
                    {(e.teamName || e.detail) && (
                      <span className="block truncate text-xs text-muted-foreground">{[e.teamName, e.detail].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                  <span className="text-right text-lg font-extrabold tabular-nums">
                    {e.display}
                    {b.unit && i === 0 && <span className="ml-1 text-xs font-medium text-muted-foreground">{b.unit}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          {NOTES[b.key] && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{NOTES[b.key]}</p>}
        </section>
      ))}
    </div>
  );
}
