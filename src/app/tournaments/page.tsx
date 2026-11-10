import { Plus, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Pill } from "@/components/ui/misc";
import { formatDate, plural } from "@/lib/utils";
import { listTournaments } from "@/server/services/tournaments";

export const metadata: Metadata = { title: "Tournaments" };

const STATUS = { draft: "Setting up", live: "In progress", completed: "Completed" } as const;

export default async function TournamentsPage() {
  const tournaments = await listTournaments();
  return (
    <>
      <PageHeader
        icon={<Trophy />}
        title="Tournaments"
        subtitle={plural(tournaments.length, "tournament")}
        actions={
          <Button asChild>
            <Link href="/tournaments/new">
              <Plus className="size-5" /> New tournament
            </Link>
          </Button>
        }
      />
      {tournaments.length === 0 ? (
        <EmptyState
          icon={<Trophy />}
          title="No tournaments yet"
          description="Pick your teams and the app builds the divisions (U15 Girls, Open, …) and draws each one."
          action={
            <Button size="lg" asChild>
              <Link href="/tournaments/new">
                <Plus className="size-5" /> Create a tournament
              </Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tournaments.map((t) => (
            <li key={t.id}>
              <Link href={`/tournaments/${t.id}`} className="group block rounded-3xl border border-border bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-primary/40">
                <div className="flex items-start gap-3">
                  <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
                    <Trophy className="size-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-bold group-hover:underline">{t.name}</h2>
                    <p className="text-sm text-muted-foreground">
                      {t.startDate ? formatDate(t.startDate) : "No date"} · {plural(t.teamCount, "team")}
                    </p>
                  </div>
                  <Pill className={t.liveCount > 0 ? "bg-accent text-white dark:text-black" : undefined}>
                    {t.liveCount > 0 ? "Live" : STATUS[t.status]}
                  </Pill>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {t.divisions.map((d) => (
                    <Pill key={d.id}>{d.name}</Pill>
                  ))}
                </div>
                {t.matchCount > 0 && (
                  <div className="mt-4">
                    <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(t.completedCount / t.matchCount) * 100}%` }} />
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {t.completedCount} of {plural(t.matchCount, "match", "matches")} played
                    </p>
                  </div>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
