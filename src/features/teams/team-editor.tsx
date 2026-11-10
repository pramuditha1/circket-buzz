"use client";

import {
  ArrowLeft,
  Crown,
  Palette,
  Plus,
  Search,
  Shield,
  Trash2,
  TriangleAlert,
  UserMinus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { GlovesIcon, ROLE_META } from "@/components/cricket-icons";
import { RoleChip } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Input, Pill, Skeleton } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import { usePlayerTeamsIndex, usePlayers, useTeam } from "@/data/hooks";
import { nextRole, updatePlayer } from "@/data/repositories/players";
import {
  addToSquad,
  createPlayersInSquad,
  removeFromSquad,
  removeTeam,
  toggleCaptain,
  toggleKeeper,
  updateTeam,
} from "@/data/repositories/teams";
import { PLAYER_ROLES, type Player, type PlayerRole, type Team } from "@/domain/types";
import { BulkAddModal, QuickAddBar } from "@/features/players/quick-add";
import { TeamDesignModal } from "@/features/teams/team-design-modal";
import { teamColour } from "@/lib/palette";
import { cn, plural } from "@/lib/utils";

export function TeamEditor() {
  const id = useSearchParams().get("id");
  const team = useTeam(id);

  if (team === undefined) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (team === null) {
    return (
      <EmptyState
        icon={<Shield />}
        title="Team not found"
        description="It may have been removed, or the link is from another device."
        action={
          <Button asChild>
            <Link href="/teams">Back to teams</Link>
          </Button>
        }
      />
    );
  }
  return <TeamEditorLoaded team={team} />;
}

