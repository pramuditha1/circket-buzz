"use client";

import { Check } from "lucide-react";
import { RadioGroup } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  hint?: string;
}

/**
 * Icon tiles for picking one option (accessible radio group: arrow keys move,
 * Space selects). Replaces dropdowns and form fields.
 */
export function ChoiceTiles<T extends string>({
  label,
  value,
  onChange,
  options,
  columns = 4,
  size = "md",
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: ChoiceOption<T>[];
  columns?: 2 | 3 | 4;
  size?: "sm" | "md";
}) {
  return (
    <RadioGroup.Root
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className={cn(
        "grid gap-2",
        columns === 2 && "grid-cols-2",
        columns === 3 && "grid-cols-3",
        columns === 4 && "grid-cols-2 sm:grid-cols-4",
      )}
    >
      {options.map((o) => (
        <RadioGroup.Item
          key={o.value}
          value={o.value}
          className={cn(
            "group relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-border bg-surface text-center transition",
            "hover:border-primary/40 data-[state=checked]:border-primary data-[state=checked]:bg-primary-soft",
            size === "md" ? "min-h-20 p-3" : "min-h-14 p-2",
          )}
        >
          {o.icon && (
            <span className="text-muted-foreground group-data-[state=checked]:text-primary-soft-foreground [&_svg]:size-6">
              {o.icon}
            </span>
          )}
          <span className="text-sm font-medium leading-tight">{o.label}</span>
          {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
          <RadioGroup.Indicator className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-3.5" strokeWidth={3} />
          </RadioGroup.Indicator>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}

/** Compact segmented control (pill buttons) for 2–4 options. */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
  compact,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: ChoiceOption<T>[];
  className?: string;
  /** Hide text labels on small screens (still read by screen readers). */
  compact?: boolean;
}) {
  return (
    <RadioGroup.Root
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      orientation="horizontal"
      className={cn("inline-flex rounded-xl bg-surface-muted p-1", className)}
    >
      {options.map((o) => (
        <RadioGroup.Item
          key={o.value}
          value={o.value}
          className={cn(
            "flex h-9 min-w-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition",
            "hover:text-foreground data-[state=checked]:bg-surface data-[state=checked]:text-foreground data-[state=checked]:shadow-sm",
            "[&_svg]:size-4",
          )}
        >
          {o.icon}
          <span className={cn(compact && "sr-only sm:not-sr-only")}>{o.label}</span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
