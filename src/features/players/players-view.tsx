"use client";

import { Archive, Pencil, Search, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ROLE_META } from "@/components/cricket-icons";
import { RoleChip } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { EmptyState, Input, PageHeader, Skeleton } from "@/components/ui/misc";
import { usePlayerTeamsIndex, usePlayers } from "@/data/hooks";
import { createPlayer, createPlayers, nextRole, updatePlayer } from "@/data/repositories/players";
import { PLAYER_ROLES, type Player, type PlayerRole } from "@/domain/types";
import { BulkAddModal, QuickAddBar } from "@/features/players/quick-add";
import { PlayerEditorModal } from "@/features/players/player-editor";
import { cn, plural } from "@/lib/utils";

type RoleFilter = "all" | PlayerRole;

export function PlayersView() {
  const [showArchived, setShowArchived] = useState(false);
  const players = usePlayers(true);
  const teamIndex = usePlayerTeamsIndex();
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const active = useMemo(() => (players ?? []).filter((p) => !p.archived), [players]);
  const archivedCount = (players?.length ?? 0) - active.length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (players ?? []).filter(
      (p) =>
        p.archived === showArchived &&
        (roleFilter === "all" || p.role === roleFilter) &&
        (!q || p.name.toLowerCase().includes(q)),
    );
  }, [players, query, roleFilter, showArchived]);

  const editing = players?.find((p) => p.id === editingId) ?? null;

  async function addOne(name: string, role: PlayerRole) {
    try {
      await createPlayer({ name, role });
      toast.success(`${name} added`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function addMany(names: string[], role: PlayerRole) {
    await createPlayers(names, role);
    toast.success(`${plural(names.length, "player")} added`);
  }

  return (
    <>
      <PageHeader
        icon={<Users />}
        title="Players"
        subtitle={players ? `${plural(active.length, "player")} in your pool` : "Loading…"}
      />

      <QuickAddBar onAdd={addOne} onPasteList={() => setBulkOpen(true)} />

      {/* Filters */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search players"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-11 pl-10"
          />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter by role">
          <FilterChip active={roleFilter === "all"} onClick={() => setRoleFilter("all")}>
            All
          </FilterChip>
          {PLAYER_ROLES.map((r) => {
            const { Icon, label } = ROLE_META[r];
            return (
              <FilterChip key={r} active={roleFilter === r} onClick={() => setRoleFilter(r)}>
                <Icon className="size-4" /> {label}
              </FilterChip>
            );
          })}
          {archivedCount > 0 && (
            <FilterChip active={showArchived} onClick={() => setShowArchived((v) => !v)}>
              <Archive className="size-4" /> Archived ({archivedCount})
            </FilterChip>
          )}
        </div>
      </div>

      {/* Grid */}
      <div className="mt-5">
        {!players ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        ) : active.length === 0 && !showArchived ? (
          <EmptyState
            icon={<Users />}
            title="Your player pool is empty"
            description="Type a name above and press Enter, or paste a whole list at once. You can also add players straight into a team."
          />
        ) : visible.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground">No players match these filters.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((p) => (
              <PlayerCard
                key={p.id}
                player={p}
                teams={teamIndex?.get(p.id) ?? []}
                onEdit={() => setEditingId(p.id)}
              />
            ))}
          </ul>
        )}
      </div>

      <BulkAddModal open={bulkOpen} onOpenChange={setBulkOpen} onSubmit={addMany} />
      <PlayerEditorModal player={editing} onOpenChange={(o) => !o && setEditingId(null)} />
    </>
  );
}

function PlayerCard({
  player,
  teams,
  onEdit,
}: {
  player: Player;
  teams: { id: string; name: string; colour: string; icon: string }[];
  onEdit: () => void;
}) {
  return (
    <li className="flex items-center gap-3 rounded-3xl border border-border bg-surface p-3 shadow-card">
      <PlayerAvatar id={player.id} name={player.name} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {player.name}
          {player.jerseyNo !== undefined && (
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">#{player.jerseyNo}</span>
          )}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <RoleChip
            role={player.role}
            onCycle={player.archived ? undefined : () => updatePlayer(player.id, { role: nextRole(player.role) })}
          />
          {teams.map((t) => (
            <span key={t.id} title={t.name}>
              <TeamBadge colour={t.colour} icon={t.icon} size="xs" label={t.name} />
            </span>
          ))}
        </div>
      </div>
      <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${player.name}`}>
        <Pencil className="size-5" />
      </Button>
    </li>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-surface text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