function TeamEditorLoaded({ team }: { team: Team }) {
  const router = useRouter();
  const players = usePlayers();
  const teamIndex = usePlayerTeamsIndex();
  const [designOpen, setDesignOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [query, setQuery] = useState("");
  const c = teamColour(team.colour);

  const byId = useMemo(() => new Map((players ?? []).map((p) => [p.id, p])), [players]);
  const squad = team.playerIds.map((pid) => byId.get(pid)).filter((p): p is Player => !!p);

  const pool = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (players ?? [])
      .filter((p) => !team.playerIds.includes(p.id) && (!q || p.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        // Free agents first, then alphabetical.
        const ta = teamIndex?.get(a.id)?.length ?? 0;
        const tb = teamIndex?.get(b.id)?.length ?? 0;
        return ta - tb || a.name.localeCompare(b.name);
      });
  }, [players, team.playerIds, query, teamIndex]);

  const roleCounts = PLAYER_ROLES.map((r) => ({ role: r, n: squad.filter((p) => p.role === r).length }));

  async function addNew(name: string, role: PlayerRole) {
    await createPlayersInSquad(team.id, [name], role);
    toast.success(`${name} joined ${team.name}`);
  }

  async function addMany(names: string[], role: PlayerRole) {
    await createPlayersInSquad(team.id, names, role);
    toast.success(`${plural(names.length, "player")} joined ${team.name}`);
  }

  async function addFromPool(p: Player) {
    await addToSquad(team.id, p.id);
    toast.success(`${p.name} joined ${team.name}`, {
      action: { label: "Undo", onClick: () => void removeFromSquad(team.id, p.id) },
    });
  }

  async function dropFromSquad(p: Player) {
    await removeFromSquad(team.id, p.id);
    toast(`${p.name} left the squad`, {
      action: { label: "Undo", onClick: () => void addToSquad(team.id, p.id) },
    });
  }

  async function doRemoveTeam() {
    const result = await removeTeam(team.id);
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

      {/* Identity */}
      <Card className="overflow-hidden">
        <div className="h-24 sm:h-28" style={{ background: `linear-gradient(120deg, ${c.bg}, ${c.bg}80)` }} />
        <div className="-mt-12 flex flex-wrap items-end gap-4 px-5 pb-5 sm:-mt-14 sm:px-6">
          <TeamBadge colour={team.colour} icon={team.icon} size="xl" className="ring-4 ring-surface" />
          <div className="min-w-0 flex-1 pb-1">
            <h1 className="truncate text-2xl font-extrabold tracking-tight sm:text-3xl">{team.name}</h1>
            <p className="font-mono text-sm font-semibold tracking-widest text-muted-foreground">{team.shortName}</p>
          </div>
          <div className="flex gap-2 pb-1">
            <Button variant="outline" onClick={() => setDesignOpen(true)}>
              <Palette className="size-5" /> Edit look
            </Button>
            <Button variant="danger-soft" size="icon" aria-label="Remove team" onClick={() => setConfirmRemove(true)}>
              <Trash2 className="size-5" />
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
        {/* Squad */}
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

          <QuickAddBar
            onAdd={addNew}
            onPasteList={() => setBulkOpen(true)}
            placeholder={`Add a new player to ${team.shortName || team.name}`}
          />

          {!players ? (
            <Skeleton className="h-60" />
          ) : squad.length === 0 ? (
            <EmptyState
              icon={<Users />}
              title="No players yet"
              description="Type names above, paste a list, or tap players from your pool."
            />
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
              {squad.map((p, i) => (
                <SquadRow
                  key={p.id}
                  index={i + 1}
                  player={p}
                  captain={team.captainId === p.id}
                  keeper={team.keeperId === p.id}
                  onCaptain={() => toggleCaptain(team.id, p.id)}
                  onKeeper={() => toggleKeeper(team.id, p.id)}
                  onRemove={() => dropFromSquad(p)}
                />
              ))}
            </ul>
          )}
        </section>

        {/* Player pool */}
        <section aria-labelledby="pool-title" className="space-y-3 lg:sticky lg:top-6">
          <h2 id="pool-title" className="text-xl font-bold">
            Add from player pool
          </h2>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search player pool"
              placeholder="Search players"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 pl-10"
            />
          </div>
          {players && pool.length === 0 ? (
            <p className="rounded-3xl border-2 border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              {query ? "No players match." : "Everyone in your pool is already in this squad."}
            </p>
          ) : (
            <ul className="max-h-[60vh] space-y-2 overflow-y-auto pr-1" aria-label="Players you can add">
              {pool.map((p) => {
                const others = teamIndex?.get(p.id) ?? [];
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => addFromPool(p)}
                      className="group flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 text-left transition hover:border-primary hover:bg-primary-soft/40"
                    >
                      <PlayerAvatar id={p.id} name={p.name} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {(() => {
                            const { Icon, label } = ROLE_META[p.role];
                            return (
                              <>
                                <Icon className="size-3.5" /> {label}
                              </>
                            );
                          })()}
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
        initial={{ name: team.name, shortName: team.shortName, colour: team.colour, icon: team.icon }}
        onSave={async (d) => {
          try {
            await updateTeam(team.id, d);
            setDesignOpen(false);
            toast.success("Team updated");
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
      <BulkAddModal open={bulkOpen} onOpenChange={setBulkOpen} onSubmit={addMany} title={`Paste ${team.name} squad`} />
      <Confirm
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${team.name}?`}
        description="The team is deleted, but its players stay in your player pool. A team that has played in a tournament is archived instead."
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
  captain,
  keeper,
  onCaptain,
  onKeeper,
  onRemove,
}: {
  index: number;
  player: Player;
  captain: boolean;
  keeper: boolean;
  onCaptain: () => void;
  onKeeper: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-3 p-3">
      <span className="hidden w-5 text-right text-sm font-semibold text-muted-foreground tabular-nums sm:block">{index}</span>
      <PlayerAvatar id={player.id} name={player.name} size="md" captain={captain} keeper={keeper} />
      {/* On narrow screens the action buttons wrap under the name instead of squeezing it. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-semibold">{player.name}</p>
          <RoleChip role={player.role} onCycle={() => updatePlayer(player.id, { role: nextRole(player.role) })} />
        </div>
        <div className="ml-auto flex items-center gap-1">
          <ToggleIcon
            pressed={captain}
            onClick={onCaptain}
            label={captain ? `${player.name} is captain` : `Make ${player.name} captain`}
            activeClass="bg-amber-400 text-amber-950"
          >
            <Crown className="size-5" />
          </ToggleIcon>
          <ToggleIcon
            pressed={keeper}
            onClick={onKeeper}
            label={keeper ? `${player.name} is wicket-keeper` : `Make ${player.name} wicket-keeper`}
            activeClass="bg-sky-500 text-white"
          >
            <GlovesIcon size={20} />
          </ToggleIcon>
          <Button
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label={`Remove ${player.name} from squad`}
            title="Remove from squad"
          >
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
