"use client";

import { ChevronRight, Radio, Trophy } from "lucide-react";
import Link from "next/link";
import type { TournamentListItem } from "@/contracts/models";
import type { PublicLive } from "@/contracts/public";
import { PollLine, SectionTitle } from "@/features/public/ui/bits";
import { formatTime, matchTitle } from "@/features/public/ui/format";
import { MatchCardView } from "@/features/public/ui/match-card";
import { usePoll } from "@/lib/use-poll";

/** Guest home: Live now → Next matches → Recent results → Leagues. Live part polls /api/public/live. */
export function HomeDashboard({
  initial,
  tournaments,
  isAdmin,
}: {
  initial: PublicLive;
  tournaments: TournamentListItem[];
  isAdmin: boolean;
}) {
  const { data, status, lastOkAt } = usePoll<PublicLive>("/api/public/live", { initial });
  const next = data.upcoming[0];
  const nextTime = next ? formatTime(next.scheduledAt) : null;

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight">SR Cricket</h1>
        <p className="text-muted-foreground">Live scores, matches and tables. No login needed.</p>
      </header>

      <section aria-labelledby="live-now">
        <SectionTitle aside={<PollLine status={status} lastOkAt={lastOkAt} />}>
          <span id="live-now" className="flex items-center gap-2">
            <Radio className="size-5 text-accent" aria-hidden /> Live now
          </span>
        </SectionTitle>
        {data.live.length ? (
          <div className="space-y-3">
            {data.live.map((m) => (
              <MatchCardView key={m.id} m={m} showTournament big />
            ))}
          </div>
        ) : (
          <p className="rounded-3xl border-2 border-dashed border-border p-6 text-center text-muted-foreground">
            No match is live right now.
            {next ? (
              <>
                {" "}
                Next: <strong className="text-foreground">{matchTitle(next)}</strong>
                {nextTime ? ` at ${nextTime}` : ""}.
              </>
            ) : (
              " Check back soon."
            )}
          </p>
        )}
      </section>

      {data.upcoming.length > 0 && (
        <section aria-label="Next matches">
          <SectionTitle>Next matches</SectionTitle>
          <div className="space-y-3">
            {data.upcoming.map((m) => (
              <MatchCardView key={m.id} m={m} showTournament />
            ))}
          </div>
        </section>
      )}

      {data.recent.length > 0 && (
        <section aria-label="Recent results">
          <SectionTitle>Recent results</SectionTitle>
          <div className="space-y-3">
            {data.recent.map((m) => (
              <MatchCardView key={m.id} m={m} showTournament />
            ))}
          </div>
        </section>
      )}

      <section aria-label="Leagues">
        <SectionTitle>Leagues</SectionTitle>
        {tournaments.length ? (
          <div className="space-y-3">
            {tournaments.map((t) => (
              <TournamentTile key={t.id} t={t} />
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">Leagues will appear here soon.</p>
        )}
      </section>

      {!isAdmin && (
        <p className="pt-4 text-center">
          <Link href="/login" className="inline-flex min-h-12 items-center px-3 text-sm text-muted-foreground underline-offset-4 hover:underline">
            Admin sign in
          </Link>
        </p>
      )}
    </div>
  );
}

export function TournamentTile({ t }: { t: TournamentListItem }) {
  return (
    <Link href={`/tournaments/${t.id}`} className="flex items-center gap-4 rounded-3xl border border-border bg-surface p-4 shadow-card transition active:scale-[0.99]">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
        <Trophy className="size-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-bold">{t.name}</span>
        <span className="block text-sm text-muted-foreground">
          {t.teamCount} teams · {t.matchCount} matches
        </span>
      </span>
      {t.liveCount > 0 && (
        <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-white dark:text-black">{t.liveCount} live</span>
      )}
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
