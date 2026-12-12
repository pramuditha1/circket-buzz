import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { PlayerAvatar } from "@/components/player-avatar";
import type { PublicPlayerPage } from "@/contracts/public";
import { economy, oversText, strikeRate } from "@/domain/scoring";
import { battingAverage, fmt } from "@/domain/stats";
import { SectionTitle } from "@/features/public/ui/bits";
import { MatchCardView } from "@/features/public/ui/match-card";
import { TeamLogo } from "@/features/public/ui/team-logo";

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl bg-surface-muted px-3 py-2.5">
      <dd className="text-xl font-extrabold tabular-nums">{value}</dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  );
}

/** One player's runs, wickets and matches, in plain words. */
export function PlayerProfile({ data }: { data: PublicPlayerPage }) {
  const { player, team, stats, matches } = data;
  const b = stats.batting;
  const w = stats.bowling;
  const f = stats.fielding;
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <Link href={team ? `/teams/${team.id}` : "/players"} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-medium text-muted-foreground">
        <ChevronLeft className="size-4" aria-hidden /> {team?.name ?? "Players"}
      </Link>
      <header className="-mt-4 flex items-center gap-4">
        <PlayerAvatar id={player.id} name={player.name} size="lg" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-extrabold tracking-tight">{player.name}</h1>
          {team && (
            <p className="mt-1 flex items-center gap-2 text-muted-foreground">
              <TeamLogo team={team} size="xs" /> {team.name}
            </p>
          )}
        </div>
      </header>

      {stats.matches === 0 ? (
        <p className="rounded-3xl border-2 border-dashed border-border p-6 text-center text-muted-foreground">No matches played yet.</p>
      ) : (
        <>
          <section aria-label="Batting" className="rounded-3xl border border-border bg-surface p-4 shadow-card">
            <SectionTitle>Batting</SectionTitle>
            <dl className="grid grid-cols-3 gap-2">
              <Stat label="Matches" value={stats.matches} />
              <Stat label="Runs" value={b.runs} />
              <Stat label="Best" value={`${b.highest}${b.highestNotOut ? "*" : ""}`} />
              <Stat label="Balls" value={b.balls} />
              <Stat label="Strike rate" value={fmt(strikeRate(b.runs, b.balls), 1)} />
              <Stat label="Average" value={fmt(battingAverage(b), 1)} />
              <Stat label="Fours" value={b.fours} />
              <Stat label="Sixes" value={b.sixes} />
              <Stat label="Not out" value={b.notOuts} />
            </dl>
          </section>
          <section aria-label="Bowling" className="rounded-3xl border border-border bg-surface p-4 shadow-card">
            <SectionTitle>Bowling and fielding</SectionTitle>
            <dl className="grid grid-cols-3 gap-2">
              <Stat label="Wickets" value={w.wickets} />
              <Stat label="Best" value={w.best ? `${w.best.wickets}/${w.best.runs}` : "–"} />
              <Stat label="Overs" value={oversText(w.legalBalls)} />
              <Stat label="Runs given" value={w.runs} />
              <Stat label="Economy" value={fmt(economy(w.runs, w.legalBalls), 2)} />
              <Stat label="Catches" value={f.catches} />
              <Stat label="Run outs" value={f.runOuts} />
              <Stat label="Stumpings" value={f.stumpings} />
            </dl>
          </section>
        </>
      )}

      {matches.length > 0 && (
        <section aria-label="Matches">
          <SectionTitle>Matches</SectionTitle>
          <div className="space-y-3">
            {matches.map((m) => (
              <MatchCardView key={m.id} m={m} showTournament />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
