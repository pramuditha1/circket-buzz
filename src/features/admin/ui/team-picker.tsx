"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { TeamLogo, type LogoTeam } from "./team-logo";

export interface PickTeam extends LogoTeam {
  id: string;
  shortName?: string;
}

/**
 * Tap team logos to pick them. `mode="many"` toggles each team; `mode="one"` picks a single team.
 * Disabled teams stay visible with a reason (e.g. "Other side").
 */
export function TeamPicker({
  teams,
  selected,
  onToggle,
  mode = "many",
  disabled = {},
  label,
}: {
  teams: PickTeam[];
  selected: string[];
  onToggle: (id: string) => void;
  mode?: "one" | "many";
  /** teamId → reason shown under the name. */
  disabled?: Record<string, string>;
  label: string;
}) {
  return (
    <div role={mode === "one" ? "radiogroup" : "group"} aria-label={label} className="grid grid-cols-3 gap-2">
      {teams.map((t) => {
        const on = selected.includes(t.id);
        const why = disabled[t.id];
        return (
          <button
            key={t.id}
            type="button"
            role={mode === "one" ? "radio" : undefined}
            aria-checked={mode === "one" ? on : undefined}
            aria-pressed={mode === "many" ? on : undefined}
            disabled={!!why}
            onClick={() => onToggle(t.id)}
            className={cn(
              "relative flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl border-2 bg-surface p-2 text-center transition active:scale-[0.97]",
              on ? "border-primary bg-primary-soft" : "border-border hover:border-primary/40",
              why && "opacity-40",
            )}
          >
            <TeamLogo team={t} size="sm" />
            <span className="line-clamp-2 text-[13px] leading-tight font-semibold break-words">{t.name}</span>
            {why && <span className="text-[11px] text-muted-foreground">{why}</span>}
            {on && (
              <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                <Check className="size-3.5" strokeWidth={3} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
