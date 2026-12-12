"use client";

import { WifiOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { PollStatus } from "@/lib/use-poll";
import { cn } from "@/lib/utils";

/** "Updated a few seconds ago", or an amber "Not updating – check your signal." after 15 s of failures. */
export function PollLine({ status, lastOkAt, className }: { status: PollStatus; lastOkAt: number; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const age = Math.max(0, Math.round((now - lastOkAt) / 1000));
  if (status === "reconnecting" && age > 15) {
    return (
      <p role="status" className={cn("flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-sm font-medium text-warning-soft-foreground", className)}>
        <WifiOff className="size-4" aria-hidden /> Not updating – check your signal.
      </p>
    );
  }
  const text = status === "paused" ? "Paused" : age < 20 ? "Updated a few seconds ago" : age < 90 ? `Updated ${age} s ago` : `Updated ${Math.round(age / 60)} min ago`;
  return (
    <p className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", className)} aria-live="off">
      <span className={cn("size-1.5 rounded-full", status === "live" ? "bg-primary" : "bg-border")} aria-hidden />
      {text}
    </p>
  );
}

export interface TabDef<T extends string> {
  value: T;
  label: string;
}

/** Big, thumb-friendly tab bar (scrolls sideways inside itself if needed). */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
}: {
  tabs: TabDef<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn("flex gap-1 overflow-x-auto rounded-2xl bg-surface-muted p-1", className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={cn(
            "h-11 min-w-0 flex-1 shrink-0 rounded-xl px-3 text-[15px] font-semibold whitespace-nowrap transition",
            t.value === value ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function SectionTitle({ children, className, aside }: { children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <div className={cn("mb-3 flex items-baseline justify-between gap-3", className)}>
      <h2 className="text-lg font-bold tracking-tight">{children}</h2>
      {aside}
    </div>
  );
}

/** Keeps the selected tab in the URL hash (#table), so a shared link opens the same tab. */
export function useHashTab<T extends string>(tabs: readonly T[], fallback: T): [T, (t: T) => void] {
  const [tab, setTab] = useState<T>(fallback);
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.replace("#", "") as T;
      if (tabs.includes(h)) setTab(h);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [tabs]);
  const change = (t: T) => {
    setTab(t);
    try {
      history.replaceState(null, "", `#${t}`);
    } catch {
      /* ignore */
    }
  };
  return [tab, change];
}
