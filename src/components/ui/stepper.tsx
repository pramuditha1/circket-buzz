"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/** Big − value + control: numbers without a keyboard. */
export function Stepper({
  label,
  value,
  onChange,
  min = 0,
  max = 99,
  step = 1,
  suffix,
  className,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <span className="text-sm font-semibold">{label}</span>
      <div className="inline-flex items-center gap-1 self-start rounded-2xl border border-border bg-surface p-1" role="group" aria-label={label}>
        <button
          type="button"
          onClick={() => set(value - step)}
          disabled={value <= min}
          aria-label={`Decrease ${label}`}
          className="grid size-12 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted active:scale-95 disabled:opacity-30"
        >
          <Minus className="size-5" />
        </button>
        <output aria-live="polite" className="min-w-16 text-center text-xl font-bold tabular-nums">
          {value}
          {suffix && <span className="ml-1 text-sm font-medium text-muted-foreground">{suffix}</span>}
        </output>
        <button
          type="button"
          onClick={() => set(value + step)}
          disabled={value >= max}
          aria-label={`Increase ${label}`}
          className="grid size-12 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted active:scale-95 disabled:opacity-30"
        >
          <Plus className="size-5" />
        </button>
      </div>
    </div>
  );
}

/** On/off switch row with label and hint. */
export function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-3 text-left transition hover:bg-surface-muted"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
      </span>
      <span className={cn("relative h-7 w-12 shrink-0 rounded-full transition", checked ? "bg-primary" : "bg-border")}>
        <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", checked ? "left-6" : "left-1")} />
      </span>
    </button>
  );
}
