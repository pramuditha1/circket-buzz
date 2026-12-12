import type { PublicMatchCard, PublicSide } from "@/contracts/public";
import type { MatchStatus } from "@/domain/types";

export const STATUS_LABEL: Record<MatchStatus, string> = {
  scheduled: "Upcoming",
  live: "Live",
  "innings-break": "Innings break",
  completed: "Result",
  abandoned: "No result",
};

export function isLiveStatus(s: MatchStatus): boolean {
  return s === "live" || s === "innings-break";
}

/** "Sat 13 Dec · 10:30" in Sri Lanka time (the club's time zone), stable on server and client. */
export function formatWhen(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Colombo" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Colombo" });
  return `${day} · ${time}`;
}

/** "10:30" (Sri Lanka time). */
export function formatTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Colombo" });
}

export function sideName(s: PublicSide): string {
  return s.team?.name ?? s.label;
}

/** "Kings v Legends" */
export function matchTitle(m: Pick<PublicMatchCard, "sides">): string {
  return `${sideName(m.sides[0])} v ${sideName(m.sides[1])}`;
}

/** "Match 3 · Group A" */
export function matchContext(m: Pick<PublicMatchCard, "matchNo" | "stage">): string {
  return [m.matchNo ? `Match ${m.matchNo}` : null, m.stage || null].filter(Boolean).join(" · ");
}

export function fmtRate(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? "–" : n.toFixed(2);
}
