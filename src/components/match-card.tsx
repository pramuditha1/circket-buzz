import { ChevronRight, Radio } from "lucide-react";
import Link from "next/link";
import { TeamBadge } from "@/components/team-badge";
import { cn } from "@/lib/utils";
import type { MatchListItem } from "@/server/services/matches";

const STATUS: Record<MatchListItem["status"], { label: string; cls: string }> = {
  scheduled: { label: "Upcoming", cls: "bg-surface-muted text-muted-foreground" },
  live: { label: "Live", cls: "bg-accent text-white dark:text-black" },
  "innings-break": { label: "Innings break", cls: "bg-warning-soft text-warning-soft-foreground" },
  completed: { label: "Result", cls: "bg-primary-soft text-primary-soft-foreground" },
  abandoned: { label: "Abandoned", cls: "bg-surface-muted text-muted-foreground" },
};

/** One fixture/result row: both teams with scores, status and result line. */
export function MatchCard({
  m,
  slotLabels,
  showContext = false,
  className,
}: {
  m: MatchListItem;
  /** Text for unresolved knockout slots, e.g. "Winner of Semi-final 1". */
  slotLabels?: { a: string; b: string };
  showContext?: boolean;
  className?: string;
}) {
  const st = STATUS[m.status];
  const winner = m.result?.winnerTeamId;
  const row = (team: MatchListItem["teamA"], fallback: string) => {
    const score = team ? m.scores.find((s) => s.teamId === team.id) : undefined;
    const lost = m.status === "completed" && winner && team && winner !== team.id;
    return (
      <div className={cn("flex items-center gap-3", lost && "opacity-60")}>
        {team ? (
          <TeamBadge colour={team.colour} icon={team.icon} size="sm" />
        ) : (
          <span className="grid size-10 place-items-center rounded-xl border-2 border-dashed border-border text-xs text-muted-foreground">?</span>
        )}
        <span className={cn("min-w-0 flex-1 truncate font-semibold", !team && "font-normal text-muted-foreground italic")}>
          {team?.name ?? fallback}
        </span>
        {score && (
          <span className="text-right tabular-nums">
            <span className="text-lg font-bold">
              {score.runs}/{score.wickets}
            </span>
            <span className="ml-1.5 text-xs text-muted-foreground">({score.overs})</span>
          </span>
        )}
      </div>
    );
  };

  return (
    <Link
      href={`/matches/${m.id}`}
      className={cn("group block rounded-3xl border border-border bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-primary/40", className)}
    >
      <div className="mb-3 flex items-center gap-2 text-xs">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold", st.cls)}>
          {m.status === "live" && <Radio className="size-3 animate-pulse" />}
          {st.label}
        </span>
        <span className="truncate text-muted-foreground">
          {showContext && (m.tournamentName ?? "Friendly")}
          {showContext && m.divisionName && ` · ${m.divisionName}`}
          {showContext && m.label && " · "}
          {m.label}
        </span>
        <ChevronRight className="ml-auto size-4 text-muted-foreground transition group-hover:translate-x-0.5" />
      </div>
      <div className="space-y-2">
        {row(m.teamA, slotLabels?.a ?? "To be decided")}
        {row(m.teamB, slotLabels?.b ?? "To be decided")}
      </div>
      {m.result && <p className="mt-3 text-sm font-medium text-primary">{m.result.summary}</p>}
    </Link>
  );
}
