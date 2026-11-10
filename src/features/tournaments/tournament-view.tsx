"use client";

import {
  ArrowLeft,
  CalendarDays,
  CircleAlert,
  GitBranch,
  Grid2x2,
  Layers,
  ListOrdered,
  Lock,
  MapPin,
  PencilRuler,
  Sparkles,
  Table2,
  Trash2,
  Trophy,
  Users,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MatchCard } from "@/components/match-card";
import { ClassificationPill } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Pill } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import { formatNrr, type TableRow } from "@/domain/stats";
import type { DrawCanvas } from "@/domain/draw-canvas";
import type { MatchStage, TournamentFormat } from "@/domain/types";
import { DrawBoard } from "@/features/tournaments/draw-board";
import { Leaderboards, type LeaderboardsData } from "@/features/stats/leaderboards";
import { settle } from "@/lib/act";
import { cn, formatDate, plural } from "@/lib/utils";
import { combineDivisionsAction, deleteTournamentAction } from "@/server/actions";
import type { MatchListItem } from "@/server/services/matches";

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string;
  colour: string;
  icon: string;
  playerCount: number;
  ineligible: number;
  unknown: number;
}

export interface DivisionData {
  id: string;
  name: string;
  category: "male" | "female" | "open";
  ageGroup: "u11" | "u13" | "u15" | "u17" | "u19" | "open" | "o40";
  format: TournamentFormat;
  doubleRoundRobin: boolean;
  groupCount: number;
  qualifiersPerGroup: number;
  status: "draft" | "drawn" | "completed";
  teams: { teamId: string; groupName: string | null }[];
  matches: MatchListItem[];
  slotLabels: Record<string, { a: string; b: string }>;
  tables: { groupName: string; rows: TableRow[]; complete: boolean }[];
  started: boolean;
  stats: LeaderboardsData;
  /** The draw as drawn on the canvas (null until the user starts building). */
  canvas: DrawCanvas | null;
}

const FORMAT_LABELS: Record<TournamentFormat, { label: string; icon: React.ReactNode }> = {
  league: { label: "League", icon: <ListOrdered /> },
  knockout: { label: "Knockout", icon: <GitBranch /> },
  groups: { label: "Groups + KO", icon: <Grid2x2 /> },
};

export interface TournamentData {
  id: string;
  name: string;
  venue: string | null;
  startDate: string | null;
  ageCutoffDate: string | null;
  status: "draft" | "live" | "completed";
  oversPerInnings: number;
  playersPerSide: number;
  divisions: DivisionData[];
  teams: Record<string, TeamInfo>;
}

type Tab = "draw" | "table" | "teams" | "stats";

