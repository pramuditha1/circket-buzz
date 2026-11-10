"use client";

import { Check, Mars, UsersRound, Venus } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { ROLE_META } from "@/components/cricket-icons";
import { ChoiceTiles, Segmented } from "@/components/ui/choice";
import { TEAM_ICONS } from "@/components/team-icons";
import { AGE_GROUPS, categoryLabel, classificationLabel } from "@/domain/classification";
import {
  AGE_GROUP_KEYS,
  PLAYER_ROLES,
  TEAM_CATEGORIES,
  type AgeGroupKey,
  type Gender,
  type PlayerRole,
  type TeamCategory,
} from "@/domain/types";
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

// ─── Classification ─────────────────────────────────────────────────────────

export function CategoryIcon({ category, className }: { category: TeamCategory; className?: string }) {
  if (category === "male") return <Mars className={className} />;
  if (category === "female") return <Venus className={className} />;
  return <UsersRound className={className} />;
}

/** Boys / Girls / Mixed tiles (labels switch to Men / Women / Open for adult age groups). */
export function CategoryPicker({
  value,
  ageGroupKey,
  onChange,
}: {
  value: TeamCategory;
  ageGroupKey: AgeGroupKey;
  onChange: (c: TeamCategory) => void;
}) {
  return (
    <ChoiceTiles
      label="Team category"
      value={value}
      onChange={onChange}
      columns={3}
      size="sm"
      options={TEAM_CATEGORIES.map((c) => ({
        value: c,
        label: categoryLabel(c, ageGroupKey),
        icon: <CategoryIcon category={c} />,
      }))}
    />
  );
}

/** Age group chips: U11 … U19, Open, 40+. */
export function AgeGroupPicker({ value, onChange }: { value: AgeGroupKey; onChange: (a: AgeGroupKey) => void }) {
  return (
    <RadioGroup.Root
      aria-label="Age group"
      value={value}
      onValueChange={(v) => onChange(v as AgeGroupKey)}
      className="flex flex-wrap gap-2"
    >
      {AGE_GROUP_KEYS.map((k) => {
        const ag = AGE_GROUPS[k];
        return (
          <RadioGroup.Item
            key={k}
            value={k}
            title={ag.label}
            className="h-11 min-w-14 rounded-xl border-2 border-border bg-surface px-3 text-sm font-semibold text-muted-foreground transition hover:border-primary/40 data-[state=checked]:border-primary data-[state=checked]:bg-primary-soft data-[state=checked]:text-primary-soft-foreground"
          >
            {ag.short}
            <span className="sr-only"> ({ag.label})</span>
          </RadioGroup.Item>
        );
      })}
    </RadioGroup.Root>
  );
}

/** Small pill: "U15 Girls" with a category icon. */
export function ClassificationPill({
  category,
  ageGroupKey,
  className,
}: {
  category: TeamCategory;
  ageGroupKey: AgeGroupKey;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        category === "female"
          ? "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200"
          : category === "male"
            ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200"
            : "bg-surface-muted text-muted-foreground",
        className,
      )}
    >
      <CategoryIcon category={category} className="size-3.5" />
      {classificationLabel(category, ageGroupKey)}
    </span>
  );
}

export function GenderPicker({ value, onChange }: { value: Gender | null; onChange: (g: Gender | null) => void }) {
  return (
    <Segmented<"male" | "female" | "unset">
      label="Gender"
      value={value ?? "unset"}
      onChange={(v) => onChange(v === "unset" ? null : v)}
      options={[
        { value: "male", label: "Male", icon: <Mars /> },
        { value: "female", label: "Female", icon: <Venus /> },
        { value: "unset", label: "Not set" },
      ]}
    />
  );
}
