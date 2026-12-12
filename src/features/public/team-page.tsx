import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { PlayerAvatar } from "@/components/player-avatar";
import type { PublicTeamPage } from "@/contracts/public";
import { SectionTitle } from "@/features/public/ui/bits";
import { isLiveStatus } from "@/features/public/ui/format";
import { MatchCardView } from "@/features/public/ui/match-card";
import { TeamLogo } from "@/features/public/ui/team-logo";

/** Team page: poster hero, squad (captain / keeper marks), this team's matches. */
export function TeamPage({ data }: { data: PublicTeamPage }) {
  const { team, players, matches } = data;
  const sorted = [...matches].sort((a, b) => Number(isLiveStatus(b.status)) - Number(isLiveStatus(a.status)));
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <Link href="/teams" className="-ml-2 inline-flex min-h-12 items-center gap-1 rounded-xl px-2 text-sm font-medium text-muted-foreground">
        <ChevronLeft className="size-4" aria-hidden /> All teams
      </Link>
      {team.posterUrl ? (
        <figure className="-mt-4 overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- static team poster */}
          <img src={team.posterUrl} alt={`${team.name} team poster`} className="aspect-[4/3] w-full object-cover" />
          <figcaption className="flex items-center gap-3 p-4">
            <TeamLogo team={team} size="md" />
            <h1 className="text-2xl font-extrabold tracking-tight">{team.name}</h1>
          </figcaption>
        </figure>
      ) : (
        <header className="-mt-4 flex items-center gap-4">
          <TeamLogo team={team} size="lg" />
          <h1 className="text-2xl font-extrabold tracking-tight">{team.name}</h1>
        </header>
      )}

      <section aria-label="Squad">
        <SectionTitle aside={<span className="text-sm text-muted-foreground">{players.length} players</span>}>Squad</SectionTitle>
        <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
          {players.map((p) => {
            const captain = team.captainId === p.id;
            const keeper = team.keeperId === p.id;
            return (
              <li key={p.id}>
                <Link href={`/players/${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <PlayerAvatar id={p.id} name={p.name} size="sm" captain={captain} keeper={keeper} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  {captain && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Captain</span>}
                  {keeper && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900">Keeper</span>}
                  {p.isGuest && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted-foreground">Guest</span>}
                </Link>
              </li>
            );
          })}
          {players.length === 0 && <li className="p-4 text-muted-foreground">No players yet.</li>}
        </ul>
      </section>

      <section aria-label="Matches">
        <SectionTitle>Matches</SectionTitle>
        {sorted.length ? (
          <div className="space-y-3">
            {sorted.map((m) => (
              <MatchCardView key={m.id} m={m} showTournament />
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">No matches yet.</p>
        )}
      </section>
    </div>
  );
}
