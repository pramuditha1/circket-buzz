"use client";

import { Trash2, UserMinus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Confirm, Modal } from "@/components/ui/modal";
import { FieldLabel, Input } from "@/components/ui/misc";
import type { Player } from "@/contracts/models";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { removePlayerAction, updatePlayerAction } from "@/server/actions/players";
import { removePlayerFromTeamAction } from "@/server/actions/teams";

/** Rename a player, take them out of the team, or delete them. */
export function PlayerEditorModal({
  player,
  teamId,
  open,
  onOpenChange,
}: {
  player: Player;
  teamId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState(player.name);
  const [ask, setAsk] = useState<"remove" | "delete" | null>(null);
  const { run, pending } = useAdminAction();
  const close = () => onOpenChange(false);

  function save(e?: React.FormEvent) {
    e?.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n || n === player.name) {
      close();
      return;
    }
    run(() => updatePlayerAction(player.id, { name: n }), { success: "Name saved", onOk: close });
  }

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={player.name}
        description={player.isGuest ? "Guest player" : undefined}
        footer={
          <Button size="lg" className="w-full" disabled={pending || !name.trim()} onClick={() => save()}>
            Save name
          </Button>
        }
      >
        <form onSubmit={save} className="flex flex-col gap-5 pt-1">
          <div>
            <FieldLabel htmlFor="player-name">Name</FieldLabel>
            <Input id="player-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="words" />
            <p className="mt-1.5 text-sm text-muted-foreground">A new name also shows on old scorecards.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {teamId && (
              <Button variant="outline" onClick={() => setAsk("remove")} disabled={pending}>
                <UserMinus className="size-4" />
                Take out of team
              </Button>
            )}
            <Button variant="danger-soft" onClick={() => setAsk("delete")} disabled={pending}>
              <Trash2 className="size-4" />
              Delete player
            </Button>
          </div>
        </form>
      </Modal>
      <Confirm
        open={ask === "remove"}
        onOpenChange={(o) => !o && setAsk(null)}
        title={`Take ${player.name} out of the team?`}
        description="The player is kept (with their stats) and can be added to any team later."
        confirmLabel="Take out"
        icon={<UserMinus className="size-6" />}
        onConfirm={() => teamId && run(() => removePlayerFromTeamAction(teamId, player.id), { success: `${player.name} taken out`, onOk: close })}
      />
      <Confirm
        open={ask === "delete"}
        onOpenChange={(o) => !o && setAsk(null)}
        title={`Delete ${player.name}?`}
        description="Use this for a typing mistake. If the player has already played, they are hidden instead so old scores stay correct."
        confirmLabel="Delete player"
        icon={<Trash2 className="size-6" />}
        onConfirm={() =>
          run(() => removePlayerAction(player.id), {
            success: (r) => (r === "archived" ? `${player.name} hidden` : `${player.name} deleted`),
            onOk: close,
          })
        }
      />
    </>
  );
}
