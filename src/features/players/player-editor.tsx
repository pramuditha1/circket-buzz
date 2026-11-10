"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PlayerAvatar } from "@/components/player-avatar";
import { RolePicker } from "@/components/pickers";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { FieldLabel, Input } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import { removePlayer, updatePlayer } from "@/data/repositories/players";
import type { BattingHand, BowlingStyle, Player } from "@/domain/types";

/** Edit a player. Every tap saves immediately: there is no Save button to forget. */
export function PlayerEditorModal({
  player,
  onOpenChange,
}: {
  player: Player | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal
      open={!!player}
      onOpenChange={onOpenChange}
      title="Edit player"
      description="Changes save as you tap."
    >
      {player && <EditorBody key={player.id} player={player} onClose={() => onOpenChange(false)} />}
    </Modal>
  );
}

function EditorBody({ player, onClose }: { player: Player; onClose: () => void }) {
  const [name, setName] = useState(player.name);
  const [jersey, setJersey] = useState(player.jerseyNo?.toString() ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const save = (patch: Parameters<typeof updatePlayer>[1]) =>
    updatePlayer(player.id, patch).catch((e: Error) => toast.error(e.message));

  function commitName() {
    const n = name.trim();
    if (!n) {
      setName(player.name);
      return;
    }
    if (n !== player.name) void save({ name: n });
  }

  function commitJersey() {
    const v = jersey.trim();
    const num = v === "" ? undefined : Math.max(0, Math.min(999, parseInt(v, 10)));
    if (v !== "" && Number.isNaN(num)) {
      setJersey(player.jerseyNo?.toString() ?? "");
      return;
    }
    if (num !== player.jerseyNo) void save({ jerseyNo: num });
  }

  async function doRemove() {
    const result = await removePlayer(player.id);
    toast.success(
      result === "deleted" ? `${player.name} removed` : `${player.name} archived`,
      result === "archived" ? { description: "They've played matches, so their stats are kept." } : undefined,
    );
    onClose();
  }

  return (
    <div className="space-y-6 pt-2">
      <div className="flex items-center gap-4">
        <PlayerAvatar id={player.id} name={name || player.name} size="lg" />
        <div className="grid flex-1 grid-cols-[1fr_6rem] gap-3">
          <div>
            <FieldLabel htmlFor="player-name">Name</FieldLabel>
            <Input
              id="player-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
              autoComplete="off"
            />
          </div>
          <div>
            <FieldLabel htmlFor="player-jersey">Shirt #</FieldLabel>
            <Input
              id="player-jersey"
              value={jersey}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              placeholder="–"
              onChange={(e) => setJersey(e.target.value.replace(/\D/g, ""))}
              onBlur={commitJersey}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
              className="text-center"
            />
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold">Playing role</p>
        <RolePicker value={player.role} onChange={(role) => save({ role })} />
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-5">
        <div>
          <p className="mb-2 text-sm font-semibold">Bats</p>
          <Segmented<BattingHand>
            label="Batting hand"
            value={player.battingHand}
            onChange={(battingHand) => save({ battingHand })}
            options={[
              { value: "right", label: "Right" },
              { value: "left", label: "Left" },
            ]}
          />
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">Bowls</p>
          <Segmented<BowlingStyle>
            label="Bowling style"
            value={player.bowlingStyle}
            onChange={(bowlingStyle) => save({ bowlingStyle })}
            options={[
              { value: "none", label: "Doesn't" },
              { value: "pace", label: "Pace" },
              { value: "spin", label: "Spin" },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-5">
        {player.archived ? (
          <Button variant="soft" onClick={() => save({ archived: false }).then(onClose)}>
            <ArchiveRestore className="size-5" /> Restore player
          </Button>
        ) : (
          <Button variant="danger-soft" onClick={() => setConfirmRemove(true)}>
            <Trash2 className="size-5" /> Remove player
          </Button>
        )}
        <Button onClick={onClose}>Done</Button>
      </div>

      <Confirm
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${player.name}?`}
        description="They'll be taken out of every squad. If they've already played a match, they're archived instead so the stats stay correct."
        confirmLabel="Remove"
        icon={<Archive className="size-6" />}
        onConfirm={doRemove}
      />
    </div>
  );
}
