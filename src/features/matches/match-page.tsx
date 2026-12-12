"use client";

import { ChevronLeft, Medal, Pencil, Trophy } from "lucide-react";
import Link from "next/link";
import type { PublicInnings, PublicMatch } from "@/contracts/public";
import { BallChips } from "@/features/public/ui/ball-chips";
import { PollLine, TabBar, useHashTab } from "@/features/public/ui/bits";
import { fmtRate, formatWhen, isLiveStatus } from "@/features/public/ui/format";
import { StatusBadge } from "@/features/public/ui/match-card";
import { TeamLogo } from "@/features/public/ui/team-logo";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { InningsScorecard, teamById, teamNameById } from "./scorecard";

const TABS = ["live", "scorecard", "info"] as const;
type Tab = (typeof TABS)[number];

/** Guest match page: big live score, batters/bowler, this over; scorecard and info tabs. Polls. */
export function MatchPage({ initial, isAdmin }: { initial: PublicMatch; isAdmin: boolean }) {
  const { data: m, status, lastOkAt } = usePoll<PublicMatch>(`/api/public/match/${initial.id}`, { initial });
  const live = isLiveStatus(m.status);
  const [tab, setTab] = useHashTab<Tab>(TABS, "live");
  const ctx = [m.matchNo ? `Match ${m.matchNo}` : null, m.stage || null].filter(Boolean).join(" · ");

  return (
    <div className={cn("mx-auto max-w-xl", isAdmin && "pb-20")}>
      <div className="mb-3 flex items-center gap-2 text-sm">
        {m.tournament ? (
          <Link href={`/tournaments/${m.tournament.id}`} className="-ml-2 flex min-h-11 min-w-0 items-center gap-1 rounded-xl px-2 font-medium text-muted-foreground">
            <ChevronLeft className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{m.tournament.name}</span>
          </Link>
        ) : (
          <span className="text-muted-foreground">Friendly</span>
        )}
        <span className="ml-auto shrink-0">
          <StatusBadge status={m.status} />
        </span>
      </div>

      <ScoreHero m={m} />

      <div className="mt-2 flex items-center justify-between gap-3 px-1">
        <span className="truncate text-xs text-muted-foreground">{ctx}</span>
        {(live || m.status === "scheduled") && <PollLine status={status} lastOkAt={lastOkAt} />}
      </div>

      <TabBar
        className="mt-4"
        label="Match sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "live", label: live ? "Live" : "Summary" },
          { value: "scorecard", label: "Scorecard" },
          { value: "info", label: "Info" },
        ]}
      />

      <div className="mt-4 space-y-4">
        {tab === "live" && <LiveSection m={m} />}
        {tab === "scorecard" &&
          (m.innings.length ? (
            (live ? [...m.innings].reverse() : m.innings).map((inn) => <InningsScorecard key={inn.number} m={m} inn={inn} />)
          ) : (
            <p className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">The scorecard appears after the first ball.</p>
          ))}
        {tab === "info" && <InfoSection m={m} />}
      </div>

      {isAdmin && m.status !== "completed" && m.status !== "abandoned" && (
        <div className="fixed inset-x-0 bottom-16 z-20 px-4 pb-3 md:bottom-0 md:pl-64">
          <div className="mx-auto max-w-xl">
            <Link
              href={`/admin/matches/${m.id}/score`}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-base font-bold text-primary-foreground shadow-lg"
            >
              <Pencil className="size-5" aria-hidden /> Score this match
            </Link>
          </div>
        </div>
      )}
      {isAdmin && (m.status === "completed" || m.status === "abandoned") && (
        <p className="mt-6 text-center">
          <Link href={`/admin/matches/${m.id}/score`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            Edit result (admin)
          </Link>
        </p>
      )}
    </div>
  );
}

function inningsOf(m: PublicMatch, teamId: string | null): PublicInnings | undefined {
  return teamId ? m.innings.find((i) => i.battingTeamId === teamId) : undefined;
}

