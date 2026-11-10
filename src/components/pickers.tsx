"use client";

import { Check } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { ROLE_META } from "@/components/cricket-icons";
import { ChoiceTiles } from "@/components/ui/choice";
import { TEAM_ICONS } from "@/components/team-icons";
import { PLAYER_ROLES, type PlayerRole } from "@/domain/types";
import { TEAM_COLOURS, teamColour } from "@/lib/palette";
import { TEAM_ICON_KEYS } from "@/lib/team-icon-keys";
import { cn } from "@/lib/utils";

/** Tap a swatch to choose a team colour (radio group: arrow keys work). */
export function ColourSwatchPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  return (
    <RadioGroup.Root
      aria-label="Team colour"
      value={value}
      onValueChange={onChange}
      className="flex flex-wrap gap-2.5"
    >
      {TEAM_COLOURS.map((c) => (
        <RadioGroup.Item
          key={c.key}
          value={c.key}
          aria-label={c.name}
          title={c.name}
          className="grid size-11 place-items-center rounded-full ring-1 ring-black/10 transition hover:scale-110 data-[state=checked]:scale-110 data-[state=checked]:ring-4 data-[state=checked]:ring-foreground/70"
          style={{ backgroundColor: c.bg, color: c.fg }}
        >
          <RadioGroup.Indicator>
            <Check className="size-5" strokeWidth={3} />
          </RadioGroup.Indicator>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}

/** Grid of badge icons, previewed in the team's colour. */
export function TeamIconPicker({
  value,
  colour,
  onChange,
}: {
  value: string;
  colour: string;
  onChange: (key: string) => void;
}) {
  const c = teamColour(colour);
  return (
    <RadioGroup.Root
      aria-label="Team badge icon"
      value={value}
      onValueChange={onChange}
      className="grid grid-cols-6 gap-2 sm:grid-cols-8"
    >
      {TEAM_ICON_KEYS.map((key) => {
        const { Icon, label } = TEAM_ICONS[key];
        const selected = key === value;
        return (
          <RadioGroup.Item
            key={key}
            value={key}
            aria-label={label}
            title={label}
            className={cn(
              "grid aspect-square place-items-center rounded-xl border-2 border-transparent bg-surface-muted text-muted-foreground transition hover:text-foreground",
              "data-[state=checked]:border-foreground/60",
            )}
            style={selected ? { backgroundColor: c.bg, color: c.fg } : undefined}
          >
            <Icon className="size-5" />
          </RadioGroup.Item>
        );
      })}
    </RadioGroup.Root>
  );
}

export const ROLE_OPTIONS = PLAYER_ROLES.map((r) => {
  const { Icon, label } = ROLE_META[r];
  return { value: r, label, icon: <Icon /> };
});

export function RolePicker({ value, onChange }: { value: PlayerRole; onChange: (r: PlayerRole) => void }) {
  return <ChoiceTiles label="Playing role" value={value} onChange={onChange} options={ROLE_OPTIONS} />;
}

/** Tap to cycle a player's role. Shows icon + text so it doesn't rely on the icon alone. */
export function RoleChip({
  role,
  onCycle,
  compact,
}: {
  role: PlayerRole;
  onCycle?: () => void;
  compact?: boolean;
}) {
  const { Icon, label } = ROLE_META[role];
  const body = (
    <>
      <Icon className="size-4" />
      {!compact && <span>{label}</span>}
    </>
  );
  const cls =
    "inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-muted px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground";
  if (!onCycle) return <span className={cls} title={label}>{body}</span>;
  return (
    <button
      type="button"
      onClick={onCycle}
      className={cn(cls, "transition hover:bg-primary-soft hover:text-primary-soft-foreground")}
      aria-label={`Role: ${label}. Tap to change`}
      title="Tap to change role"
    >
      {body}
    </button>
  );
}
