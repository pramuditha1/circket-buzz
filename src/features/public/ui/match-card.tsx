import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { PublicMatchCard, PublicSide } from "@/contracts/public";
import type { MatchStatus } from "@/domain/types";
import { cn } from "@/lib/utils";
import { formatWhen, matchContext } from "./format";
import { TeamLogo } from "./team-logo";

export function StatusBadge({ status, className }: { status: MatchStatus; className?: string }) {
  if (status === "live")
    return (
      <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold tracking-wide text-white uppercase dark:text-black", className)}>
        <span className="size-2 animate-pulse rounded-full bg-white dark:bg-black" aria-hidden />
        Live
      </span>
    );
  const map: Record<Exclude<MatchStatus, "live">, { label: string; cls: string }> = {
    "innings-break": { label: "Innings break", cls: "bg-warning-soft text-warning-soft-foreground" },
    scheduled: { label: "Upcoming", cls: "bg-surface-muted text-muted-foreground" },
    completed: { label: "Result", cls: "bg-primary-soft text-primary-soft-foreground" },
    abandoned: { label: "No result", cls: "bg-surface-muted text-muted-foreground" },
  };
  const s = map[status];
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", s.cls, className)}>{s.label}</span>;
}

function SideRow({ side, m, big }: { side: PublicSide; m: PublicMatchCard; big?: boolean }) {
  const score = side.teamId ? m.scores.find((s) => s.teamId === side.teamId) : undefined;
  const winner = m.result?.winnerTeamId;
  const lost = m.status === "completed" && !!winner && !!side.teamId && winner !== side.teamId;
  return (
    <div className={cn("flex items-center gap-3", lost && "opacity-60")}>
      <TeamLogo team={side.team} size={big ? "md" : "sm"} />
      <span className={cn("min-w-0 flex-1 truncate font-semibold", big && "text-lg", !side.team && "font-normal text-muted-foreground italic")}>
        {side.team?.name ?? side.label}
      </span>
      {score && (
        <span className="shrink-0 text-right tabular-nums">
          <span className={cn("font-extrabold", big ? "text-2xl" : "text-lg")}>
            {score.runs}/{score.wickets}
          </span>
          <span className="ml-1 text-xs text-muted-foreground">({score.overs})</span>
        </span>
      )}
    </div>
  );
}

/** One match row for guests: both sides with logos and scores, status, result line. */
export function MatchCardView({
  m,
  showTournament = false,
  big = false,
  className,
}: {
  m: PublicMatchCard;
  showTournament?: boolean;
  big?: boolean;
  className?: string;
}) {
  const ctx = [showTournament ? m.tournament?.name : null, matchContext(m)].filter(Boolean).join(" · ");
  const when = m.status === "scheduled" ? formatWhen(m.scheduledAt) : null;
  return (
    <Link
      href={`/matches/${m.id}`}
      className={cn(
        "group block rounded-3xl border border-border bg-surface p-4 shadow-card transition active:scale-[0.99]",
        m.status === "live" && "border-accent/50 ring-1 ring-accent/30",
        className,
      )}
    >
      <div className="mb-3 flex items-center gap-2 text-xs">
        <StatusBadge status={m.status} />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{ctx}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </div>
      <div className="space-y-2.5">
        <SideRow side={m.sides[0]} m={m} big={big} />
        <SideRow side={m.sides[1]} m={m} big={big} />
      </div>
      {m.result ? (
        <p className="mt-3 text-sm font-semibold text-primary">{m.result.summary}</p>
      ) : when || m.venue ? (
        <p className="mt-3 text-sm text-muted-foreground">{[when, m.venue].filter(Boolean).join(" · ")}</p>
      ) : null}
    </Link>
  );
}