function ScoreHero({ m }: { m: PublicMatch }) {
  const current = m.innings[m.innings.length - 1];
  const liveInn = m.status === "live" && current?.status === "live" ? current : null;
  return (
    <section className="rounded-3xl border border-border bg-surface p-4 shadow-card" aria-label="Score">
      <div className="space-y-3">
        {m.sides.map((side, i) => {
          const inn = inningsOf(m, side.teamId);
          const batting = !!liveInn && inn === liveInn;
          const lost = m.status === "completed" && !!m.result?.winnerTeamId && !!side.teamId && m.result.winnerTeamId !== side.teamId;
          return (
            <div key={i} className={cn("flex items-center gap-3", lost && "opacity-60")}>
              <TeamLogo team={side.team} size={batting ? "lg" : "md"} />
              <div className="min-w-0 flex-1">
                <p className={cn("truncate font-bold", batting ? "text-lg" : "text-base", !side.team && "font-normal text-muted-foreground italic")}>
                  {side.team?.name ?? side.label}
                </p>
                {batting && <p className="text-xs font-semibold text-primary">Batting</p>}
                {!inn && m.status !== "scheduled" && m.innings.length > 0 && <p className="text-xs text-muted-foreground">Yet to bat</p>}
              </div>
              {inn && (
                <p className="shrink-0 text-right tabular-nums">
                  <span className={cn("block leading-none font-extrabold tracking-tight", batting ? "text-[44px]" : "text-2xl")}>
                    {inn.runs}/{inn.wickets}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    ({inn.overs}
                    {inn.oversLimit ? `/${inn.oversLimit}` : ""} ov)
                  </span>
                </p>
              )}
            </div>
          );
        })}
      </div>
      <HeroFooter m={m} />
    </section>
  );
}

function HeroFooter({ m }: { m: PublicMatch }) {
  const current = m.innings[m.innings.length - 1];
  if (m.result) {
    return (
      <div className="mt-4 rounded-2xl bg-primary-soft px-4 py-3 text-primary-soft-foreground">
        <p className="flex items-center gap-2 text-base font-bold">
          <Trophy className="size-5 shrink-0" aria-hidden /> {m.result.summary}
        </p>
        {m.result.reason && m.result.method !== "walkover" && m.result.method !== "abandoned" && <p className="mt-0.5 text-sm">{m.result.reason}</p>}
        {m.playerOfMatch && (
          <p className="mt-1 flex items-center gap-2 text-sm font-medium">
            <Medal className="size-4 shrink-0" aria-hidden /> Player of the match: {m.playerOfMatch.name}
          </p>
        )}
      </div>
    );
  }
  if (m.status === "scheduled") {
    const when = formatWhen(m.scheduledAt);
    return (
      <p className="mt-4 rounded-2xl bg-surface-muted px-4 py-3 text-sm font-medium">
        {when ? `Starts ${when}` : "Not started yet"}
        {m.venue ? ` · ${m.venue}` : ""}
      </p>
    );
  }
  if (m.status === "innings-break" && current) {
    const chasing = teamNameById(m, current.bowlingTeamId);
    return (
      <p className="mt-4 rounded-2xl bg-warning-soft px-4 py-3 text-base font-bold text-warning-soft-foreground">
        Innings break · {chasing} need {current.runs + 1} to win
      </p>
    );
  }
  if (current && current.status === "live") {
    const chase = current.target !== null && current.runsNeeded !== null;
    return (
      <div className="mt-4 space-y-1">
        {chase && (
          <p className="rounded-2xl bg-accent-soft px-4 py-3 text-base font-bold text-accent-soft-foreground">
            {current.runsNeeded! <= 0
              ? "Target reached"
              : `${teamNameById(m, current.battingTeamId)} need ${current.runsNeeded} off ${current.ballsRemaining} ball${current.ballsRemaining === 1 ? "" : "s"}`}
          </p>
        )}
        <p className="px-1 text-sm text-muted-foreground">
          Run rate <strong className="text-foreground tabular-nums">{fmtRate(current.runRate)}</strong>
          {chase && current.requiredRate !== null && (
            <>
              {" "}
              · Needed <strong className="text-foreground tabular-nums">{fmtRate(current.requiredRate)}</strong> an over
            </>
          )}
          {current.target !== null && <> · Target {current.target}</>}
        </p>
      </div>
    );
  }
  return null;
}

