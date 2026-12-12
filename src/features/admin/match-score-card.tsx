import { Clock, MapPin, Radio } from "lucide-react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import type { PublicMatchCard } from "@/contracts/public";
import { cn } from "@/lib/utils";
import { formatWhen } from "./ui/format";
import { TeamLogo } from "./ui/team-logo";

/** Admin home card: both teams, score so far, and one huge "Score" button. */
export function MatchScoreCard({ match }: { match: PublicMatchCard }) {
  const live = match.status === "live" || match.status === "innings-break";
  const where = [match.tournament?.name ?? "Friendly match", match.stage && match.stage !== "Friendly" ? match.stage : null].filter(Boolean).join(" · ");
  return (
    <li className={cn("rounded-3xl border bg-surface p-4 shadow-card", live ? "border-primary/50" : "border-border")}>
      <div className="flex min-h-7 items-center gap-2 text-sm text-muted-foreground">
        {live ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold tracking-wide whitespace-nowrap text-white uppercase dark:text-black">
            <Radio className="size-3.5" />
            {match.status === "innings-break" ? "Break" : "Live"}
          </span>
        ) : match.scheduledAt ? (
          <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-foreground">
            <Clock className="size-4" />
            {formatWhen(match.scheduledAt)}
          </span>
        ) : (
          <span className="font-semibold text-foreground">Time not set</span>
        )}
        {match.matchNo && <span className="ml-auto shrink-0 font-semibold">Match {match.matchNo}</span>}
      </div>
      <p className="mb-3 truncate text-sm text-muted-foreground">{where}</p>
      <div className="flex flex-col gap-2">
        {match.sides.map((side, i) => {
          const score = side.teamId ? match.scores.find((s) => s.teamId === side.teamId) : undefined;
          return (
            <div key={i} className="flex items-center gap-3">
              <TeamLogo team={side.team} size="sm" />
              <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{side.label}</span>
              {score && (
                <span className="shrink-0 text-right tabular-nums">
                  <span className="text-lg font-bold">
                    {score.runs}/{score.wickets}
                  </span>
                  <span className="ml-1 text-sm text-muted-foreground">({score.overs})</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      {match.venue && (
        <p className="mt-2 flex items-center gap-1 text-sm text-muted-foreground">
          <MapPin className="size-4" />
          {match.venue}
        </p>
      )}
      <Link href={`/admin/matches/${match.id}/score`} className={buttonClasses(live ? "primary" : "soft", "lg", "mt-4 w-full text-lg")}>
        {live ? "Score" : "Score this match"}
      </Link>
    </li>
  );
}
