"use client";

import { CalendarDays, MapPin } from "lucide-react";
import dynamic from "next/dynamic";
import type { PublicMatchCard, PublicStats, PublicTeamRef, PublicTournament } from "@/contracts/public";
import { formatNrr, type TableRow } from "@/domain/stats";
import { PollLine, SectionTitle, TabBar, useHashTab } from "@/features/public/ui/bits";
import { isLiveStatus } from "@/features/public/ui/format";
import { MatchCardView } from "@/features/public/ui/match-card";
import { TeamLogo } from "@/features/public/ui/team-logo";
import { Leaderboards } from "@/features/stats/leaderboards";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";

// React Flow is only needed on the Bracket tab: keep it out of the first load.
const BracketView = dynamic(() => import("@/features/bracket/bracket-view").then((m) => m.BracketView), {
  ssr: false,
  loading: () => <div className="h-[60vh] animate-pulse rounded-3xl bg-surface-muted" aria-hidden />,
});

const TABS = ["matches", "table", "bracket", "stats"] as const;
type Tab = (typeof TABS)[number];

/** Guest league page: Matches | Table | Bracket | Stats. Polls the tournament (and stats while open). */
export function TournamentView({ initial, initialStats }: { initial: PublicTournament; initialStats: PublicStats }) {
  const { data: t, status, lastOkAt } = usePoll<PublicTournament>(`/api/public/tournament/${initial.id}`, { initial });
  const [tab, setTab] = useHashTab<Tab>(TABS, "matches");
  const liveCount = t.matches.filter((m) => isLiveStatus(m.status)).length;

  return (
    <div className="mx-auto max-w-xl">
      <header className="mb-4">
        <h1 className="text-2xl font-extrabold tracking-tight">{t.name}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {t.startDate && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-4" aria-hidden /> {t.startDate}
            </span>
          )}
          {t.venue && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-4" aria-hidden /> {t.venue}
            </span>
          )}
          <span>
            {t.teams.length} teams · {t.rules.oversPerInnings} overs
          </span>
          {liveCount > 0 && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-white dark:text-black">{liveCount} live</span>}
        </p>
        <PollLine className="mt-2" status={status} lastOkAt={lastOkAt} />
      </header>

      <TabBar
        label="League sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "matches", label: "Matches" },
          { value: "table", label: "Table" },
          { value: "bracket", label: "Bracket" },
          { value: "stats", label: "Stats" },
        ]}
      />

      <div className="mt-4">
        {tab === "matches" && <MatchesTab matches={t.matches} />}
        {tab === "table" && <TablesTab t={t} />}
        {tab === "bracket" && (
          <>
            <BracketView matches={t.matches} />
            <p className="mt-2 text-center text-xs text-muted-foreground">Drag to move, pinch to zoom, tap a match to open it.</p>
          </>
        )}
        {tab === "stats" && <StatsTab tournamentId={t.id} initial={initialStats} />}
      </div>
    </div>
  );
}

function MatchesTab({ matches }: { matches: PublicMatchCard[] }) {
  if (matches.length === 0) {
    return <p className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">Matches will appear here soon.</p>;
  }
  const live = matches.filter((m) => isLiveStatus(m.status));
  const rest = matches.filter((m) => !isLiveStatus(m.status));
  const stages: { stage: string; round: number; first: number; items: PublicMatchCard[] }[] = [];
  for (const m of rest) {
    const key = m.stage || "Matches";
    let s = stages.find((x) => x.stage === key);
    if (!s) stages.push((s = { stage: key, round: m.round, first: m.matchNo ?? 0, items: [] }));
    s.items.push(m);
  }
  stages.sort((a, b) => a.round - b.round || a.first - b.first);
  return (
    <div className="space-y-8">
      {live.length > 0 && (
        <section>
          <SectionTitle>Live now</SectionTitle>
          <div className="space-y-3">
            {live.map((m) => (
              <MatchCardView key={m.id} m={m} big />
            ))}
          </div>
        </section>
      )}
      {stages.map((s) => (
        <section key={s.stage}>
          <SectionTitle>{s.stage}</SectionTitle>
          <div className="space-y-3">
            {s.items
              .sort((a, b) => (a.matchNo ?? 0) - (b.matchNo ?? 0))
              .map((m) => (
                <MatchCardView key={m.id} m={m} />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TablesTab({ t }: { t: PublicTournament }) {
  const teams = new Map(t.teams.map((x) => [x.id, x]));
  if (t.tables.every((g) => g.rows.length === 0)) {
    return <p className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">The table fills in after the first result.</p>;
  }
  return (
    <div className="space-y-6">
      {t.tables.map((g) => (
        <section key={g.groupName ?? "all"}>
          {g.groupName && <SectionTitle>{/^group\b/i.test(g.groupName) ? g.groupName : `Group ${g.groupName}`}</SectionTitle>}
          <PointsTable rows={g.rows} teams={teams} />
        </section>
      ))}
      <p className="px-1 text-sm text-muted-foreground">
        <strong className="text-foreground">NRR</strong> = run rate scored minus run rate conceded. Used when points are equal.
        <br />P played · W won · L lost · T tied · NR no result · Pts points
      </p>
    </div>
  );
}

function PointsTable({ rows, teams }: { rows: TableRow[]; teams: Map<string, PublicTeamRef> }) {
  const num = "px-0 py-2.5 text-center tabular-nums";
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col />
          <col className="w-7" />
          <col className="w-7" />
          <col className="w-7" />
          <col className="w-7" />
          <col className="w-7" />
          <col className="w-8" />
          <col className="w-14" />
        </colgroup>
        <thead className="bg-surface-muted/60 text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pl-3 text-left font-semibold">Team</th>
            <th className="px-0 py-2 font-semibold">P</th>
            <th className="px-0 py-2 font-semibold">W</th>
            <th className="px-0 py-2 font-semibold">L</th>
            <th className="px-0 py-2 font-semibold">T</th>
            <th className="px-0 py-2 font-semibold">NR</th>
            <th className="px-0 py-2 font-semibold">Pts</th>
            <th className="py-2 pr-3 pl-0 text-right font-semibold">NRR</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => {
            const team = teams.get(r.teamId);
            return (
              <tr key={r.teamId}>
                <td className="max-w-0 py-2 pl-2">
                  <a href={`/teams/${r.teamId}`} className="flex min-h-10 items-center gap-2">
                    <TeamLogo team={team} size="xs" className="shrink-0" />
                    <span className="min-w-0 truncate font-semibold">{(team?.name ?? "Team").replace(/^SR\s+/, "")}</span>
                    {r.level && r.played > 0 && (
                      <span className="shrink-0 rounded bg-warning-soft px-1 text-[10px] font-bold text-warning-soft-foreground" title="Level on points, NRR and wins">
                        =
                      </span>
                    )}
                  </a>
                </td>
                <td className={num}>{r.played}</td>
                <td className={num}>{r.won}</td>
                <td className={num}>{r.lost}</td>
                <td className={num}>{r.tied}</td>
                <td className={num}>{r.noResult}</td>
                <td className={cn(num, "text-base font-extrabold")}>{r.points}</td>
                <td className="py-2.5 pr-3 pl-0 text-right text-xs tabular-nums">{formatNrr(r.nrr)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StatsTab({ tournamentId, initial }: { tournamentId: string; initial: PublicStats }) {
  const { data } = usePoll<PublicStats>(`/api/public/stats?tournamentId=${encodeURIComponent(tournamentId)}`, { initial, intervalMs: 30000 });
  return <Leaderboards stats={data} />;
}
