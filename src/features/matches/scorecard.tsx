import { TeamBadge } from "@/components/team-badge";
import { ballLabel, deriveInnings, dismissalText, economy, oversText, strikeRate, type InningsSummary } from "@/domain/scoring";
import { fmt } from "@/domain/stats";
import { cn } from "@/lib/utils";
import type { MatchView } from "@/server/services/matches";

export function summarizeView(view: MatchView, inningsNo: number): InningsSummary | null {
  const inn = view.innings.find((i) => i.number === inningsNo);
  if (!inn) return null;
  return deriveInnings(inn.balls, {
    rules: view.match.rules,
    target: inn.target,
    oversLimit: inn.oversLimit,
    battingXiSize: view.match.playingXi?.[inn.battingTeamId]?.length,
  });
}

export function teamOf(view: MatchView, id: string | null | undefined) {
  if (id && view.teamA?.id === id) return view.teamA;
  if (id && view.teamB?.id === id) return view.teamB;
  return null;
}

export function playerName(view: MatchView, id: string | null | undefined): string {
  return (id && view.players[id]?.name) || "?";
}

/** Full scorecard for one innings: batting, extras, fall of wickets, bowling. */
export function InningsScorecard({ view, inningsNo }: { view: MatchView; inningsNo: number }) {
  const inn = view.innings.find((i) => i.number === inningsNo);
  const s = summarizeView(view, inningsNo);
  if (!inn || !s) return null;
  const batTeam = teamOf(view, inn.battingTeamId);
  const name = (id: string | null | undefined) => playerName(view, id);
  const xi = view.match.playingXi?.[inn.battingTeamId] ?? [];
  const didNotBat = xi.filter((id) => !s.batting.some((b) => b.playerId === id));
  const atCrease = new Set([inn.strikerId, inn.nonStrikerId]);

  return (
    <section aria-label={`${batTeam?.name} innings`} className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
      <header className="flex items-center gap-3 border-b border-border bg-surface-muted/60 px-4 py-3">
        {batTeam && <TeamBadge colour={batTeam.colour} icon={batTeam.icon} size="sm" />}
        <h3 className="min-w-0 flex-1 truncate text-lg font-bold">{batTeam?.name}</h3>
        <p className="text-right">
          <span className="text-2xl font-extrabold tabular-nums">
            {s.runs}/{s.wickets}
          </span>
          <span className="ml-1.5 text-sm text-muted-foreground">({s.overs} ov)</span>
        </p>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead className="text-xs text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-2 text-left">Batter</th>
              <th className="px-2 py-2 text-right">R</th>
              <th className="px-2 py-2 text-right">B</th>
              <th className="px-2 py-2 text-right">4s</th>
              <th className="px-2 py-2 text-right">6s</th>
              <th className="px-4 py-2 text-right">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {s.batting.map((b) => (
              <tr key={b.playerId}>
                <td className="px-4 py-2.5">
                  <span className="block font-semibold">
                    {name(b.playerId)}
                    {atCrease.has(b.playerId) && inn.status === "live" && <span aria-label="at the crease"> *</span>}
                  </span>
                  <span className="block text-xs text-muted-foreground">{dismissalText(b.out, b.retiredHurt, name)}</span>
                </td>
                <td className="px-2 py-2.5 text-right text-base font-bold tabular-nums">{b.runs}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{b.balls}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{b.fours}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{b.sixes}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{fmt(strikeRate(b.runs, b.balls), 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="space-y-1 border-t border-border px-4 py-3 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">
            Extras{" "}
            <span className="text-xs">
              (b {s.extras.byes}, lb {s.extras.legByes}, wd {s.extras.wides}, nb {s.extras.noBalls}
              {s.extras.penalty > 0 ? `, pen ${s.extras.penalty}` : ""})
            </span>
          </dt>
          <dd className="font-semibold tabular-nums">{s.extras.total}</dd>
        </div>
        <div className="flex justify-between gap-4 text-base font-bold">
          <dt>Total</dt>
          <dd className="tabular-nums">
            {s.runs}/{s.wickets} <span className="text-sm font-medium text-muted-foreground">({s.overs} ov, RR {fmt(s.runRate, 2)})</span>
          </dd>
        </div>
        {didNotBat.length > 0 && (
          <div className="pt-1 text-muted-foreground">
            <dt className="inline font-medium">Did not bat: </dt>
            <dd className="inline">{didNotBat.map((id) => name(id)).join(", ")}</dd>
          </div>
        )}
      </dl>

      {s.fallOfWickets.length > 0 && (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">Fall of wickets: </strong>
          {s.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${name(f.playerOutId)}, ${oversText(f.legalBalls)} ov)`).join(" · ")}
        </p>
      )}

      <div className="overflow-x-auto border-t border-border">
        <table className="w-full min-w-[30rem] text-sm">
          <thead className="text-xs text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-2 text-left">Bowler</th>
              <th className="px-2 py-2 text-right">O</th>
              <th className="px-2 py-2 text-right">M</th>
              <th className="px-2 py-2 text-right">R</th>
              <th className="px-2 py-2 text-right">W</th>
              <th className="px-2 py-2 text-right">Econ</th>
              <th className="px-4 py-2 text-right">Wd/Nb</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {s.bowling.map((b) => (
              <tr key={b.playerId}>
                <td className="px-4 py-2.5 font-semibold">{name(b.playerId)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{oversText(b.legalBalls)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{b.maidens}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{b.runs}</td>
                <td className="px-2 py-2.5 text-right text-base font-bold tabular-nums">{b.wickets}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{fmt(economy(b.runs, b.legalBalls), 2)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {b.wides}/{b.noBalls}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A delivery chip: "4", "W", "wd", "nb2"… coloured by outcome. */
export function BallChip({ ball, className }: { ball: Parameters<typeof ballLabel>[0]; className?: string }) {
  const label = ballLabel(ball);
  const wicket = !!ball.wicket && ball.wicket.kind !== "retired-hurt";
  const extra = ball.extras.wides > 0 || ball.extras.noBalls > 0;
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums",
        wicket
          ? "bg-accent text-white dark:text-black"
          : ball.batRuns === 6
            ? "bg-amber-400 text-amber-950"
            : ball.batRuns === 4
              ? "bg-primary text-primary-foreground"
              : extra
                ? "bg-warning-soft text-warning-soft-foreground"
                : "bg-surface-muted text-foreground",
        label.length > 3 && "w-auto min-w-9 rounded-full px-2",
        className,
      )}
      aria-label={wicket ? "wicket" : label}
    >
      {label}
    </span>
  );
}
