"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Confirm, Modal } from "@/components/ui/modal";
import { FieldLabel, Input } from "@/components/ui/misc";
import type { Team } from "@/contracts/models";
import { suggestShortName } from "@/domain/defaults";
import { ColourSwatches } from "@/features/admin/ui/colour-swatches";
import { TeamLogo } from "@/features/admin/ui/team-logo";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { createTeamAction, removeTeamAction, updateTeamAction } from "@/server/actions/teams";

/** Add a team, or edit one (name, short name, colour, remove). */
export function TeamFormSheet({
  open,
  onOpenChange,
  team,
  onSaved,
  onRemoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team?: Team;
  onSaved?: (team: Team) => void;
  onRemoved?: () => void;
}) {
  const [name, setName] = useState(team?.name ?? "");
  const [short, setShort] = useState(team?.shortName ?? "");
  const [shortTouched, setShortTouched] = useState(!!team);
  const [colour, setColour] = useState(team?.colour ?? "green");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { run, pending } = useAdminAction();

  const shortName = shortTouched ? short : suggestShortName(name);

  function save(e?: React.FormEvent) {
    e?.preventDefault();
    const n = name.trim();
    if (!n) return;
    const input = { name: n, shortName: shortName.trim().toUpperCase().slice(0, 4) || undefined, colour };
    run(() => (team ? updateTeamAction(team.id, input) : createTeamAction(input)), {
      success: team ? "Team saved" : "Team added",
      onOk: (t) => {
        onOpenChange(false);
        onSaved?.(t);
        if (!team) {
          setName("");
          setShort("");
          setShortTouched(false);
        }
      },
    });
  }

  function remove() {
    if (!team) return;
    run(() => removeTeamAction(team.id), {
      success: (r) => (r === "archived" ? "Team hidden (it has played matches)" : "Team removed"),
      onOk: () => {
        onOpenChange(false);
        onRemoved?.();
      },
    });
  }

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={team ? "Edit team" : "Add team"}
        footer={
          <Button size="lg" className="w-full" disabled={pending || !name.trim()} onClick={() => save()}>
            {team ? "Save team" : "Add team"}
          </Button>
        }
      >
        <form onSubmit={save} className="flex flex-col gap-5 pt-1">
          <div>
            <FieldLabel htmlFor="team-name">Team name</FieldLabel>
            <Input
              id="team-name"
              placeholder="e.g. SR Stars"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              autoFocus
              enterKeyHint="done"
            />
          </div>
          <div className="flex items-end gap-3">
            <TeamLogo team={{ name, colour, icon: team?.icon ?? "shield", logoUrl: team?.logoUrl }} size="md" />
            <div className="flex-1">
              <FieldLabel htmlFor="team-short">Short name</FieldLabel>
              <Input
                id="team-short"
                value={shortName}
                maxLength={4}
                onChange={(e) => {
                  setShortTouched(true);
                  setShort(e.target.value.toUpperCase());
                }}
                className="max-w-32 font-semibold tracking-wider uppercase"
                autoComplete="off"
              />
            </div>
          </div>
          <div>
            <span className="mb-2 block text-sm font-semibold">Colour</span>
            <ColourSwatches value={colour} onChange={setColour} />
          </div>
          {team && (
            <Button variant="danger-soft" className="mt-2 self-start" onClick={() => setConfirmRemove(true)} disabled={pending}>
              <Trash2 className="size-4" />
              Remove team
            </Button>
          )}
          <button type="submit" hidden />
        </form>
      </Modal>
      {team && (
        <Confirm
          open={confirmRemove}
          onOpenChange={setConfirmRemove}
          title={`Remove ${team.name}?`}
          description="If the team has played, it is hidden instead so old scores stay correct. Its players stay in the app without a team."
          confirmLabel="Remove team"
          icon={<Trash2 className="size-6" />}
          onConfirm={remove}
        />
      )}
    </>
  );
}
