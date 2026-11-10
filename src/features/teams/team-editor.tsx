"use client";

import { ArrowLeft, CircleAlert, Crown, Pencil, Plus, Search, Trash2, TriangleAlert, UserMinus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { GlovesIcon, ROLE_META } from "@/components/cricket-icons";
import { ClassificationPill, RoleChip } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Input, Pill } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import type { PlayerRow } from "@/db/schema";
import { ageOn, eligibilityIssues, todayIso, type EligibilityIssue } from "@/domain/classification";
import { nextRole } from "@/domain/defaults";
import { PLAYER_ROLES, type PlayerRole } from "@/domain/types";
import { PlayerEditorModal } from "@/features/players/player-editor";
import { BulkAddModal, QuickAddBar } from "@/features/players/quick-add";
import type { TeamChip } from "@/features/players/players-view";
import { TeamDesignModal } from "@/features/teams/team-design-modal";
import { call, settle } from "@/lib/act";
import { teamColour } from "@/lib/palette";
import { cn, plural } from "@/lib/utils";
import {
  addToSquadAction,
  createPlayersInSquadAction,
  removeFromSquadAction,
  removeTeamAction,
  toggleCaptainAction,
  toggleKeeperAction,
  updatePlayerAction,
  updateTeamAction,
} from "@/server/actions";
import type { TeamWithSquad } from "@/server/services/teams";

