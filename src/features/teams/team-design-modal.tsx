"use client";

import { Check, Shield } from "lucide-react";
import { useState } from "react";
import { ColourSwatchPicker, TeamIconPicker } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { suggestShortName } from "@/domain/defaults";
import { teamColour } from "@/lib/palette";

export interface TeamDesign {
  name: string;
  shortName: string;
  colour: string;
  icon: string;
}

/** Create or restyle a team: one text field, everything else is tapping. */
export function TeamDesignModal({
  open,
  onOpenChange,
  initial,
  mode,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: TeamDesign;
  mode: "create" | "edit";
  onSave: (design: TeamDesign) => Promise<void> | void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={mode === "create" ? "New team" : "Team look"}
      description={mode === "create" ? "Name it, then tap a colour and a badge." : undefined}
      className="sm:max-w-xl"
    >
      {open && <DesignBody initial={initial} mode={mode} onSave={onSave} onCancel={() => onOpenChange(false)} />}
    </Modal>
  );
}

function DesignBody({
  initial,
  mode,
  onSave,
  onCancel,
}: {
  initial: TeamDesign;
  mode: "create" | "edit";
  onSave: (design: TeamDesign) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [d, setD] = useState(initial);
  // Keep suggesting a code from the name until the user types their own.
  const [codeTouched, setCodeTouched] = useState(mode === "edit");
  const [busy, setBusy] = useState(false);
  const c = teamColour(d.colour);

  function setName(name: string) {
    setD((prev) => ({ ...prev, name, shortName: codeTouched ? prev.shortName : suggestShortName(name) }));
  }

  async function submit() {
    if (!d.name.trim()) return;
    setBusy(true);
    try {
      await onSave({ ...d, name: d.name.trim(), shortName: (d.shortName || suggestShortName(d.name)).trim() });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-6 pt-2"
    >
      {/* Live preview */}
      <div
        className="flex items-center gap-4 rounded-3xl p-4"
        style={{ background: `linear-gradient(135deg, ${c.bg}26, ${c.bg}0d)` }}
      >
        <TeamBadge colour={d.colour} icon={d.icon} size="lg" />
        <div className="min-w-0">
          <p className="truncate text-xl font-bold">{d.name.trim() || "Your team"}</p>
          <p className="font-mono text-sm font-semibold tracking-widest text-muted-foreground">
            {d.shortName || "ABC"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <div>
          <FieldLabel htmlFor="team-name">Team name</FieldLabel>
          <Input
            id="team-name"
            value={d.name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Royal Lions"
            autoComplete="off"
            autoFocus={mode === "create"}
            maxLength={40}
          />
        </div>
        <div>
          <FieldLabel htmlFor="team-code">Code</FieldLabel>
          <Input
            id="team-code"
            value={d.shortName}
            onChange={(e) => {
              setCodeTouched(true);
              setD((p) => ({ ...p, shortName: e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4) }));
            }}
            placeholder="RLI"
            className="text-center font-mono font-semibold tracking-widest uppercase"
            autoComplete="off"
          />
        </div>
      </div>

      <div>
        <p className="mb-2.5 text-sm font-semibold">Colour</p>
        <ColourSwatchPicker value={d.colour} onChange={(colour) => setD((p) => ({ ...p, colour }))} />
      </div>

      <div>
        <p className="mb-2.5 text-sm font-semibold">Badge</p>
        <TeamIconPicker value={d.icon} colour={d.colour} onChange={(icon) => setD((p) => ({ ...p, icon }))} />
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!d.name.trim() || busy}>
          {mode === "create" ? <Shield className="size-5" /> : <Check className="size-5" />}
          {mode === "create" ? "Create team" : "Save look"}
        </Button>
      </div>
    </form>
  );
}