export function TournamentView({ t }: { t: TournamentData }) {
  const router = useRouter();
  const [divId, setDivId] = useState<string | undefined>(t.divisions[0]?.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCombine, setConfirmCombine] = useState(false);
  const canCombine = t.divisions.length > 1 && t.divisions.every((d) => !d.started);
  const div = t.divisions.find((d) => d.id === divId) ?? t.divisions[0];

  return (
    <div className="space-y-6">
      <Link href="/tournaments" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Tournaments
      </Link>

      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-green-700 via-green-800 to-emerald-950 p-6 text-white shadow-card sm:p-8">
        <Trophy className="pointer-events-none absolute -right-6 -bottom-6 size-48 text-white/10" />
        <div className="relative flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <Pill className="bg-white/15 text-white">
              {t.status === "draft" ? "Setting up" : t.status === "live" ? "In progress" : "Completed"}
            </Pill>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight">{t.name}</h1>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/85">
              {t.startDate && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="size-4" /> {formatDate(t.startDate)}
                </span>
              )}
              {t.venue && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-4" /> {t.venue}
                </span>
              )}
              <span>
                {plural(t.oversPerInnings, "over")} · {t.playersPerSide}-a-side
              </span>
              {t.ageCutoffDate && <span>Ages as of {formatDate(t.ageCutoffDate)}</span>}
            </p>
          </div>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/15" aria-label="Delete tournament" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="size-5" />
          </Button>
        </div>
      </section>

      {t.divisions.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Divisions">
          {t.divisions.map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={d.id === div.id}
              onClick={() => setDivId(d.id)}
              className={cn(
                "inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl border-2 px-4 font-semibold whitespace-nowrap transition",
                d.id === div.id ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface text-muted-foreground",
              )}
            >
              {d.name}
              <span className="text-xs font-medium opacity-70">{d.teams.length}</span>
            </button>
          ))}
        </div>
      )}

      {canCombine && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-3 text-sm">
          <Layers className="size-5 shrink-0 text-primary" />
          <p className="min-w-0 flex-1">
            Your teams are split into <strong>{plural(t.divisions.length, "separate draw")}</strong> by age group and category.
          </p>
          <Button size="sm" variant="soft" onClick={() => setConfirmCombine(true)}>
            <Workflow className="size-4" /> Put all teams in one draw
          </Button>
        </div>
      )}

      {div && <DivisionPanel key={div.id} t={t} d={div} />}

      <Confirm
        open={confirmCombine}
        onOpenChange={setConfirmCombine}
        title="Put all teams in one draw?"
        description={`All ${plural(Object.keys(t.teams).length, "team")} go on one board. Draws you have built or published for the separate groups are cleared (no match has started, so no scores are lost).`}
        confirmLabel="Combine"
        icon={<Workflow className="size-6" />}
        onConfirm={async () => {
          if ((await settle(combineDivisionsAction(t.id), { success: "All teams are now in one draw" })).ok) {
            setConfirmCombine(false);
            setDivId(undefined);
          }
        }}
      />

      <Confirm
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${t.name}?`}
        description="All its divisions, fixtures and scores will be deleted. Teams and players are kept."
        confirmLabel="Delete tournament"
        icon={<Trash2 className="size-6" />}
        onConfirm={async () => {
          if ((await settle(deleteTournamentAction(t.id), { success: "Tournament deleted" })).ok) router.push("/tournaments");
        }}
      />
    </div>
  );
}

function DivisionPanel({ t, d }: { t: TournamentData; d: DivisionData }) {
  const hasTable = d.status !== "draft" && d.format !== "knockout";
  const [tab, setTab] = useState<Tab>("draw");
  const [editing, setEditing] = useState(false);
  const boardTeams = d.teams.map(({ teamId }) => t.teams[teamId]).filter(Boolean);
  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: "draw", label: "Draw", icon: <Workflow /> },
    ...(hasTable ? [{ key: "table" as Tab, label: "Table", icon: <Table2 /> }] : []),
    { key: "teams", label: "Teams", icon: <Users /> },
    { key: "stats", label: "Stats", icon: <Sparkles /> },
  ];
  const ineligibleTeams = d.teams.filter((x) => (t.teams[x.teamId]?.ineligible ?? 0) > 0).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-bold">{d.name}</h2>
        <ClassificationPill category={d.category} ageGroupKey={d.ageGroup} />
        <span className="text-sm text-muted-foreground">{plural(d.teams.length, "team")}</span>
        {d.status !== "draft" && (
          <Pill className="gap-1 [&_svg]:size-3.5">
            {FORMAT_LABELS[d.format].icon} {FORMAT_LABELS[d.format].label}
          </Pill>
        )}
        {d.status === "completed" && <Pill className="bg-primary-soft text-primary-soft-foreground">Completed</Pill>}
      </div>

      {ineligibleTeams > 0 && (
        <div role="status" className="flex gap-3 rounded-2xl bg-accent-soft p-3 text-sm text-accent-soft-foreground">
          <CircleAlert className="size-5 shrink-0" />
          <p>
            {plural(ineligibleTeams, "team")} {ineligibleTeams === 1 ? "has" : "have"} players outside their team&apos;s age group or category on the cut-off
            date. See the Teams tab.
          </p>
        </div>
      )}

      {d.status === "draft" ? (
        <section className="space-y-3" aria-label="Build the draw">
          <div className="flex items-center gap-3">
            <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
              <Workflow className="size-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold">Build the draw</h3>
              <p className="text-sm text-muted-foreground">
                Pair teams into matches, give byes, and send winners to the next round. Later rounds fill in as you score.
              </p>
            </div>
          </div>
          <DrawBoard divisionId={d.id} teams={boardTeams} canvas={d.canvas} mode="draft" />
        </section>
      ) : editing ? (
        <section className="space-y-3" aria-label="Edit draw">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <PencilRuler className="size-5 text-primary" /> Edit the draw
          </h3>
          <p className="text-sm text-muted-foreground">Publishing replaces this draw&apos;s matches. You can edit until the first match starts.</p>
          <DrawBoard divisionId={d.id} teams={boardTeams} canvas={d.canvas} mode="edit" onDone={() => setEditing(false)} />
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Division views">
            {tabs.map((x) => (
              <button
                key={x.key}
                role="tab"
                aria-selected={tab === x.key}
                onClick={() => setTab(x.key)}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition [&_svg]:size-4",
                  tab === x.key ? "bg-foreground text-background" : "bg-surface-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {x.icon} {x.label}
              </button>
            ))}
            {d.started ? (
              <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Lock className="size-3.5" /> Draw locked: matches have started
              </span>
            ) : (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setEditing(true)}>
                <PencilRuler className="size-4" /> Edit draw
              </Button>
            )}
          </div>
          {tab === "draw" &&
            (d.canvas ? (
              <DrawBoard
                key={JSON.stringify(d.canvas)}
                divisionId={d.id}
                teams={boardTeams}
                canvas={d.canvas}
                mode="live"
                matches={d.matches}
                slotLabels={d.slotLabels}
                tables={d.tables}
              />
            ) : (
              <Fixtures d={d} />
            ))}
          {tab === "table" && <Tables d={d} teams={t.teams} />}
          {tab === "teams" && <TeamsList d={d} teams={t.teams} />}
          {tab === "stats" && <Leaderboards data={d.stats} emptyText="Stats appear once matches in this division are scored." />}
        </>
      )}
    </div>
  );
}

// ─── Fixtures / bracket ─────────────────────────────────────────────────────

const STAGE_ORDER: MatchStage[] = ["league", "group", "round", "quarterfinal", "semifinal", "final"];

function Fixtures({ d }: { d: DivisionData }) {
  if (d.matches.length === 0) return <EmptyState icon={<ListOrdered />} title="No fixtures" />;
  const rounds = [...new Set(d.matches.map((m) => m.round))].sort((a, b) => a - b);
  const isKo = (s: MatchStage) => ["round", "quarterfinal", "semifinal", "final"].includes(s);

  return (
    <div className="space-y-6">
      {rounds.map((r) => {
        const ms = d.matches.filter((m) => m.round === r).sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || a.matchNo - b.matchNo);
        const first = ms[0];
        const title = isKo(first.stage) ? (first.stage === "final" ? "Final" : first.stage === "semifinal" ? "Semi-finals" : first.stage === "quarterfinal" ? "Quarter-finals" : `Knockout round ${r}`) : `Round ${r}`;
        return (
          <section key={r}>
            <h3 className={cn("mb-3 flex items-center gap-2 font-bold", first.stage === "final" && "text-amber-600 dark:text-amber-400")}>
              {first.stage === "final" && <Trophy className="size-5" />}
              {title}
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {ms.map((m) => (
                <MatchCard key={m.id} m={m} slotLabels={d.slotLabels[m.id]} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Tables({ d, teams }: { d: DivisionData; teams: TournamentData["teams"] }) {
  return (
    <div className="space-y-6">
      {d.tables.map((tbl) => (
        <Card key={tbl.groupName} className="overflow-hidden">
          {tbl.groupName && (
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h3 className="font-bold">Group {tbl.groupName}</h3>
              {tbl.complete && <Pill className="bg-primary-soft text-primary-soft-foreground">Final standings</Pill>}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="bg-surface-muted text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="w-10 px-3 py-2 text-left">#</th>
                  <th className="px-3 py-2 text-left">Team</th>
                  {["P", "W", "L", "T", "NR"].map((h) => (
                    <th key={h} className="px-2 py-2 text-center">
                      {h}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-center">Pts</th>
                  <th className="px-3 py-2 text-right">NRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tbl.rows.map((r, i) => {
                  const tm = teams[r.teamId];
                  const qualifies = d.format === "groups" && i < d.qualifiersPerGroup;
                  return (
                    <tr key={r.teamId} className={cn(qualifies && "bg-primary-soft/40")}>
                      <td className="px-3 py-2.5 font-semibold text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2.5">
                        <span className="flex items-center gap-2 font-semibold">
                          <TeamBadge colour={tm.colour} icon={tm.icon} size="xs" /> {tm.name}
                          {qualifies && <span className="sr-only">(qualifying)</span>}
                        </span>
                      </td>
                      {[r.played, r.won, r.lost, r.tied, r.noResult].map((v, k) => (
                        <td key={k} className="px-2 py-2.5 text-center tabular-nums">
                          {v}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-center text-base font-bold tabular-nums">{r.points}</td>
                      <td className={cn("px-3 py-2.5 text-right font-mono tabular-nums", r.nrr > 0 ? "text-primary" : r.nrr < 0 ? "text-accent" : "")}>
                        {formatNrr(r.nrr)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {d.format === "groups" && (
            <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
              Top {d.qualifiersPerGroup} qualify (highlighted). Ranking: points, then net run rate.
            </p>
          )}
        </Card>
      ))}
    </div>
  );
}

function TeamsList({ d, teams }: { d: DivisionData; teams: TournamentData["teams"] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {d.teams.map(({ teamId, groupName }) => {
        const tm = teams[teamId];
        return (
          <li key={teamId}>
            <Link href={`/teams/${teamId}`} className="flex items-center gap-3 rounded-3xl border border-border bg-surface p-3 shadow-card hover:border-primary/40">
              <TeamBadge colour={tm.colour} icon={tm.icon} size="md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{tm.name}</span>
                <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  {groupName && <span>Group {groupName}</span>}
                  <span>{plural(tm.playerCount, "player")}</span>
                  {tm.ineligible > 0 && <span className="font-semibold text-accent">{tm.ineligible} not eligible</span>}
                  {tm.unknown > 0 && <span className="text-warning">{tm.unknown} missing age/gender</span>}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
