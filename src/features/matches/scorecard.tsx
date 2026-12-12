import type { PublicInnings, PublicMatch, PublicTeamRef } from "@/contracts/public";
import { economy, strikeRate } from "@/domain/scoring";
import { TeamLogo } from "@/features/public/ui/team-logo";
import { fmtRate } from "@/features/public/ui/format";
import { cn } from "@/lib/utils";

export function teamById(m: PublicMatch, id: string | null | undefined): PublicTeamRef | null {
  if (!id) return null;
  return m.sides.find((s) => s.teamId === id)?.team ?? null;
}

export function teamNameById(m: PublicMatch, id: string | null | undefined): string {
  if (!id) return "Team";
  const side = m.sides.find((s) => s.teamId === id);
  return side?.team?.name ?? side?.label ?? "Team";
}

const fmt1 = (n: number | null) => (n === null || !Number.isFinite(n) ? "–" : n.toFixed(1));

/** Full scorecard for one innings: batting, extras, total, fall of wickets, bowling. */
export function InningsScorecard({ m, inn }: { m: PublicMatch; inn: PublicInnings }) {
  const team = teamById(m, inn.battingTeamId);
  const xi = m.playingXi?.[inn.battingTeamId] ?? [];
  const batted = new Set(inn.batting.map((b) => b.playerId));
  const didNotBat = xi.filter((p) => !batted.has(p.id));
  const atCrease = new Set([inn.strikerId, inn.nonStrikerId]);
  const live = inn.status === "live";

  return (
    <section aria-label={`${teamNameById(m, inn.battingTeamId)} batting`} className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
      <header className="flex items-center gap-3 border-b border-border bg-surface-muted/60 px-4 py-3">
        <TeamLogo team={team} size="sm" />
        <h3 className="min-w-0 flex-1 truncate text-base font-bold">{teamNameById(m, inn.battingTeamId)}</h3>
        <p className="shrink-0 text-right">
          <span className="text-xl font-extrabold tabular-nums">
            {inn.runs}/{inn.wickets}
          </span>
          <span className="ml-1 text-sm text-muted-foreground">({inn.overs})</span>
        </p>
      </header>

      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col />
          <col className="w-9" />
          <col className="w-9" />
          <col className="w-8" />
          <col className="w-8" />
          <col className="w-14" />
        </colgroup>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pl-4 text-left font-semibold">Batter</th>
            <th className="px-1.5 py-2 text-right font-semibold">R</th>
            <th className="px-1.5 py-2 text-right font-semibold">B</th>
            <th className="px-1.5 py-2 text-right font-semibold">4s</th>
            <th className="px-1.5 py-2 text-right font-semibold">6s</th>
            <th className="py-2 pr-4 pl-1.5 text-right font-semibold">SR</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {inn.batting.map((b) => {
            const here = live && atCrease.has(b.playerId);
            return (
              <tr key={b.playerId} className={cn(here && "bg-primary-soft/40")}>
                <td className="max-w-0 py-2 pl-4">
                  <span className="block truncate font-semibold">
                    {b.name}
                    {here && <span className="text-primary"> *</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{b.howOut}</span>
                </td>
                <td className="px-1.5 py-2 text-right text-base font-bold tabular-nums">{b.runs}</td>
                <td className="px-1.5 py-2 text-right tabular-nums">{b.balls}</td>
                <td className="px-1.5 py-2 text-right tabular-nums">{b.fours}</td>
                <td className="px-1.5 py-2 text-right tabular-nums">{b.sixes}</td>
                <td className="py-2 pr-4 pl-1.5 text-right text-xs tabular-nums">{fmt1(strikeRate(b.runs, b.balls))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <dl className="space-y-1.5 border-t border-border px-4 py-3 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">
            Extras{" "}
            <span className="text-xs">
              (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes}
              {inn.extras.penalty > 0 ? `, pen ${inn.extras.penalty}` : ""})
            </span>
          </dt>
          <dd className="font-semibold tabular-nums">{inn.extras.total}</dd>
        </div>
        <div className="flex justify-between gap-4 text-base font-bold">
          <dt>Total</dt>
          <dd className="tabular-nums">
            {inn.runs}/{inn.wickets}{" "}
            <span className="text-sm font-medium text-muted-foreground">
              ({inn.overs} ov, run rate {fmtRate(inn.runRate)})
            </span>
          </dd>
        </div>
        {didNotBat.length > 0 && (
          <div className="pt-1 text-muted-foreground">
            <dt className="inline font-medium">{live ? "Yet to bat: " : "Did not bat: "}</dt>
            <dd className="inline">{didNotBat.map((p) => p.name).join(", ")}</dd>
          </div>
        )}
      </dl>

      {inn.fallOfWickets.length > 0 && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="mb-1 font-semibold">Fall of wickets</p>
          <p className="text-muted-foreground">
            {inn.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${f.name}, ${f.overs})`).join(" · ")}
          </p>
        </div>
      )}

      {inn.bowling.length > 0 && (
        <table className="w-full table-fixed border-t border-border text-sm">
          <colgroup>
            <col />
            <col className="w-10" />
            <col className="w-10" />
            <col className="w-10" />
            <col className="w-16" />
          </colgroup>
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-2 pl-4 text-left font-semibold">Bowler</th>
              <th className="px-1.5 py-2 text-right font-semibold">O</th>
              <th className="px-1.5 py-2 text-right font-semibold">R</th>
              <th className="px-1.5 py-2 text-right font-semibold">W</th>
              <th className="py-2 pr-4 pl-1.5 text-right font-semibold">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {inn.bowling.map((b) => (
              <tr key={b.playerId} className={cn(live && inn.bowlerId === b.playerId && "bg-primary-soft/40")}>
                <td className="max-w-0 py-2 pl-4">
                  <span className="block truncate font-semibold">{b.name}</span>
                  {(b.wides > 0 || b.noBalls > 0) && (
                    <span className="block text-xs text-muted-foreground">
                      {[b.wides ? `${b.wides} wide${b.wides === 1 ? "" : "s"}` : null, b.noBalls ? `${b.noBalls} no ball${b.noBalls === 1 ? "" : "s"}` : null]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  )}
                </td>
                <td className="px-1.5 py-2 text-right tabular-nums">{b.overs}</td>
                <td className="px-1.5 py-2 text-right tabular-nums">{b.runs}</td>
                <td className="px-1.5 py-2 text-right text-base font-bold tabular-nums">{b.wickets}</td>
                <td className="py-2 pr-4 pl-1.5 text-right text-xs tabular-nums">{fmtRate(economy(b.runs, b.legalBalls))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
