"use client";

import { Archive, ArchiveRestore, Cake, ChartColumn, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { GenderPicker, RolePicker } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { FieldLabel, Input } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import type { PlayerRow } from "@/db/schema";
import { ageOn, todayIso } from "@/domain/classification";
import type { BattingHand, BowlingStyle } from "@/domain/types";
import { call, settle } from "@/lib/act";
import { removePlayerAction, updatePlayerAction } from "@/server/actions";

/** Edit a player. Every tap saves immediately: there's no Save button to forget. */
export function PlayerEditorModal({
  player,
  onOpenChange,
}: {
  player: PlayerRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal open={!!player} onOpenChange={onOpenChange} title="Edit player" description="Changes save as you tap.">
      {player && <EditorBody key={player.id} player={player} onClose={() => onOpenChange(false)} />}
    </Modal>
  );
}

function EditorBody({ player, onClose }: { player: PlayerRow; onClose: () => void }) {
  const [name, setName] = useState(player.name);
  const [jersey, setJersey] = useState(player.jerseyNo?.toString() ?? "");
  const [dob, setDob] = useState(player.dateOfBirth ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const save = (patch: Parameters<typeof updatePlayerAction>[1]) => settle(updatePlayerAction(player.id, patch));

  function commitName() {
    const n = name.trim();
    if (!n) return setName(player.name);
    if (n !== player.name) void save({ name: n });
  }

  function commitJersey() {
    const v = jersey.trim();
    const num = v === "" ? null : Math.min(999, parseInt(v, 10));
    if (v !== "" && Number.isNaN(num)) return setJersey(player.jerseyNo?.toString() ?? "");
    if (num !== player.jerseyNo) void save({ jerseyNo: num });
  }

  function commitDob(v: string) {
    setDob(v);
    if ((v || null) !== player.dateOfBirth) void save({ dateOfBirth: v || null });
  }

  async function doRemove() {
    const result = await call(removePlayerAction(player.id));
    if (!result) return;
    toast.success(result === "deleted" ? `${player.name} removed` : `${player.name} archived`, {
      description: result === "archived" ? "They've played matches, so their stats are kept." : undefined,
    });
    onClose();
  }

  const age = dob ? ageOn(dob, todayIso()) : null;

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
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              autoComplete="off"
            />
          </div>
          <div>
            <FieldLabel htmlFor="player-jersey">Shirt #</FieldLabel>
            <Input
              id="player-jersey"
              value={jersey}
              inputMode="numeric"
              maxLength={3}
              placeholder="–"
              onChange={(e) => setJersey(e.target.value.replace(/\D/g, ""))}
              onBlur={commitJersey}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="text-center"
            />
          </div>
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-semibold">Gender</p>
          <GenderPicker value={player.gender} onChange={(gender) => save({ gender })} />
        </div>
        <div>
          <FieldLabel htmlFor="player-dob">
            Date of birth {age !== null && <span className="font-normal text-muted-foreground">· age {age}</span>}
          </FieldLabel>
          <div className="relative">
            <Cake className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="player-dob"
              type="date"
              value={dob}
              max={todayIso()}
              min="1940-01-01"
              onChange={(e) => commitDob(e.target.value)}
              className="pl-11"
            />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Used to check age-group eligibility (U13, U15…).</p>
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
        <div className="flex gap-2">
          {player.archived ? (
            <Button variant="soft" onClick={() => save({ archived: false }).then(onClose)}>
              <ArchiveRestore className="size-5" /> Restore
            </Button>
          ) : (
            <Button variant="danger-soft" onClick={() => setConfirmRemove(true)}>
              <Trash2 className="size-5" /> Remove
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link href={`/players/${player.id}`}>
              <ChartColumn className="size-5" /> Stats
            </Link>
          </Button>
        </div>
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
