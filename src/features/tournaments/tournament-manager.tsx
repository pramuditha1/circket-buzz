"use client";

import { CalendarPlus, Check, ChevronRight, Clock, Network, Plus, Settings2, Swords, Trash2, TriangleAlert, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, EmptyState, FieldLabel, Input, Pill } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import { ToggleRow } from "@/components/ui/stepper";
import type { FixtureView, GroupInput, Tournament } from "@/contracts/models";
import type { PublicMatchCard, PublicTournament } from "@/contracts/public";
import type { MatchRules } from "@/domain/types";
import { BracketView } from "@/features/bracket/bracket-view";
import { formatWhen, plural } from "@/features/admin/ui/format";
import { GroupsEditor } from "@/features/admin/ui/groups-editor";
import { AdminHeader, Notice, SectionTitle, StickyAction } from "@/features/admin/ui/layout";
import { RulesEditor } from "@/features/admin/ui/rules-editor";
import { TeamLogo } from "@/features/admin/ui/team-logo";
import { TeamPicker, type PickTeam } from "@/features/admin/ui/team-picker";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { cn } from "@/lib/utils";
import { createGroupMatchesAction, deleteFixtureAction } from "@/server/actions/fixtures";
import { deleteTournamentAction, setGroupsAction, setTournamentTeamsAction, updateTournamentAction } from "@/server/actions/tournaments";
import { FixtureSheet } from "./fixture-sheet";

const STATUS_LABEL = { draft: "Not started", live: "Playing", completed: "Finished" } as const;

function rulesLine(r: MatchRules) {
  return `${r.oversPerInnings} overs · ${r.playersPerSide} players a side`;
}

function MatchRow({
  f,
  teamsById,
  onEdit,
  onDelete,
}: {
  f: FixtureView;
  teamsById: Map<string, PickTeam>;
  onEdit: (f: FixtureView) => void;
  onDelete: (f: FixtureView) => void;
}) {
  const live = f.status === "live" || f.status === "innings-break";
  const done = f.status === "completed" || f.status === "abandoned";
  const ready = !!f.sideA.teamId && !!f.sideB.teamId;
  const sides = [f.sideA, f.sideB];
  const body = (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface-muted text-center text-[11px] leading-none font-bold text-muted-foreground">
        <span>
          Match
          <span className="block text-base text-foreground">{f.matchNo}</span>
        </span>
      </span>
      <div className="min-w-0 flex-1">
        {sides.map((s, i) => {
          const t = s.teamId ? teamsById.get(s.teamId) : undefined;
          const won = done && f.result?.winnerTeamId && f.result.winnerTeamId === s.teamId;
          return (
            <div key={i} className="flex min-w-0 items-center gap-2 py-0.5">
              <TeamLogo team={t ?? null} size="xs" />
              <span className={cn("truncate text-[15px]", won ? "font-bold" : "font-medium", !t && "text-muted-foreground italic")}>{t?.name ?? s.name}</span>
            </div>
          );
        })}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          {live && <Pill className="bg-accent text-white dark:text-black">Live</Pill>}
          {done && <span className="font-medium text-foreground">{f.result?.summary ?? "Finished"}</span>}
          {!live && !done && f.scheduledAt && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              {formatWhen(f.scheduledAt)}
            </span>
          )}
          {!done && f.venue && <span>{f.venue}</span>}
          {f.status === "scheduled" && !ready && <span>Teams not known yet</span>}
        </p>
      </div>
    </>
  );

  if (f.status === "scheduled") {
    return (
      <li className="flex items-stretch gap-1 rounded-2xl border border-border bg-surface shadow-card">
        <button
          type="button"
          onClick={() => onEdit(f)}
          aria-label={`Edit Match ${f.matchNo}`}
          className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl py-2 pl-2.5 text-left hover:bg-surface-muted"
        >
          {body}
        </button>
        {ready && (
          <Link
            href={`/admin/matches/${f.id}/score`}
            className={buttonClasses("soft", "md", "my-auto mr-2 h-12 px-3")}
            aria-label={`Score Match ${f.matchNo}`}
          >
            Score
          </Link>
        )}
      </li>
    );
  }
  return (
    <li className="flex items-stretch gap-1 rounded-2xl border border-border bg-surface shadow-card">
      <Link
        href={live ? `/admin/matches/${f.id}/score` : `/matches/${f.id}`}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl py-2 pr-1 pl-2.5 hover:bg-surface-muted"
      >
        {body}
        {live ? <span className={buttonClasses("primary", "md", "h-12 px-3")}>Score</span> : <ChevronRight className="size-5 shrink-0 text-muted-foreground" />}
      </Link>
      <button
        type="button"
        onClick={() => onDelete(f)}
        aria-label={`Delete Match ${f.matchNo}`}
        className="my-auto mr-1.5 grid size-12 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent-soft hover:text-accent"
      >
        <Trash2 className="size-5" />
      </button>
    </li>
  );
}

