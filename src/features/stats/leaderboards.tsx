import { Crown, Flame, Hand, Medal, Sparkles, Target, TrendingUp, Zap } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BallIcon, BatIcon } from "@/components/cricket-icons";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { EmptyState } from "@/components/ui/misc";
import type { LeaderboardEntry, LeaderboardKey } from "@/domain/stats";
import { cn } from "@/lib/utils";

export interface LeaderboardsData {
  boards: { key: LeaderboardKey; title: string; unit: string; entries: LeaderboardEntry[] }[];
  players: Record<string, { id: string; name: string }>;
  playerTeam: Record<string, { name: string; colour: string; icon: string; shortName: string }>;
  matchCount: number;
}

const ICONS: Record<LeaderboardKey, ReactNode> = {
  runs: <BatIcon />,
  highest: <Crown />,
  wickets: <BallIcon />,
  bestBowling: <Flame />,
  fielding: <Hand />,
  sixes: <Zap />,
  strikeRate: <TrendingUp />,
  economy: <Target />,
};

const TONES: Record<LeaderboardKey, string> = {
  runs: "from-green-600 to-emerald-800",
  highest: "from-amber-500 to-orange-700",
  wickets: "from-red-600 to-rose-800",
  bestBowling: "from-fuchsia-600 to-purple-800",
  fielding: "from-sky-600 to-blue-800",
  sixes: "from-yellow-500 to-amber-700",
  strikeRate: "from-teal-600 to-cyan-800",
  economy: "from-indigo-600 to-violet-800",
};

/** Leaderboard cards: the leader big at the top, the chasing pack below. */
export function Leaderboards({ data, emptyText, keys }: { data: LeaderboardsData; emptyText?: string; keys?: LeaderboardKey[] }) {
  const boards = data.boards.filter((b) => !keys || keys.includes(b.key));
  if (boards.every((b) => b.entries.length === 0)) {
    return <EmptyState icon={<Sparkles />} title="No stats yet" description={emptyText ?? "Score a match and the leaderboards fill in automatically."} />;
  }
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {boards.map((b) => {
        const [top, ...rest] = b.entries;
        return (
          <section key={b.key} aria-labelledby={`lb-${b.key}`} className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
            <div className={cn("relative bg-gradient-to-br p-4 text-white", TONES[b.key])}>
              <div className="flex items-center gap-2 text-sm font-semibold text-white/90 [&_svg]:size-5">
                {ICONS[b.key]}
                <h3 id={`lb-${b.key}`}>{b.title}</h3>
              </div>
              {top ? (
                <Link href={`/players/${top.playerId}`} className="mt-3 flex items-center gap-3">
                  <PlayerAvatar id={top.playerId} name={data.players[top.playerId]?.name ?? "?"} size="lg" className="[&>span]:ring-white/40" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold">{data.players[top.playerId]?.name}</span>
                    <span className="block truncate text-xs text-white/80">{data.playerTeam[top.playerId]?.name ?? ""}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-3xl font-extrabold tabular-nums">{top.display}</span>
                    <span className="block text-[11px] text-white/80">{b.unit}</span>
                  </span>
                </Link>
              ) : (
                <p className="mt-3 text-sm text-white/80">No one yet</p>
              )}
              {top && <Medal className="absolute top-3 right-3 size-5 text-white/60" aria-hidden />}
            </div>
            {rest.length > 0 && (
              <ol className="divide-y divide-border">
                {rest.map((e, i) => {
                  const team = data.playerTeam[e.playerId];
                  return (
                    <li key={e.playerId}>
                      <Link href={`/players/${e.playerId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-muted">
                        <span className="w-4 text-sm font-semibold text-muted-foreground">{i + 2}</span>
                        <span className="min-w-0 flex-1 truncate font-medium">{data.players[e.playerId]?.name}</span>
                        {team && <TeamBadge colour={team.colour} icon={team.icon} size="xs" label={team.name} />}
                        <span className="w-12 text-right font-bold tabular-nums">{e.display}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}
