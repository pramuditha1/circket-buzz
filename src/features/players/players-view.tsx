"use client";

import { Archive, Mars, Pencil, Search, Users, Venus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ROLE_META } from "@/components/cricket-icons";
import { RoleChip } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { EmptyState, Input, PageHeader } from "@/components/ui/misc";
import type { PlayerRow } from "@/db/schema";
import { ageOn, todayIso } from "@/domain/classification";
import { nextRole } from "@/domain/defaults";
import { PLAYER_ROLES, type PlayerRole } from "@/domain/types";
import { BulkAddModal, QuickAddBar } from "@/features/players/quick-add";
import { PlayerEditorModal } from "@/features/players/player-editor";
import { settle } from "@/lib/act";
import { cn, plural } from "@/lib/utils";
import { createPlayerAction, createPlayersAction, updatePlayerAction } from "@/server/actions";

export interface TeamChip {
  id: string;
  name: string;
  colour: string;
  icon: string;
}

type RoleFilter = "all" | PlayerRole | "female" | "male" | "free";

export function PlayersView({
  players,
  teamIndex,
  teams,
}: {
  players: PlayerRow[];
  teamIndex: Record<string, string[]>;
  teams: TeamChip[];
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RoleFilter>("all");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const active = players.filter((p) => !p.archived);
  const archivedCount = players.length - active.length;
  const today = todayIso();
  const freeCount = active.filter((p) => !teamIndex[p.id]?.length).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return players.filter(
      (p) =>
        p.archived === showArchived &&
        (filter === "all" ||
          p.role === filter ||
          (filter === "free" && !(teamIndex[p.id]?.length)) ||
          ((filter === "female" || filter === "male") && p.gender === filter)) &&
        (!q || p.name.toLowerCase().includes(q)),
    );
  }, [players, query, filter, showArchived, teamIndex]);

  const editing = players.find((p) => p.id === editingId) ?? null;

  return (
    <>
      <PageHeader icon={<Users />} title="Players" subtitle={`${plural(active.length, "player")} in your pool`} />

      <QuickAddBar
        onAdd={async (name, role) => (await settle(createPlayerAction({ name, role }), { success: `${name} added` })).ok}
        onPasteList={() => setBulkOpen(true)}
      />

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search players" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="h-11 pl-10" />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter players">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")}>
            All
          </FilterChip>
          {PLAYER_ROLES.map((r) => {
            const { Icon, label } = ROLE_META[r];
            return (
              <FilterChip key={r} active={filter === r} onClick={() => setFilter(r)}>
                <Icon className="size-4" /> {label}
              </FilterChip>
            );
          })}
          <FilterChip active={filter === "free"} onClick={() => setFilter("free")}>
            <Users className="size-4" /> No team ({freeCount})
          </FilterChip>
          <FilterChip active={filter === "female"} onClick={() => setFilter("female")}>
            <Venus className="size-4" /> Girls / Women
          </FilterChip>
          <FilterChip active={filter === "male"} onClick={() => setFilter("male")}>
            <Mars className="size-4" /> Boys / Men
          </FilterChip>
          {archivedCount > 0 && (
            <FilterChip active={showArchived} onClick={() => setShowArchived((v) => !v)}>
              <Archive className="size-4" /> Archived ({archivedCount})
            </FilterChip>
          )}
        </div>
      </div>

      <div className="mt-5">
        {active.length === 0 && !showArchived ? (
          <EmptyState
            icon={<Users />}
            title="Your player pool is empty"
            description="Type a name above and press Enter, or paste a whole list. You can also add players straight into a team."
          />
        ) : visible.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground">No players match these filters.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-3xl border border-border bg-surface p-3 shadow-card">
                <Link href={`/players/${p.id}`} aria-label={`${p.name} profile`}>
                  <PlayerAvatar id={p.id} name={p.name} size="md" />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {p.name}
                    {p.jerseyNo !== null && <span className="ml-1.5 text-sm font-normal text-muted-foreground">#{p.jerseyNo}</span>}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <RoleChip
                      role={p.role}
                      onCycle={p.archived ? undefined : () => void settle(updatePlayerAction(p.id, { role: nextRole(p.role) }))}
                    />
                    {p.gender && (
                      <span className="text-muted-foreground" title={p.gender === "female" ? "Female" : "Male"}>
                        {p.gender === "female" ? <Venus className="size-4" /> : <Mars className="size-4" />}
                      </span>
                    )}
                    {p.dateOfBirth && <span className="text-xs text-muted-foreground">{ageOn(p.dateOfBirth, today)}y</span>}
                    {(teamIndex[p.id] ?? []).map((tid) => {
                      const t = teamById.get(tid);
                      return t ? (
                        <span key={tid} className="inline-flex items-center gap-1 text-xs text-muted-foreground" title={t.name}>
                          <TeamBadge colour={t.colour} icon={t.icon} size="xs" />
                          <span className="max-w-24 truncate">{t.name}</span>
                        </span>
                      ) : null;
                    })}
                  </div>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setEditingId(p.id)} aria-label={`Edit ${p.name}`}>
                  <Pencil className="size-5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <BulkAddModal
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onSubmit={async (names, role) =>
          (await settle(createPlayersAction(names, { role }), { success: (n) => `${plural(n, "player")} added` })).ok
        }
      />
      <PlayerEditorModal player={editing} onOpenChange={(o) => !o && setEditingId(null)} />
    </>
  );
}

export function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
