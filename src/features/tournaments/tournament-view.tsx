"use client";

import {
  ArrowLeft,
  CalendarDays,
  CircleAlert,
  GitBranch,
  ListOrdered,
  MapPin,
  RotateCcw,
  Settings2,
  Shuffle,
  Sparkles,
  Table2,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MatchCard } from "@/components/match-card";
import { ClassificationPill } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { ChoiceTiles } from "@/components/ui/choice";
import { Card, EmptyState, Pill } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import { Stepper, ToggleRow } from "@/components/ui/stepper";
import { formatNrr, type TableRow } from "@/domain/stats";
import type { MatchStage, TournamentFormat } from "@/domain/types";
import { FORMAT_OPTIONS } from "@/features/tournaments/new-tournament-wizard";
import { Leaderboards, type LeaderboardsData } from "@/features/stats/leaderboards";
import { call, settle } from "@/lib/act";
import { cn, formatDate, plural } from "@/lib/utils";
import { clearDrawAction, deleteTournamentAction, drawDivisionAction, updateDivisionAction } from "@/server/actions";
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
}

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

type Tab = "fixtures" | "table" | "teams" | "stats";

export function TournamentView({ t }: { t: TournamentData }) {
  const router = useRouter();
  const [divId, setDivId] = useState(t.divisions[0]?.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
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

      {div && <DivisionPanel key={div.id} t={t} d={div} />}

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
  const hasTable = d.format !== "knockout";
  const [tab, setTab] = useState<Tab>("fixtures");
  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: "fixtures", label: d.format === "knockout" ? "Bracket" : "Fixtures", icon: d.format === "knockout" ? <GitBranch /> : <ListOrdered /> },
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
        <Pill>{FORMAT_OPTIONS.find((f) => f.value === d.format)?.label}</Pill>
        {d.status === "completed" && <Pill className="bg-primary-soft text-primary-soft-foreground">Completed</Pill>}
      </div>

      {ineligibleTeams > 0 && (
        <div role="status" className="flex gap-3 rounded-2xl bg-accent-soft p-3 text-sm text-accent-soft-foreground">
          <CircleAlert className="size-5 shrink-0" />
          <p>
            {plural(ineligibleTeams, "team")} {ineligibleTeams === 1 ? "has" : "have"} players outside the {d.name} rules (age on the cut-off date or
            category). See the Teams tab.
          </p>
        </div>
      )}

      {d.status === "draft" ? (
        <DrawSetup t={t} d={d} />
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
            {!d.started && <RedrawMenu d={d} />}
          </div>
          {tab === "fixtures" && <Fixtures d={d} />}
          {tab === "table" && <Tables d={d} teams={t.teams} />}
          {tab === "teams" && <TeamsList d={d} teams={t.teams} />}
          {tab === "stats" && <Leaderboards data={d.stats} emptyText="Stats appear once matches in this division are scored." />}
        </>
      )}
    </div>
  );
}

// ─── Draw setup & reveal ────────────────────────────────────────────────────

function FormatSettings({ d }: { d: DivisionData }) {
  const update = (patch: Parameters<typeof updateDivisionAction>[1]) => void settle(updateDivisionAction(d.id, patch));
  return (
    <div className="space-y-4">
      <ChoiceTiles label="Format" value={d.format} onChange={(format) => update({ format })} options={FORMAT_OPTIONS} columns={3} />
      {d.format === "league" && (
        <ToggleRow label="Play each other twice" checked={d.doubleRoundRobin} onChange={(v) => update({ doubleRoundRobin: v })} />
      )}
      {d.format === "groups" && (
        <div className="flex flex-wrap gap-6">
          <Stepper label="Groups" value={d.groupCount} min={1} max={Math.max(1, Math.floor(d.teams.length / 2))} onChange={(v) => update({ groupCount: v })} />
          <Stepper label="Qualify per group" value={d.qualifiersPerGroup} min={1} max={4} onChange={(v) => update({ qualifiersPerGroup: v })} />
        </div>
      )}
    </div>
  );
}

function DrawSetup({ t, d }: { t: TournamentData; d: DivisionData }) {
  const [reveal, setReveal] = useState<null | { random: boolean }>(null);
  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        <div className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
          <Shuffle className="size-6" />
        </div>
        <div>
          <h3 className="text-lg font-bold">Make the draw</h3>
          <p className="text-sm text-muted-foreground">
            {plural(d.teams.length, "team")} in {d.name}. Pick the format, then draw.
          </p>
        </div>
      </div>
      <ul className="mb-5 flex flex-wrap gap-2">
        {d.teams.map(({ teamId }, i) => {
          const tm = t.teams[teamId];
          return (
            <li key={teamId} className="inline-flex items-center gap-2 rounded-full bg-surface-muted py-1 pr-3 pl-1 text-sm font-medium">
              <TeamBadge colour={tm.colour} icon={tm.icon} size="xs" />
              {tm.name}
              <span className="text-xs text-muted-foreground">#{i + 1}</span>
            </li>
          );
        })}
      </ul>
      <FormatSettings d={d} />
      <div className="mt-6 flex flex-wrap gap-2">
        <Button size="lg" onClick={() => setReveal({ random: true })}>
          <Shuffle className="size-5" /> Random draw
        </Button>
        <Button size="lg" variant="outline" onClick={() => setReveal({ random: false })}>
          <ListOrdered className="size-5" /> Seeded (in this order)
        </Button>
      </div>
      {reveal && <DrawReveal t={t} d={d} random={reveal.random} onClose={() => setReveal(null)} />}
    </Card>
  );
}

