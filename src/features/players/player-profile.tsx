import { ArrowLeft, Mars, Venus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BallIcon, BatIcon, GlovesIcon, ROLE_META } from "@/components/cricket-icons";
import { ClassificationPill } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Card, EmptyState, Pill } from "@/components/ui/misc";
import type { PlayerRow, TeamRow } from "@/db/schema";
import { ageOn, todayIso } from "@/domain/classification";
import { battingAverage, bowlingAverage, fieldingDismissals, fmt, type PlayerStats } from "@/domain/stats";
import { economy, oversText, strikeRate } from "@/domain/scoring";
import { formatDate } from "@/lib/utils";
import type { PlayerInningsLine } from "@/server/services/stats";

export function PlayerProfile({
  player,
  teams,
  stats,
  lines,
}: {
  player: PlayerRow;
  teams: TeamRow[];
  stats: PlayerStats | null;
  lines: PlayerInningsLine[];
}) {
  const { Icon, label } = ROLE_META[player.role];
  const b = stats?.batting;
  const w = stats?.bowling;
  const f = stats?.fielding;

  return (
    <div className="space-y-6">
      <Link href="/players" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Players
      </Link>

      <Card className="flex flex-wrap items-center gap-5 p-5 sm:p-6">
        <PlayerAvatar id={player.id} name={player.name} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold tracking-tight sm:text-3xl">
            {player.name}
            {player.jerseyNo !== null && <span className="ml-2 text-lg font-medium text-muted-foreground">#{player.jerseyNo}</span>}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Pill>
              <Icon /> {label}
            </Pill>
            {player.gender && (
              <Pill>
                {player.gender === "female" ? <Venus /> : <Mars />} {player.gender === "female" ? "Female" : "Male"}
              </Pill>
            )}
            {player.dateOfBirth && <Pill>Age {ageOn(player.dateOfBirth, todayIso())}</Pill>}
            <Pill>{player.battingHand === "left" ? "Left-hand bat" : "Right-hand bat"}</Pill>
            {player.bowlingStyle !== "none" && <Pill>{player.bowlingStyle === "spin" ? "Spin" : "Pace"} bowler</Pill>}
            {player.archived && <Pill className="bg-warning-soft text-warning-soft-foreground">Archived</Pill>}
          </div>
          {teams.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {teams.map((t) => (
                <li key={t.id}>
                  <Link href={`/teams/${t.id}`} className="inline-flex items-center gap-2 rounded-full bg-surface-muted py-1 pr-3 pl-1 text-sm font-medium hover:bg-primary-soft">
                    <TeamBadge colour={t.colour} icon={t.icon} size="xs" /> {t.name}
                    <ClassificationPill category={t.category} ageGroupKey={t.ageGroup} className="hidden sm:inline-flex" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {!stats || stats.matches === 0 ? (
        <EmptyState icon={<BatIcon />} title="No matches yet" description="Career numbers appear once this player takes part in a scored match." />
      ) : (
        <>
          <Section icon={<BatIcon />} title="Batting">
            <Tile label="Matches" value={stats.matches} />
            <Tile label="Runs" value={b!.runs} big />
            <Tile label="Highest" value={`${b!.highest}${b!.highestNotOut ? "*" : ""}`} big />
            <Tile label="Average" value={fmt(battingAverage(b!), 2)} />
            <Tile label="Strike rate" value={fmt(strikeRate(b!.runs, b!.balls), 1)} />
            <Tile label="50s / 100s" value={`${b!.fifties} / ${b!.hundreds}`} />
            <Tile label="Fours" value={b!.fours} />
            <Tile label="Sixes" value={b!.sixes} />
            <Tile label="Not outs" value={b!.notOuts} />
          </Section>
          <Section icon={<BallIcon />} title="Bowling">
            <Tile label="Overs" value={oversText(w!.legalBalls)} />
            <Tile label="Wickets" value={w!.wickets} big />
            <Tile label="Best" value={w!.best && w!.best.wickets > 0 ? `${w!.best.wickets}/${w!.best.runs}` : "–"} big />
            <Tile label="Economy" value={fmt(economy(w!.runs, w!.legalBalls), 2)} />
            <Tile label="Average" value={fmt(bowlingAverage(w!), 2)} />
            <Tile label="Maidens" value={w!.maidens} />
            <Tile label="3-wicket hauls" value={w!.threeWickets + w!.fiveWickets} />
          </Section>
          <Section icon={<GlovesIcon />} title="Fielding">
            <Tile label="Dismissals" value={fieldingDismissals(f!)} big />
            <Tile label="Catches" value={f!.catches} />
            <Tile label="Run outs" value={f!.runOuts} />
            <Tile label="Stumpings" value={f!.stumpings} />
          </Section>

          <section aria-labelledby="recent">
            <h2 id="recent" className="mb-3 text-lg font-bold">
              Match by match
            </h2>
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <thead className="bg-surface-muted text-xs text-muted-foreground uppercase">
                  <tr>
                    <th className="px-4 py-2 text-left">Match</th>
                    <th className="px-3 py-2 text-right">Batting</th>
                    <th className="px-4 py-2 text-right">Bowling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lines.map((l) => (
                    <tr key={l.matchId}>
                      <td className="px-4 py-2.5">
                        <Link href={`/matches/${l.matchId}`} className="font-semibold hover:underline">
                          v {l.opponent}
                        </Link>
                        {l.date && <span className="block text-xs text-muted-foreground">{formatDate(l.date.toISOString())}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {l.batting ? (
                          <>
                            <strong>
                              {l.batting.runs}
                              {l.batting.notOut ? "*" : ""}
                            </strong>{" "}
                            <span className="text-muted-foreground">({l.batting.balls})</span>
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {l.bowling ? (
                          <>
                            <strong>
                              {l.bowling.wickets}/{l.bowling.runs}
                            </strong>{" "}
                            <span className="text-muted-foreground">({oversText(l.bowling.legalBalls)})</span>
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold [&_svg]:size-5 [&_svg]:text-primary">
        {icon} {title}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{children}</div>
    </section>
  );
}

function Tile({ label, value, big }: { label: string; value: ReactNode; big?: boolean }) {
  return (
    <div className={big ? "rounded-2xl bg-primary-soft p-4 text-primary-soft-foreground" : "rounded-2xl border border-border bg-surface p-4"}>
      <p className="text-3xl font-extrabold tabular-nums">{value}</p>
      <p className={big ? "text-sm opacity-80" : "text-sm text-muted-foreground"}>{label}</p>
    </div>
  );
}