export function TeamEditor({
  team,
  players,
  teamIndex,
  teams,
}: {
  team: TeamWithSquad;
  players: PlayerRow[];
  teamIndex: Record<string, string[]>;
  teams: TeamChip[];
}) {
  const router = useRouter();
  const [designOpen, setDesignOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const c = teamColour(team.colour);
  const today = todayIso();
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const squad = team.playerIds.map((pid) => byId.get(pid)).filter((p): p is PlayerRow => !!p);
  const issues = (p: PlayerRow) => eligibilityIssues(p, team, today);
  const squadIssues = squad.map((p) => issues(p));
  const errorCount = squadIssues.filter((list) => list.some((i) => i.severity === "error")).length;
  const warnCount = squadIssues.filter((list) => list.length > 0 && list.every((i) => i.severity === "warning")).length;

  const q = query.trim().toLowerCase();
  const pool = players
      .filter((p) => !p.archived && !team.playerIds.includes(p.id) && (!q || p.name.toLowerCase().includes(q)))
      .map((p) => ({ p, issues: eligibilityIssues(p, team, today), others: teamIndex[p.id]?.length ?? 0 }))
      .sort(
        (a, b) =>
          Number(a.issues.some((i) => i.severity === "error")) - Number(b.issues.some((i) => i.severity === "error")) ||
          a.others - b.others ||
          a.p.name.localeCompare(b.p.name),
      );

  const roleCounts = PLAYER_ROLES.map((r) => ({ role: r, n: squad.filter((p) => p.role === r).length }));

  async function addNew(name: string, role: PlayerRole) {
    return (await settle(createPlayersInSquadAction(team.id, [name], { role }), { success: `${name} joined ${team.name}` })).ok;
  }

  async function addFromPool(p: PlayerRow) {
    const r = await settle(addToSquadAction(team.id, p.id));
    if (r.ok)
      toast.success(`${p.name} joined ${team.name}`, {
        action: { label: "Undo", onClick: () => void settle(removeFromSquadAction(team.id, p.id)) },
      });
  }

  async function dropFromSquad(p: PlayerRow) {
    const r = await settle(removeFromSquadAction(team.id, p.id));
    if (r.ok)
      toast(`${p.name} left the squad`, {
        action: { label: "Undo", onClick: () => void settle(addToSquadAction(team.id, p.id)) },
      });
  }

  async function doRemoveTeam() {
    const result = await call(removeTeamAction(team.id));
    if (!result) return;
    toast.success(result === "deleted" ? `${team.name} removed` : `${team.name} archived`, {
      description: result === "deleted" ? "Players are still in your player pool." : "It has played, so it's kept for stats.",
    });
    router.push("/teams");
  }

  return (
    <div className="space-y-6">
      <Link href="/teams" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All teams
      </Link>

      <Card className="overflow-hidden">
        <div className="h-24 sm:h-28" style={{ background: `linear-gradient(120deg, ${c.bg}, ${c.bg}80)` }} />
        <div className="-mt-12 flex flex-wrap items-end gap-4 px-5 pb-5 sm:-mt-14 sm:px-6">
          <TeamBadge colour={team.colour} icon={team.icon} size="xl" className="ring-4 ring-surface" />
          <div className="min-w-0 flex-1 pb-1">
            <h1 className="truncate text-2xl font-extrabold tracking-tight sm:text-3xl">{team.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold tracking-widest text-muted-foreground">{team.shortName}</span>
              <ClassificationPill category={team.category} ageGroupKey={team.ageGroup} />
            </div>
          </div>
          <div className="flex gap-2 pb-1">
            <Button variant="outline" onClick={() => setDesignOpen(true)}>
              <Pencil className="size-5" /> Edit team
            </Button>
            <Button variant="danger-soft" size="icon" aria-label="Remove team" onClick={() => setConfirmRemove(true)}>
              <Trash2 className="size-5" />
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
        <section aria-labelledby="squad-title" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="squad-title" className="mr-2 text-xl font-bold">
              Squad <span className="text-muted-foreground">· {squad.length}</span>
            </h2>
            {roleCounts
              .filter((r) => r.n > 0)
              .map(({ role, n }) => {
                const { Icon, label } = ROLE_META[role];
                return (
                  <Pill key={role} title={label}>
                    <Icon /> {n} <span className="sr-only">{label}</span>
                  </Pill>
                );
              })}
            {squad.length > 0 && !team.captainId && (
              <Pill className="bg-warning-soft text-warning-soft-foreground">
                <TriangleAlert /> No captain
              </Pill>
            )}
            {squad.length > 0 && !team.keeperId && (
              <Pill className="bg-warning-soft text-warning-soft-foreground">
                <TriangleAlert /> No keeper
              </Pill>
            )}
          </div>

          {(errorCount > 0 || warnCount > 0) && (
            <div
              role="status"
              className={cn(
                "flex gap-3 rounded-2xl p-3 text-sm",
                errorCount ? "bg-accent-soft text-accent-soft-foreground" : "bg-warning-soft text-warning-soft-foreground",
              )}
            >
              <CircleAlert className="size-5 shrink-0" />
              <p>
                {errorCount > 0 && <strong>{plural(errorCount, "player")} not eligible</strong>}
                {errorCount > 0 && warnCount > 0 && " · "}
                {warnCount > 0 && `${plural(warnCount, "player")} missing gender or date of birth`}. Ages are checked as of today; tournaments use
                their own cut-off date. Tap a player to fix their details.
              </p>
            </div>
          )}

          <QuickAddBar onAdd={addNew} onPasteList={() => setBulkOpen(true)} placeholder={`Add a new player to ${team.shortName || team.name}`} />

          {squad.length === 0 ? (
            <EmptyState icon={<Users />} title="No players yet" description="Type names above, paste a list, or tap players from your pool." />
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
              {squad.map((p, i) => (
                <SquadRow
                  key={p.id}
                  index={i + 1}
                  player={p}
                  issues={squadIssues[i]}
                  captain={team.captainId === p.id}
                  keeper={team.keeperId === p.id}
                  onEdit={() => setEditingId(p.id)}
                  onCaptain={() => void settle(toggleCaptainAction(team.id, p.id))}
                  onKeeper={() => void settle(toggleKeeperAction(team.id, p.id))}
                  onRemove={() => dropFromSquad(p)}
                />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="pool-title" className="space-y-3 lg:sticky lg:top-6">
          <h2 id="pool-title" className="text-xl font-bold">
            Add from player pool
          </h2>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search player pool" placeholder="Search players" value={query} onChange={(e) => setQuery(e.target.value)} className="h-11 pl-10" />
          </div>
          {pool.length === 0 ? (
            <p className="rounded-3xl border-2 border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              {query ? "No players match." : "Everyone in your pool is already in this squad."}
            </p>
          ) : (
            <ul className="max-h-[60vh] space-y-2 overflow-y-auto pr-1" aria-label="Players you can add">
              {pool.map(({ p, issues: iss }) => {
                const others = (teamIndex[p.id] ?? []).map((tid) => teamById.get(tid)).filter(Boolean) as TeamChip[];
                const blocked = iss.some((x) => x.severity === "error");
                const { Icon, label } = ROLE_META[p.role];
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => addFromPool(p)}
                      className={cn(
                        "group flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 text-left transition hover:border-primary hover:bg-primary-soft/40",
                        blocked && "opacity-60",
                      )}
                    >
                      <PlayerAvatar id={p.id} name={p.name} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <Icon className="size-3.5" /> {label}
                          {p.dateOfBirth && <span>· {ageOn(p.dateOfBirth, today)}y</span>}
                          {iss[0] && (
                            <span className={iss[0].severity === "error" ? "text-accent" : "text-warning"}>· {iss[0].message}</span>
                          )}
                          {others.length > 0 && (
                            <span className="inline-flex items-center gap-1">
                              · also in
                              {others.map((t) => (
                                <TeamBadge key={t.id} colour={t.colour} icon={t.icon} size="xs" label={t.name} className="size-5 rounded-md [&_svg]:size-3" />
                              ))}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="grid size-9 place-items-center rounded-full bg-primary-soft text-primary-soft-foreground transition group-hover:bg-primary group-hover:text-primary-foreground">
                        <Plus className="size-5" />
                        <span className="sr-only">Add {p.name}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <TeamDesignModal
        open={designOpen}
        onOpenChange={setDesignOpen}
        mode="edit"
        initial={{ name: team.name, shortName: team.shortName, colour: team.colour, icon: team.icon, category: team.category, ageGroup: team.ageGroup }}
        onSave={async (d) => {
          if ((await settle(updateTeamAction(team.id, d), { success: "Team updated" })).ok) setDesignOpen(false);
        }}
      />
      <BulkAddModal
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        title={`Paste ${team.name} squad`}
        onSubmit={async (names, role) =>
          (await settle(createPlayersInSquadAction(team.id, names, { role }), { success: (n) => `${plural(n, "player")} joined ${team.name}` })).ok
        }
      />
      <PlayerEditorModal player={players.find((p) => p.id === editingId) ?? null} onOpenChange={(o) => !o && setEditingId(null)} />
      <Confirm
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${team.name}?`}
        description="The team is deleted, but its players stay in your player pool. A team that has played is archived instead."
        confirmLabel="Remove team"
        icon={<Trash2 className="size-6" />}
        onConfirm={doRemoveTeam}
      />
    </div>
  );
}

function SquadRow({
  index,
  player,
  issues,
  captain,
  keeper,
  onEdit,
  onCaptain,
  onKeeper,
  onRemove,
}: {
  index: number;
  player: PlayerRow;
  issues: EligibilityIssue[];
  captain: boolean;
  keeper: boolean;
  onEdit: () => void;
  onCaptain: () => void;
  onKeeper: () => void;
  onRemove: () => void;
}) {
  const error = issues.find((i) => i.severity === "error");
  const warn = issues[0];
  return (
    <li className="flex items-center gap-3 p-3">
      <span className="hidden w-5 text-right text-sm font-semibold text-muted-foreground tabular-nums sm:block">{index}</span>
      <button type="button" onClick={onEdit} aria-label={`Edit ${player.name}`} className="rounded-full">
        <PlayerAvatar id={player.id} name={player.name} size="md" captain={captain} keeper={keeper} />
      </button>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-40">
          <button type="button" onClick={onEdit} className="block max-w-full truncate text-left font-semibold hover:underline">
            {player.name}
          </button>
          <div className="flex flex-wrap items-center gap-1.5">
            <RoleChip role={player.role} onCycle={() => void settle(updatePlayerAction(player.id, { role: nextRole(player.role) }))} />
            {warn && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-xs font-medium",
                  error ? "text-accent" : "text-warning",
                )}
              >
                {error ? <CircleAlert className="size-3.5" /> : <TriangleAlert className="size-3.5" />}
                {(error ?? warn).message}
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <ToggleIcon pressed={captain} onClick={onCaptain} label={captain ? `${player.name} is captain` : `Make ${player.name} captain`} activeClass="bg-amber-400 text-amber-950">
            <Crown className="size-5" />
          </ToggleIcon>
          <ToggleIcon pressed={keeper} onClick={onKeeper} label={keeper ? `${player.name} is wicket-keeper` : `Make ${player.name} wicket-keeper`} activeClass="bg-sky-500 text-white">
            <GlovesIcon size={20} />
          </ToggleIcon>
          <Button variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${player.name} from squad`} title="Remove from squad">
            <UserMinus className="size-5" />
          </Button>
        </div>
      </div>
    </li>
  );
}

function ToggleIcon({
  pressed,
  onClick,
  label,
  activeClass,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  label: string;
  activeClass: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "grid size-11 place-items-center rounded-xl transition active:scale-95",
        pressed ? activeClass : "text-muted-foreground/60 hover:bg-surface-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
