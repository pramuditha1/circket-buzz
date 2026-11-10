"use client";

import {
  ArrowRight,
  Check,
  CircleDot,
  HardDrive,
  Shield,
  Shuffle,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BallIcon, StumpsIcon } from "@/components/cricket-icons";
import { Button } from "@/components/ui/button";
import { Card, Pill, Skeleton } from "@/components/ui/misc";
import { useCounts, useMeta, useTeams } from "@/data/hooks";
import { META_KEYS } from "@/domain/types";
import { downloadBackupNow } from "@/features/backup/actions";
import { cn, timeAgo } from "@/lib/utils";

export function HomeDashboard() {
  const counts = useCounts();
  const teams = useTeams();
  const lastBackupAt = useMeta<string>(META_KEYS.lastBackupAt);

  const hasTeams = (counts?.teams ?? 0) > 0;
  const squadsReady = (teams ?? []).filter((t) => t.playerIds.length >= 2).length >= 2;

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-green-700 via-green-800 to-emerald-950 p-6 text-white shadow-card sm:p-10">
        <PitchDecoration />
        <div className="relative max-w-xl">
          <Pill className="bg-white/15 text-white">
            <StumpsIcon /> Offline · No sign-up · Your data
          </Pill>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Run your cricket tournament from one screen.
          </h1>
          <p className="mt-3 text-white/85 sm:text-lg">
            Register teams, make the draw, score every ball and crown the top performers.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild size="lg" className="bg-white text-green-900 hover:bg-white/90">
              <Link href={hasTeams ? "/teams" : "/teams?new=1"}>
                <Shield className="size-5" />
                {hasTeams ? "Manage teams" : "Create your first team"}
              </Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className="text-white hover:bg-white/15">
              <Link href="/players">
                <Users className="size-5" /> Player pool
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Counters */}
      <section aria-label="Overview" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile href="/teams" Icon={Shield} label="Teams" value={counts?.teams} tone="green" />
        <StatTile href="/players" Icon={Users} label="Players" value={counts?.players} tone="sky" />
        <StatTile href="/tournaments" Icon={Trophy} label="Tournaments" value={counts?.tournaments} tone="amber" />
        <StatTile href="/stats" Icon={CircleDot} label="Matches played" value={counts?.matches} tone="red" />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
        {/* Getting started */}
        <Card className="p-6">
          <h2 className="text-lg font-bold">Get started</h2>
          <p className="text-sm text-muted-foreground">Five steps from sign-up sheet to trophy.</p>
          <ol className="mt-5 space-y-2">
            <Step n={1} done={hasTeams} title="Create teams" href="/teams" icon={<Shield />}>
              Pick a colour and a badge. No forms.
            </Step>
            <Step n={2} done={squadsReady} title="Build squads" href="/teams" icon={<Users />}>
              Add players by tapping, or paste a list.
            </Step>
            <Step n={3} title="Make the draw" icon={<Shuffle />} soon>
              League, knockout or groups, drawn with a shuffle.
            </Step>
            <Step n={4} title="Score ball by ball" icon={<BallIcon />} soon>
              A big scoring pad with one-tap undo.
            </Step>
            <Step n={5} done={!!lastBackupAt} title="Back up your data" href="/settings" icon={<HardDrive />}>
              One file, restorable on any device.
            </Step>
          </ol>
        </Card>

        {/* Backup status */}
        <Card className="flex flex-col p-6">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "grid size-12 place-items-center rounded-2xl",
                lastBackupAt ? "bg-primary-soft text-primary-soft-foreground" : "bg-warning-soft text-warning-soft-foreground",
              )}
            >
              <HardDrive className="size-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Backup</h2>
              <p className="text-sm text-muted-foreground">
                {lastBackupAt ? `Last backup ${timeAgo(lastBackupAt)}` : "No backup yet"}
              </p>
            </div>
          </div>
          <p className="mt-4 flex-1 text-sm text-muted-foreground">
            Everything is saved in this browser. Download a backup after each match day so a cleared
            browser or a lost phone never costs you a season.
          </p>
          <Button className="mt-5" variant={lastBackupAt ? "outline" : "primary"} onClick={downloadBackupNow}>
            <HardDrive className="size-5" /> Back up now
          </Button>
        </Card>
      </div>
    </div>
  );
}

const TONES = {
  green: "bg-primary-soft text-primary-soft-foreground",
  sky: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  amber: "bg-warning-soft text-warning-soft-foreground",
  red: "bg-accent-soft text-accent-soft-foreground",
} as const;

function StatTile({
  href,
  Icon,
  label,
  value,
  tone,
}: {
  href: string;
  Icon: LucideIcon;
  label: string;
  value: number | undefined;
  tone: keyof typeof TONES;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-3xl border border-border bg-surface p-4 shadow-card transition hover:-translate-y-0.5"
    >
      <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", TONES[tone])}>
        <Icon className="size-6" />
      </span>
      <span className="min-w-0">
        {value === undefined ? (
          <Skeleton className="h-7 w-10" />
        ) : (
          <span className="block text-2xl font-extrabold tabular-nums">{value}</span>
        )}
        <span className="block truncate text-sm text-muted-foreground">{label}</span>
      </span>
    </Link>
  );
}

function Step({
  n,
  done,
  title,
  href,
  icon,
  soon,
  children,
}: {
  n: number;
  done?: boolean;
  title: string;
  href?: string;
  icon: ReactNode;
  soon?: boolean;
  children: ReactNode;
}) {
  const body = (
    <>
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold [&_svg]:size-5",
          done ? "bg-primary text-primary-foreground" : "bg-surface-muted text-muted-foreground",
        )}
        aria-hidden
      >
        {done ? <Check strokeWidth={3} /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 font-semibold">
          <span className="sr-only">Step {n}: </span>
          {title}
          {done && <span className="sr-only">(done)</span>}
          {soon && <Pill>Coming next</Pill>}
        </span>
        <span className="block text-sm text-muted-foreground">{children}</span>
      </span>
      {href && <ArrowRight className="size-5 text-muted-foreground transition group-hover:translate-x-0.5" />}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="group flex items-center gap-3 rounded-2xl p-2 hover:bg-surface-muted">
          {body}
        </Link>
      ) : (
        <div className={cn("flex items-center gap-3 rounded-2xl p-2", soon && "opacity-70")}>{body}</div>
      )}
    </li>
  );
}

/** Decorative pitch and crease lines for the hero banner. */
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