function LiveSection({ m }: { m: PublicMatch }) {
  const current = m.innings[m.innings.length - 1];
  if (!current) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">
        {m.status === "scheduled" ? "The live score appears here when the match starts." : "No balls bowled."}
      </div>
    );
  }
  const live = m.status === "live" && current.status === "live";
  const batters = [current.strikerId, current.nonStrikerId]
    .filter((id): id is string => !!id)
    .map((id) => ({ id, card: current.batting.find((b) => b.playerId === id) }));
  const bowler = current.bowlerId ? current.bowling.find((b) => b.playerId === current.bowlerId) : undefined;

  return (
    <>
      {live && (
        <section className="rounded-3xl border border-border bg-surface p-4 shadow-card" aria-label="At the crease">
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Batting</h2>
          <ul className="divide-y divide-border">
            {batters.length === 0 && <li className="py-2 text-muted-foreground">New batter coming in…</li>}
            {batters.map(({ id, card }) => (
              <li key={id} className="flex items-center gap-2 py-2">
                <span className={cn("size-2.5 rounded-full", id === current.strikerId ? "bg-primary" : "bg-transparent")} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-base font-semibold">
                  {card?.name ?? m.playingXi?.[current.battingTeamId]?.find((p) => p.id === id)?.name ?? "Batter"}
                  {id === current.strikerId && <span className="sr-only"> (on strike)</span>}
                </span>
                <span className="text-lg font-extrabold tabular-nums">{card?.runs ?? 0}</span>
                <span className="w-10 text-right text-sm text-muted-foreground tabular-nums">({card?.balls ?? 0})</span>
              </li>
            ))}
          </ul>
          <h2 className="mt-3 mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Bowling</h2>
          {bowler ? (
            <p className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-base font-semibold">{bowler.name}</span>
              <span className="text-sm tabular-nums">
                <strong className="text-base">{bowler.wickets}-{bowler.runs}</strong> <span className="text-muted-foreground">({bowler.overs} ov)</span>
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground">New bowler coming on…</p>
          )}
          <div className="mt-4 flex items-center gap-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">This over</h2>
            {current.freeHitNext && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950">Free hit</span>}
          </div>
          <BallChips className="mt-2" labels={current.thisOver} empty="New over" />
          {current.partnership.balls > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              Partnership {current.partnership.runs} ({current.partnership.balls} balls)
            </p>
          )}
        </section>
      )}

      {current.recent.length > 0 && (
        <section className="rounded-3xl border border-border bg-surface p-4 shadow-card" aria-label="Recent balls">
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Recent balls</h2>
          <BallChips labels={current.recent} size="sm" />
        </section>
      )}

      {m.innings.length > 0 && (
        <section className="rounded-3xl border border-border bg-surface p-4 shadow-card" aria-label="Innings">
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Innings</h2>
          <ul className="divide-y divide-border">
            {m.innings.map((inn) => (
              <li key={inn.number} className="flex items-center gap-3 py-2">
                <TeamLogo team={teamById(m, inn.battingTeamId)} size="xs" />
                <span className="min-w-0 flex-1 truncate font-medium">{teamNameById(m, inn.battingTeamId)}</span>
                <span className="font-bold tabular-nums">
                  {inn.runs}/{inn.wickets}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">({inn.overs})</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted-foreground">Tap Scorecard for every batter and bowler.</p>
        </section>
      )}
    </>
  );
}

function InfoSection({ m }: { m: PublicMatch }) {
  const r = m.rules;
  const toss = m.toss ? `${teamNameById(m, m.toss.winnerTeamId)} won the toss and chose to ${m.toss.decision}` : null;
  const rows: [string, string | null][] = [
    ["League", m.tournament?.name ?? "Friendly"],
    ["Match", [m.matchNo ? `Match ${m.matchNo}` : null, m.stage].filter(Boolean).join(" · ") || null],
    ["When", formatWhen(m.scheduledAt)],
    ["Ground", m.venue],
    ["Toss", toss],
    ["Overs", `${r.oversPerInnings} per side`],
    ["Players", `${r.playersPerSide} per side`],
    ["Max overs per bowler", r.maxOversPerBowler ? String(r.maxOversPerBowler) : "Auto"],
    ["Wide / No ball", `${r.wideRuns} run / ${r.noBallRuns} run`],
    ["Free hit after no ball", r.freeHit ? "Yes" : "No"],
    ["Last batter can bat alone", r.lastBatterCanBat ?? r.lastManStands ? "Yes" : "No"],
    ["Retire at", r.retireAtRuns ? `${r.retireAtRuns} runs` : null],
  ];
  return (
    <section className="rounded-3xl border border-border bg-surface p-4 shadow-card">
      <dl className="divide-y divide-border">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5 text-sm">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-right font-medium">{v}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}
