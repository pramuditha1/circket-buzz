import { ArrowRight, CircleDot, Shield, Swords, Trophy, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { StumpsIcon } from "@/components/cricket-icons";
import { MatchCard } from "@/components/match-card";
import { Button } from "@/components/ui/button";
import { Card, Pill } from "@/components/ui/misc";
import { Leaderboards } from "@/features/stats/leaderboards";
import { cn } from "@/lib/utils";
import type { getDashboard } from "@/server/services/dashboard";

type Data = Awaited<ReturnType<typeof getDashboard>>;

export function HomeDashboard({ data }: { data: Data }) {
  const { counts, live, upcoming, recent, board } = data;
  const fresh = counts.teams === 0;

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-green-700 via-green-800 to-emerald-950 p-6 text-white shadow-card sm:p-10">
        <PitchDecoration />
        <div className="relative max-w-xl">
          <Pill className="bg-white/15 text-white">
            <StumpsIcon /> Teams · Draws · Live scoring · Stats
          </Pill>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">Run your cricket tournament from one screen.</h1>
          <p className="mt-3 text-white/85 sm:text-lg">Register teams, make the draw, score every ball and crown the top performers.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild size="lg" className="bg-white text-green-900 hover:bg-white/90">
              <Link href={fresh ? "/teams?new=1" : "/tournaments/new"}>
                {fresh ? <Shield className="size-5" /> : <Trophy className="size-5" />}
                {fresh ? "Create your first team" : "New tournament"}
              </Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className="text-white hover:bg-white/15">
              <Link href="/matches/new">
                <Swords className="size-5" /> Quick match
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section aria-label="Overview" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile href="/teams" Icon={Shield} label="Teams" value={counts.teams} tone="green" />
        <StatTile href="/players" Icon={Users} label="Players" value={counts.players} tone="sky" />
        <StatTile href="/tournaments" Icon={Trophy} label="Tournaments" value={counts.tournaments} tone="amber" />
        <StatTile href="/matches" Icon={CircleDot} label="Matches played" value={counts.matches} tone="red" />
      </section>

      {live.length > 0 && (
        <Block title="Live now" href="/matches">
          {live.map((m) => (
            <MatchCard key={m.id} m={m} showContext />
          ))}
        </Block>
      )}

      {fresh && (
        <Card className="p-6">
          <h2 className="text-lg font-bold">Get started</h2>
          <ol className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              ["1", "Create teams", "Pick a colour, a badge, and the age group (Girls U15, Open…).", "/teams?new=1"],
              ["2", "Add players", "Type names, or paste a whole list. Add birth dates for age checks.", "/players"],
              ["3", "Start a tournament", "Teams are grouped by classification and drawn automatically.", "/tournaments/new"],
            ].map(([n, t, d, href]) => (
              <li key={n}>
                <Link href={href} className="group flex h-full gap-3 rounded-2xl border border-border p-4 transition hover:border-primary/50 hover:bg-primary-soft/30">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{n}</span>
                  <span>
                    <span className="block font-semibold">{t}</span>
                    <span className="block text-sm text-muted-foreground">{d}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {upcoming.length > 0 && (
        <Block title="Up next" href="/matches">
          {upcoming.map((m) => (
            <MatchCard key={m.id} m={m} showContext />
          ))}
        </Block>
      )}

      {recent.length > 0 && (
        <Block title="Recent results" href="/matches">
          {recent.map((m) => (
            <MatchCard key={m.id} m={m} showContext />
          ))}
        </Block>
      )}

      {board.matchCount > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold">Top performers</h2>
            <Link href="/stats" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              All stats <ArrowRight className="size-4" />
            </Link>
          </div>
          <Leaderboards data={board} keys={["runs", "wickets", "fielding"]} />
        </section>
      )}
    </div>
  );
}

function Block({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold">{title}</h2>
        <Link href={href} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          See all <ArrowRight className="size-4" />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{children}</div>
    </section>
  );
}

const TONES = {
  green: "bg-primary-soft text-primary-soft-foreground",
  sky: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  amber: "bg-warning-soft text-warning-soft-foreground",
  red: "bg-accent-soft text-accent-soft-foreground",
} as const;

function StatTile({ href, Icon, label, value, tone }: { href: string; Icon: LucideIcon; label: string; value: number; tone: keyof typeof TONES }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-3xl border border-border bg-surface p-4 shadow-card transition hover:-translate-y-0.5">
      <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", TONES[tone])}>
        <Icon className="size-6" />
      </span>
      <span className="min-w-0">
        <span className="block text-2xl font-extrabold tabular-nums">{value}</span>
        <span className="block truncate text-sm text-muted-foreground">{label}</span>
      </span>
    </Link>
  );
}

function PitchDecoration() {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute -right-10 -bottom-10 h-[130%] w-auto text-white/10 sm:right-6"
      viewBox="0 0 200 320"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
    >
      <rect x="60" y="10" width="80" height="300" rx="6" fill="currentColor" fillOpacity="0.25" />
      <path d="M40 60h120M40 260h120M70 40v40M130 40v40M70 240v40M130 240v40" />
      <path d="M92 46v20M100 46v20M108 46v20M92 254v20M100 254v20M108 254v20" strokeWidth="4" />
    </svg>
  );
}