function RedrawMenu({ d }: { d: DivisionData }) {
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setOpen(true)}>
        <Settings2 className="size-4" /> Format / redraw
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={`${d.name}: format`} description="You can change the format or redo the draw until the first match starts.">
        <div className="space-y-6 pt-2">
          <p className="text-sm text-muted-foreground">Changing the format clears the current fixtures. Then make a new draw.</p>
          <Button variant="danger-soft" onClick={() => setConfirmClear(true)}>
            <RotateCcw className="size-5" /> Clear fixtures and redraw
          </Button>
        </div>
      </Modal>
      <Confirm
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear this draw?"
        description="All fixtures in this division are removed. No matches have started, so nothing is lost."
        confirmLabel="Clear draw"
        icon={<RotateCcw className="size-6" />}
        onConfirm={async () => {
          if ((await settle(clearDrawAction(d.id), { success: "Draw cleared" })).ok) setOpen(false);
        }}
      />
    </>
  );
}

interface DrawOutcome {
  groups: { name: string; teamIds: string[] }[];
  fixtures: { id: string; label: string; round: number; stage: MatchStage; teamAId: string | null; teamBId: string | null; groupName: string | null }[];
}

function DrawReveal({ t, d, random, onClose }: { t: TournamentData; d: DivisionData; random: boolean; onClose: () => void }) {
  const router = useRouter();
  const [phase, setPhase] = useState<"shuffling" | "reveal">("shuffling");
  const [outcome, setOutcome] = useState<DrawOutcome | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const started = Date.now();
    void call(drawDivisionAction(d.id, { random })).then((r) => {
      if (!alive) return;
      if (!r) return setFailed(true);
      setOutcome(r);
      // Let the shuffle play for a moment: it's part of the fun.
      setTimeout(() => alive && setPhase("reveal"), Math.max(0, 1600 - (Date.now() - started)));
    });
    return () => {
      alive = false;
    };
  }, [d.id, random]);

  function finish() {
    onClose();
    router.refresh();
    toast.success(`${d.name} draw is set`);
  }

  const team = (id: string | null) => (id ? t.teams[id] : null);

  return (
    <Modal open onOpenChange={(o) => !o && (outcome ? finish() : onClose())} title={phase === "shuffling" ? "Shuffling…" : `${d.name}: the draw`} className="sm:max-w-2xl">
      {failed ? (
        <p className="py-6 text-center text-muted-foreground">The draw couldn&apos;t be made.</p>
      ) : phase === "shuffling" ? (
        <div className="flex flex-wrap justify-center gap-3 py-10" aria-live="polite">
          {d.teams.map(({ teamId }, i) => {
            const tm = t.teams[teamId];
            return (
              <span key={teamId} className="animate-shuffle" style={{ animationDelay: `${(i % 5) * 90}ms` }}>
                <TeamBadge colour={tm.colour} icon={tm.icon} size="lg" label={tm.name} />
              </span>
            );
          })}
        </div>
      ) : (
        outcome && (
          <div className="space-y-5 pb-2">
            {outcome.groups.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {outcome.groups.map((g, gi) => (
                  <div key={g.name} className="animate-rise-in rounded-2xl border border-border p-3" style={{ animationDelay: `${gi * 150}ms` }}>
                    <p className="mb-2 font-bold">Group {g.name}</p>
                    <ul className="space-y-1.5">
                      {g.teamIds.map((id, i) => (
                        <li key={id} className="flex animate-rise-in items-center gap-2" style={{ animationDelay: `${gi * 150 + i * 120 + 200}ms` }}>
                          <TeamBadge colour={team(id)!.colour} icon={team(id)!.icon} size="xs" /> {team(id)!.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            <ul className="space-y-2">
              {outcome.fixtures
                .filter((f) => f.teamAId && f.teamBId)
                .slice(0, 16)
                .map((f, i) => (
                  <li
                    key={f.id}
                    className="flex animate-rise-in items-center gap-3 rounded-2xl bg-surface-muted p-2.5"
                    style={{ animationDelay: `${(outcome.groups.length ? 600 : 0) + i * 110}ms` }}
                  >
                    <span className="w-16 shrink-0 text-xs font-semibold text-muted-foreground">{f.groupName ? `Grp ${f.groupName}` : `R${f.round}`}</span>
                    <span className="flex min-w-0 flex-1 items-center justify-end gap-2 truncate text-right font-semibold">
                      {team(f.teamAId)!.name} <TeamBadge colour={team(f.teamAId)!.colour} icon={team(f.teamAId)!.icon} size="xs" />
                    </span>
                    <span className="text-xs font-bold text-muted-foreground">vs</span>
                    <span className="flex min-w-0 flex-1 items-center gap-2 truncate font-semibold">
                      <TeamBadge colour={team(f.teamBId)!.colour} icon={team(f.teamBId)!.icon} size="xs" /> {team(f.teamBId)!.name}
                    </span>
                  </li>
                ))}
            </ul>
            <p className="text-center text-sm text-muted-foreground">
              {plural(outcome.fixtures.length, "fixture")} created
              {outcome.fixtures.some((f) => !f.teamAId || !f.teamBId) && " · later rounds fill in as results arrive"}
            </p>
            <div className="flex justify-end">
              <Button size="lg" onClick={finish}>
                <Trophy className="size-5" /> Let&apos;s play
              </Button>
            </div>
          </div>
        )
      )}
    </Modal>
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
