"use client";

import { Check, CloudOff, Loader2, Lock, TriangleAlert } from "lucide-react";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import type { ScorerMatch } from "@/contracts/scoring";
import { cn } from "@/lib/utils";
import type { OutboxSnapshot } from "./outbox";

export function nameOf(m: ScorerMatch, id: string | null | undefined): string {
  if (!id) return "—";
  if (m.playerNames[id]) return m.playerNames[id];
  for (const list of Object.values(m.squads)) {
    const p = list.find((x) => x.id === id);
    if (p) return p.name;
  }
  return "Player";
}

export function teamNameOf(m: ScorerMatch, teamId: string | null | undefined): string {
  if (teamId && m.sideA.teamId === teamId) return m.sideA.name;
  if (teamId && m.sideB.teamId === teamId) return m.sideB.name;
  return "Team";
}

/** True once unsent changes have waited more than 2 minutes (checked every 10 s). */
export function usePendingTooLong(since: number | null): boolean {
  const [old, setOld] = useState(false);
  useEffect(() => {
    if (since === null) return;
    const check = () => setOld(Date.now() - since > 120_000);
    const t = setInterval(check, 10_000);
    return () => clearInterval(t);
  }, [since]);
  return since !== null && old;
}

export function vibrate() {
  try {
    navigator.vibrate?.(10);
  } catch {
    /* not supported */
  }
}

/** Save status, always visible: Saved / Saving… / No signal – N balls will send / … */
export function StatusChip({ snap, onClick }: { snap: OutboxSnapshot; onClick?: () => void }) {
  const n = snap.pendingCount;
  const old = usePendingTooLong(snap.pendingSince);
  const map = {
    saved: { icon: <Check className="size-4" strokeWidth={3} />, text: "Saved", cls: "bg-emerald-700 text-white" },
    saving: { icon: <Loader2 className="size-4 animate-spin" />, text: "Saving…", cls: "bg-surface-muted text-foreground" },
    offline: {
      icon: <CloudOff className="size-4" />,
      text: `No signal – ${n} ${n === 1 ? "ball" : "balls"} will send`,
      cls: cn("bg-amber-400 text-amber-950", old && "animate-pulse"),
    },
    conflict: { icon: <TriangleAlert className="size-4" />, text: "Scored on another phone", cls: "bg-accent text-white dark:text-black" },
    auth: { icon: <Lock className="size-4" />, text: "Log in to save", cls: "bg-accent text-white dark:text-black" },
  }[snap.status];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-live="polite"
      className={cn("inline-flex h-12 min-w-0 shrink items-center gap-1.5 rounded-full px-3 text-sm font-bold whitespace-nowrap", map.cls)}
    >
      {map.icon}
      <span className="truncate">{map.text}</span>
    </button>
  );
}

/** A big choice tile (players, teams, how out…). */
export function Tile({
  selected,
  disabled,
  hint,
  children,
  className,
  ...props
}: ComponentProps<"button"> & { selected?: boolean; hint?: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      className={cn(
        "flex min-h-14 w-full flex-col items-start justify-center rounded-2xl border-2 px-4 py-2 text-left transition active:scale-[0.98]",
        selected ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface",
        disabled && "cursor-not-allowed border-dashed opacity-45 active:scale-100",
        className,
      )}
      {...props}
    >
      <span className="w-full truncate text-base font-semibold">{children}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </button>
  );
}

/** Pad key: ≥ 64 px tall, bold, one tap. */
export function PadKey({ tone = "plain", className, ...props }: ComponentProps<"button"> & { tone?: "plain" | "four" | "six" | "out" | "extra" | "soft" }) {
  const tones = {
    plain: "bg-surface text-foreground border-2 border-border text-3xl",
    four: "bg-emerald-600 text-white text-3xl",
    six: "bg-amber-400 text-amber-950 text-3xl",
    out: "bg-accent text-white text-2xl tracking-wide dark:text-black",
    extra: "bg-warning-soft text-warning-soft-foreground text-[15px]",
    soft: "bg-surface-muted text-foreground text-[15px]",
  } as const;
  return (
    <button
      type="button"
      className={cn(
        "flex h-16 items-center justify-center gap-1.5 rounded-2xl font-extrabold shadow-sm transition select-none active:scale-95 disabled:opacity-40 [&_svg]:size-5",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function ScreenTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4">
      <h2 className="text-xl font-extrabold tracking-tight">{children}</h2>
      {sub && <p className="mt-0.5 text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Bottom action bar with the screen's single primary button. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="h-6 shrink-0" aria-hidden />
      <div className="sticky bottom-0 -mx-4 mt-auto border-t border-border bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        {children}
      </div>
    </>
  );
}
