"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, ClipboardList, Pencil, Star, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { GlovesIcon } from "@/components/cricket-icons";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import type { Player, Team } from "@/contracts/models";
import { SectionTitle } from "@/features/admin/ui/layout";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { QuickAddBar } from "@/features/players/quick-add";
import { PlayerEditorModal } from "@/features/players/player-editor";
import { cn } from "@/lib/utils";
import {
  addPlayerToTeamAction,
  createPlayersInTeamAction,
  reorderTeamAction,
  toggleCaptainAction,
  toggleKeeperAction,
} from "@/server/actions/teams";
import { createPlayerAction } from "@/server/actions/players";
import { TeamFormSheet } from "./team-form-sheet";

/** A player who is not in this team (in another team, or in none). */
export interface OtherPlayer {
  id: string;
  name: string;
  teamId: string | null;
  teamName: string | null;
}

const lower = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function AdminTeamEditor({ team, players, others }: { team: Team; players: Player[]; others: OtherPlayer[] }) {
  const router = useRouter();
  const { run, pending } = useAdminAction();
  const [editingTeam, setEditingTeam] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [moveAsk, setMoveAsk] = useState<{ typed: string; player: OtherPlayer } | null>(null);
  const [reordering, setReordering] = useState(false);

  // Local order so several quick taps on ↑/↓ don't fight with the server refresh.
  const serverIds = players.map((p) => p.id).join(",");
  const [order, setOrder] = useState<{ key: string; ids: string[] }>({ key: serverIds, ids: players.map((p) => p.id) });
  if (order.key !== serverIds && !pending) setOrder({ key: serverIds, ids: players.map((p) => p.id) });
  const byId = new Map(players.map((p) => [p.id, p]));
  const ordered = order.ids.map((id) => byId.get(id)).filter((p): p is Player => !!p);

  /** Typed one name and pressed Enter. */
  function addOne(typed: string, opts: { asNew?: boolean } = {}): boolean {
    const name = typed.replace(/\s+/g, " ").trim();
    if (!name) return false;
    if (players.some((p) => lower(p.name) === lower(name))) {
      toast.error(`${name} is already in ${team.name}.`);
      return false;
    }
    if (!opts.asNew) {
      const same = others.find((o) => lower(o.name) === lower(name));
      if (same?.teamId) {
        setMoveAsk({ typed: name, player: same });
        return true;
      }
      if (same) {
        run(() => addPlayerToTeamAction(team.id, same.id), { success: `${same.name} added` });
        return true;
      }
    }
    run(() => createPlayersInTeamAction(team.id, [name]), { success: `${name} added` });
    return true;
  }

  function addMany(names: string[]) {
    const have = new Set(players.map((p) => lower(p.name)));
    const fresh = names.filter((n) => !have.has(lower(n)));
    const skipped = names.length - fresh.length;
    if (fresh.length === 0) {
      toast.error("Those players are already in the team.");
      return;
    }
    run(() => createPlayersInTeamAction(team.id, fresh), {
      success: `${fresh.length === 1 ? "1 player" : `${fresh.length} players`} added${skipped ? ` (${skipped} already in the team)` : ""}`,
    });
  }

  function addGuest(name: string) {
    run(() => createPlayerAction({ name, teamId: team.id, isGuest: true }), { success: `${name} added as a guest` });
  }

  function move(p: OtherPlayer) {
    setMoveAsk(null);
    run(() => addPlayerToTeamAction(team.id, p.id, true), { success: `${p.name} moved to ${team.name}` });
  }

  function shift(id: string, delta: -1 | 1) {
    const ids = [...order.ids];
    const i = ids.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setOrder({ key: order.key, ids });
    run(() => reorderTeamAction(team.id, ids));
  }

  return (
    <>
      <Card className="p-4">
        <QuickAddBar
          teamName={team.name}
          others={others}
          disabled={pending}
          onAdd={addOne}
          onAddMany={addMany}
          onAddGuest={addGuest}
          onPickOther={(p) => (p.teamId ? setMoveAsk({ typed: p.name, player: p }) : addOne(p.name))}
        />
      </Card>

      <SectionTitle
        action={
          ordered.length > 1 && (
            <Button variant={reordering ? "primary" : "outline"} size="md" className="h-12" onClick={() => setReordering((r) => !r)}>
              <ArrowUpDown className="size-4" />
              {reordering ? "Done" : "Change order"}
            </Button>
          )
        }
      >
        Players ({ordered.length})
      </SectionTitle>

      {ordered.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="No players yet"
          description="Type a name above and press Enter. Or tap “Paste a list” to add many at once."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {ordered.map((p, i) => {
            const isCaptain = team.captainId === p.id;
            const isKeeper = team.keeperId === p.id;
            return (
              <li key={p.id} className="flex min-h-16 items-center gap-1 rounded-2xl border border-border bg-surface py-1.5 pr-1.5 pl-3 shadow-card">
                <span className="w-6 shrink-0 text-sm font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                <button
                  type="button"
                  onClick={() => setEditingPlayer(p)}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-start justify-center rounded-xl px-1 text-left hover:bg-surface-muted"
                  aria-label={`Edit ${p.name}`}
                >
                  <span className="w-full truncate text-[17px] font-medium">{p.name}</span>
                  {(isCaptain || isKeeper || p.isGuest) && (
                    <span className="text-xs font-medium text-muted-foreground">
                      {[isCaptain && "Captain", isKeeper && "Keeper", p.isGuest && "Guest"].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </button>
                {reordering ? (
                  <>
                    <Button variant="outline" size="icon" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => shift(p.id, -1)} className="size-12">
                      <ArrowUp className="size-5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={`Move ${p.name} down`}
                      disabled={i === ordered.length - 1}
                      onClick={() => shift(p.id, 1)}
                      className="size-12"
                    >
                      <ArrowDown className="size-5" />
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-pressed={isCaptain}
                      aria-label={`Captain: ${p.name}`}
                      title="Captain"
                      disabled={pending}
                      onClick={() => run(() => toggleCaptainAction(team.id, p.id), { success: isCaptain ? "Captain removed" : `${p.name} is captain` })}
                      className={cn(
                        "grid size-12 shrink-0 place-items-center rounded-xl transition",
                        isCaptain ? "bg-warning-soft text-warning" : "text-muted-foreground/60 hover:bg-surface-muted",
                      )}
                    >
                      <Star className={cn("size-6", isCaptain && "fill-current")} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={isKeeper}
                      aria-label={`Wicket keeper: ${p.name}`}
                      title="Wicket keeper"
                      disabled={pending}
                      onClick={() => run(() => toggleKeeperAction(team.id, p.id), { success: isKeeper ? "Keeper removed" : `${p.name} is keeper` })}
                      className={cn(
                        "grid size-12 shrink-0 place-items-center rounded-xl transition",
                        isKeeper ? "bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground/60 hover:bg-surface-muted",
                      )}
                    >
                      <GlovesIcon size={24} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {ordered.length > 0 && !reordering && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Star className="size-4" /> Captain
          </span>
          <span className="inline-flex items-center gap-1">
            <GlovesIcon size={16} /> Keeper
          </span>
          <span className="inline-flex items-center gap-1">
            <Pencil className="size-4" /> Tap a name to rename or remove
          </span>
        </p>
      )}

      <div className="mt-8 flex justify-center">
        <Button variant="outline" className="h-12" onClick={() => setEditingTeam(true)}>
          <Pencil className="size-4" />
          Edit team name and colour
        </Button>
      </div>

      <TeamFormSheet
        key={`${team.id}-${team.name}-${team.colour}-${team.shortName}`}
        open={editingTeam}
        onOpenChange={setEditingTeam}
        team={team}
        onRemoved={() => router.push("/admin/teams")}
      />

      {editingPlayer && (
        <PlayerEditorModal
          key={editingPlayer.id}
          player={editingPlayer}
          teamId={team.id}
          open
          onOpenChange={(o) => !o && setEditingPlayer(null)}
        />
      )}

      <Modal
        open={!!moveAsk}
        onOpenChange={(o) => !o && setMoveAsk(null)}
        title={moveAsk ? `Move ${moveAsk.player.name} from ${moveAsk.player.teamName ?? "the other team"}?` : ""}
        description="A player can be in only one team."
      >
        {moveAsk && (
          <div className="flex flex-col gap-2 pt-2">
            <Button size="lg" onClick={() => move(moveAsk.player)} disabled={pending}>
              <UserPlus className="size-5" />
              Move to {team.name}
            </Button>
            <Button
              size="lg"
              variant="outline"
              disabled={pending}
              onClick={() => {
                const typed = moveAsk.typed;
                setMoveAsk(null);
                addOne(typed, { asNew: true });
              }}
            >
              <ClipboardList className="size-5" />
              No, it&apos;s a different person
            </Button>
            <p className="mt-1 text-sm text-muted-foreground">
              Different person with the same name? Add a letter to tell them apart, e.g. “{moveAsk.typed} (F)”.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}