export function TournamentManager({
  tournament,
  allTeams,
  fixtures,
  publicData,
}: {
  tournament: Tournament;
  allTeams: PickTeam[];
  fixtures: FixtureView[];
  publicData: Pick<PublicTournament, "tables" | "matches"> | null;
}) {
  const router = useRouter();
  const { run, pending } = useAdminAction();
  const [sheet, setSheet] = useState<{ fixture?: FixtureView } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [editingTeams, setEditingTeams] = useState(false);
  const [showBracket, setShowBracket] = useState(false);
  const [deleting, setDeleting] = useState<FixtureView | null>(null);

  const teamsById = new Map(allTeams.map((t) => [t.id, t]));
  const tTeams = tournament.teamIds.map((id) => teamsById.get(id)).filter((t): t is PickTeam => !!t);

  // Matches grouped by stage, left-to-right bracket order.
  const sorted = [...fixtures].sort((a, b) => a.round - b.round || (a.matchNo ?? 0) - (b.matchNo ?? 0));
  const stages: { stage: string; items: FixtureView[] }[] = [];
  for (const f of sorted) {
    const last = stages.find((s) => s.stage === f.stage);
    if (last) last.items.push(f);
    else stages.push({ stage: f.stage, items: [f] });
  }

  const onWarnings = (w: string[]) => setWarnings(w);

  // A group's round-robin is complete when every pair of its teams already has a match.
  const pairs = new Set(fixtures.filter((f) => f.sideA.teamId && f.sideB.teamId).map((f) => [f.sideA.teamId, f.sideB.teamId].sort().join("|")));
  const groupDone = (ids: string[]) => ids.every((a, i) => ids.slice(i + 1).every((b) => pairs.has([a, b].sort().join("|"))));

  function createGroup(name: string) {
    run(() => createGroupMatchesAction(tournament.id, name), {
      success: (d) =>
        d.created === 0
          ? `Group ${name} already has all its matches`
          : `${plural(d.created, "match", "matches")} added for Group ${name}${d.skipped ? ` (${d.skipped} already there)` : ""}`,
    });
  }

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/tournaments", label: "Tournaments" }}
        title={tournament.name}
        subtitle={`${rulesLine(tournament.rules)} · ${STATUS_LABEL[tournament.status]}`}
        action={
          <Button variant="outline" size="icon" className="size-12" onClick={() => setEditing(true)} aria-label="Tournament settings">
            <Settings2 className="size-5" />
          </Button>
        }
      />

      {warnings.length > 0 && (
        <Notice icon={<TriangleAlert />} className="mb-4">
          <div className="flex items-start gap-2">
            <ul className="min-w-0 flex-1 list-none space-y-1">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <button type="button" aria-label="Hide warning" onClick={() => setWarnings([])} className="-m-2 grid size-11 shrink-0 place-items-center rounded-xl">
              <X className="size-5" />
            </button>
          </div>
          <p className="mt-1 text-sm">Fix it by tapping that match and picking the right team.</p>
        </Notice>
      )}

      {/* Teams and groups */}
      <Card className="p-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold">{tournament.groups.length ? "Groups" : `Teams (${tTeams.length})`}</h2>
          <Button variant="ghost" className="h-12" onClick={() => setEditingTeams(true)}>
            <Users className="size-4" />
            Change
          </Button>
        </div>
        {tTeams.length === 0 ? (
          <p className="text-muted-foreground">No teams yet. Tap Change to pick the teams.</p>
        ) : tournament.groups.length ? (
          <div className="flex flex-col gap-4">
            {tournament.groups.map((g) => (
              <div key={g.name}>
                <p className="mb-2 font-semibold">Group {g.name}</p>
                <div className="mb-2 flex flex-wrap gap-2">
                  {g.teamIds.map((id) => {
                    const t = teamsById.get(id);
                    return (
                      <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted py-1 pr-3 pl-1 text-sm font-medium">
                        <TeamLogo team={t} size="xs" className="rounded-full" />
                        {t?.name ?? "Team"}
                      </span>
                    );
                  })}
                </div>
                {g.teamIds.length >= 2 &&
                  (groupDone(g.teamIds) ? (
                    <p className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary-soft text-sm font-semibold text-primary-soft-foreground">
                      <Check className="size-4" aria-hidden /> All Group {g.name} matches added
                    </p>
                  ) : (
                    <Button variant="soft" className="h-12 w-full" disabled={pending} onClick={() => createGroup(g.name)}>
                      <CalendarPlus className="size-4" />
                      Create all Group {g.name} matches
                    </Button>
                  ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {tTeams.map((t) => (
              <span key={t.id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted py-1 pr-3 pl-1 text-sm font-medium">
                <TeamLogo team={t} size="xs" className="rounded-full" />
                {t.name}
              </span>
            ))}
          </div>
        )}
      </Card>

      {/* Matches */}
      <SectionTitle>Matches</SectionTitle>
      {fixtures.length === 0 ? (
        <EmptyState
          icon={<Swords />}
          title="No matches yet"
          description={
            tournament.groups.length ? "Tap “Create all Group A matches” above, or add matches one by one." : "Tap “Add match” to add the first match."
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {stages.map((s) => (
            <section key={s.stage}>
              <h3 className="mb-2 text-base font-bold">{s.stage}</h3>
              <ul className="flex flex-col gap-2">
                {s.items.map((f) => (
                  <MatchRow key={f.id} f={f} teamsById={teamsById} onEdit={(fx) => setSheet({ fixture: fx })} onDelete={setDeleting} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* Points table preview */}
      {publicData && publicData.tables.some((t) => t.rows.length > 0) && (
        <>
          <SectionTitle>Points table</SectionTitle>
          <p className="mb-3 text-[15px] text-muted-foreground">
            Pick who goes to the next round: tap <strong className="text-foreground">Add match</strong>, choose the stage (e.g. Semi Final), and pick the
            teams from this table.
          </p>
          <div className="flex flex-col gap-3">
            {publicData.tables.map((tb) => (
              <Card key={tb.groupName ?? "all"} className="overflow-hidden p-0">
                {tb.groupName && <p className="border-b border-border px-3 py-2 font-semibold">Group {tb.groupName}</p>}
                <table className="w-full text-[15px] tabular-nums">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pl-3 text-left font-semibold">Team</th>
                      <th className="w-9 py-2 text-center font-semibold">P</th>
                      <th className="w-9 py-2 text-center font-semibold">W</th>
                      <th className="w-9 py-2 text-center font-semibold">L</th>
                      <th className="w-11 py-2 text-center font-semibold">Pts</th>
                      <th className="w-16 py-2 pr-3 text-right font-semibold">NRR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tb.rows.map((r, i) => {
                      const t = teamsById.get(r.teamId);
                      return (
                        <tr key={r.teamId} className="border-t border-border">
                          <td className="py-2 pl-3">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="w-4 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
                              <TeamLogo team={t} size="xs" />
                              <span className="truncate font-medium">{t?.shortName || t?.name || "Team"}</span>
                              {r.level && r.played > 0 && <Pill className="shrink-0">Level</Pill>}
                            </span>
                          </td>
                          <td className="text-center">{r.played}</td>
                          <td className="text-center">{r.won}</td>
                          <td className="text-center">{r.lost}</td>
                          <td className="text-center font-bold">{r.points}</td>
                          <td className="pr-3 text-right text-sm">{(r.nrr >= 0 ? "+" : "") + r.nrr.toFixed(3)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">NRR = run rate scored minus run rate conceded. Used when points are equal.</p>
        </>
      )}

      {/* Bracket preview */}
      {publicData && publicData.matches.length > 0 && (
        <div className="mt-6">
          <Button variant="outline" size="lg" className="w-full" onClick={() => setShowBracket((v) => !v)} aria-expanded={showBracket}>
            <Network className="size-5" />
            {showBracket ? "Hide bracket" : "Show bracket"}
          </Button>
          {showBracket && <BracketView matches={publicData.matches as PublicMatchCard[]} className="mt-3" />}
        </div>
      )}

      <StickyAction>
        <Button size="lg" onClick={() => setSheet({})} disabled={tTeams.length < 2}>
          <Plus className="size-5" />
          Add match
        </Button>
      </StickyAction>

      {sheet && (
        <FixtureSheet
          key={sheet.fixture?.id ?? "new"}
          tournament={tournament}
          teams={tTeams}
          fixtures={fixtures}
          fixture={sheet.fixture}
          onClose={() => setSheet(null)}
          onWarnings={onWarnings}
        />
      )}

      <Confirm
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete Match ${deleting?.matchNo ?? ""}?`}
        description={
          deleting?.status === "live" || deleting?.status === "innings-break"
            ? "This match is being scored right now. Its score is removed for everyone, and the points table and player stats update. This can't be undone."
            : "Its score and result are removed, and the points table and player stats update. This can't be undone."
        }
        confirmLabel="Delete match"
        icon={<Trash2 className="size-6" />}
        onConfirm={() => {
          const d = deleting;
          if (!d) return;
          run(() => deleteFixtureAction(d.id), {
            success: `Match ${d.matchNo ?? ""} deleted`,
            onOk: (r) => {
              setWarnings(r.warnings);
              setDeleting(null);
            },
          });
        }}
      />

      {editing && (
        <TournamentSettingsSheet
          tournament={tournament}
          playedCount={fixtures.filter((f) => f.status !== "scheduled").length}
          onClose={() => setEditing(false)}
          onDeleted={() => router.push("/admin/tournaments")}
        />
      )}

      {editingTeams && (
        <TeamsGroupsSheet tournament={tournament} allTeams={allTeams} fixtures={fixtures} onClose={() => setEditingTeams(false)} />
      )}
    </>
  );
}

function TournamentSettingsSheet({
  tournament,
  playedCount,
  onClose,
  onDeleted,
}: {
  tournament: Tournament;
  playedCount: number;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(tournament.name);
  const [rules, setRules] = useState<MatchRules>(tournament.rules);
  const [finished, setFinished] = useState(tournament.status === "completed");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { run, pending } = useAdminAction();

  function save(e?: React.FormEvent) {
    e?.preventDefault();
    const rulesChanged = JSON.stringify(rules) !== JSON.stringify(tournament.rules);
    const status = finished ? "completed" : tournament.status === "completed" ? "live" : undefined;
    run(
      () =>
        updateTournamentAction(tournament.id, {
          ...(name.trim() !== tournament.name ? { name: name.trim() } : {}),
          ...(rulesChanged ? { rules } : {}),
          ...(status && status !== tournament.status ? { status } : {}),
        }),
      { success: "Tournament saved", onOk: onClose },
    );
  }

  return (
    <>
      <Modal
        open
        onOpenChange={(o) => !o && onClose()}
        title="Tournament settings"
        description="New rules apply to matches that have not started."
        footer={
          <Button size="lg" className="w-full" onClick={() => save()} disabled={pending || !name.trim()}>
            Save
          </Button>
        }
      >
        <form onSubmit={save} className="flex flex-col gap-5 pt-1">
          <div>
            <FieldLabel htmlFor="t-name">Name</FieldLabel>
            <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          <RulesEditor rules={rules} onChange={setRules} />
          <ToggleRow label="Tournament finished" hint="Shows it as finished to everyone." checked={finished} onChange={setFinished} />
          <Button variant="danger-soft" className="self-start" onClick={() => setConfirmDelete(true)} disabled={pending}>
            <Trash2 className="size-4" />
            Delete tournament
          </Button>
          <button type="submit" hidden />
        </form>
      </Modal>
      <Confirm
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${tournament.name}?`}
        description={`The tournament and all its matches are deleted${
          playedCount ? `, including ${plural(playedCount, "match", "matches")} already played and their scores` : ""
        }. Teams and players stay. This can't be undone.`}
        confirmLabel="Delete tournament"
        icon={<Trash2 className="size-6" />}
        onConfirm={() => run(() => deleteTournamentAction(tournament.id), { success: "Tournament deleted", onOk: onDeleted })}
      />
    </>
  );
}

function TeamsGroupsSheet({
  tournament,
  allTeams,
  fixtures,
  onClose,
}: {
  tournament: Tournament;
  allTeams: PickTeam[];
  fixtures: FixtureView[];
  onClose: () => void;
}) {
  const [teamIds, setTeamIds] = useState<string[]>(tournament.teamIds);
  const [groups, setGroups] = useState<GroupInput[]>(tournament.groups);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { run, pending } = useAdminAction();
  const picked = allTeams.filter((t) => teamIds.includes(t.id));

  // Teams taken out, and their matches that will be deleted with them.
  const removed = tournament.teamIds.filter((id) => !teamIds.includes(id));
  const lostMatches = fixtures.filter((f) => removed.some((id) => f.sideA.teamId === id || f.sideB.teamId === id));
  const removedNames = removed.map((id) => allTeams.find((t) => t.id === id)?.name ?? "a team").join(", ");

  function toggle(id: string) {
    setTeamIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    setGroups((gs) => gs.map((g) => ({ ...g, teamIds: g.teamIds.filter((x) => x !== id) })));
  }

  function trySave() {
    if (lostMatches.length) setConfirmRemove(true);
    else save();
  }

  function save() {
    const cleanGroups = groups
      .map((g) => ({ name: g.name, teamIds: g.teamIds.filter((id) => teamIds.includes(id)) }))
      .filter((g) => g.teamIds.length > 0);
    run(
      async () => {
        const a = await setTournamentTeamsAction(tournament.id, teamIds);
        if (!a.ok) return a;
        return setGroupsAction(tournament.id, cleanGroups);
      },
      { success: "Teams and groups saved", onOk: onClose },
    );
  }

  const played = lostMatches.filter((f) => f.status !== "scheduled").length;
  return (
    <>
      <Modal
        open
        onOpenChange={(o) => !o && onClose()}
        title="Teams and groups"
        description="Add or remove teams any time."
        footer={
          <Button size="lg" className="w-full" onClick={trySave} disabled={pending}>
            Save
          </Button>
        }
      >
        <div className="flex flex-col gap-5 pt-1">
          <div>
            <p className="mb-2 text-sm font-semibold">Teams in this tournament ({teamIds.length})</p>
            <TeamPicker label="Teams in this tournament" teams={allTeams} selected={teamIds} onToggle={toggle} />
          </div>
          <GroupsEditor teams={picked} groups={groups} onChange={setGroups} />
        </div>
      </Modal>
      <Confirm
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${removedNames}?`}
        description={`${plural(lostMatches.length, "match", "matches")} of ${removedNames} ${lostMatches.length === 1 ? "is" : "are"} deleted too (${lostMatches
          .map((f) => `Match ${f.matchNo}`)
          .join(", ")})${played ? `, including ${played} already played` : ""}. This can't be undone.`}
        confirmLabel="Remove and delete matches"
        icon={<Trash2 className="size-6" />}
        onConfirm={save}
      />
    </>
  );
}
