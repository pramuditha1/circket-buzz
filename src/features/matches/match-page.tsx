"use client";

import { ArrowLeft, Ban, Coins, Trophy, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ClassificationPill } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card, Pill } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import { settle } from "@/lib/act";
import { cn, plural } from "@/lib/utils";
import { decideTieAction, undoLastBallAction } from "@/server/actions";
import type { MatchView } from "@/server/services/matches";
import { LiveScoring } from "./live-scoring";
import { MatchSetup } from "./match-setup";
import { InningsScorecard, summarizeView } from "./scorecard";

const KNOCKOUT = new Set(["round", "quarterfinal", "semifinal", "final"]);

export function MatchPage({ view }: { view: MatchView }) {
  const { match, teamA, teamB, tournament, division } = view;
  const back = match.tournamentId ? `/tournaments/${match.tournamentId}` : "/matches";

  return (
    <div className="space-y-5">
      <Link href={back} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {tournament ? tournament.name : "Matches"}
      </Link>

      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {teamA ? <TeamBadge colour={teamA.colour} icon={teamA.icon} size="md" /> : <Placeholder />}
          <span className="text-sm font-bold text-muted-foreground">vs</span>
          {teamB ? <TeamBadge colour={teamB.colour} icon={teamB.icon} size="md" /> : <Placeholder />}
          <h1 className="min-w-0 truncate text-xl font-extrabold tracking-tight sm:text-2xl">
            {view.slotLabels.a} <span className="font-medium text-muted-foreground">v</span> {view.slotLabels.b}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {match.label && <Pill>{match.label}</Pill>}
          {division && teamA && <ClassificationPill category={teamA.category} ageGroupKey={teamA.ageGroup} />}
          <Pill>
            {plural(match.rules.oversPerInnings, "over")} · {match.rules.playersPerSide}-a-side
          </Pill>
        </div>
      </header>

      {match.status === "scheduled" ? (
        <MatchSetup view={view} />
      ) : match.status === "live" || match.status === "innings-break" ? (
        <LiveScoring view={view} />
      ) : (
        <Result view={view} />
      )}
    </div>
  );
}

function Placeholder() {
  return <span className="grid size-14 place-items-center rounded-2xl border-2 border-dashed border-border text-muted-foreground">?</span>;
}

function Result({ view }: { view: MatchView }) {
  const router = useRouter();
  const { match, teamA, teamB } = view;
  const [tab, setTab] = useState(1);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const result = match.result;
  const abandoned = match.status === "abandoned";
  const needsTieBreak = result?.type === "tie" && !result.winnerTeamId && KNOCKOUT.has(match.stage);
  const winner = result?.winnerTeamId === teamA?.id ? teamA : result?.winnerTeamId === teamB?.id ? teamB : null;

  async function decide(teamId: string) {
    const r = await settle(decideTieAction(match.id, teamId, "super over"), { success: "Winner recorded" });
    if (r.ok) router.refresh();
  }

  return (
    <div className="space-y-5">
      <section
        className={cn(
          "relative overflow-hidden rounded-[2rem] p-6 text-center text-white shadow-card sm:p-8",
          abandoned ? "bg-gradient-to-br from-slate-600 to-slate-800" : "bg-gradient-to-br from-green-700 via-green-800 to-emerald-950",
        )}
      >
        {abandoned ? <Ban className="mx-auto size-10 text-white/80" /> : <Trophy className="mx-auto size-10 text-amber-300" />}
        {winner && (
          <div className="mt-3 flex justify-center">
            <TeamBadge colour={winner.colour} icon={winner.icon} size="lg" className="animate-flash ring-4 ring-white/30" />
          </div>
        )}
        <h2 className="mt-3 text-2xl font-extrabold sm:text-3xl">{result?.summary ?? "Match over"}</h2>
        <ScoreLine view={view} />
      </section>

      {needsTieBreak && teamA && teamB && (
        <Card className="p-5 text-center">
          <Coins className="mx-auto mb-2 size-7 text-amber-500" />
          <h3 className="text-lg font-bold">Tied: who won the tie-break?</h3>
          <p className="mb-4 text-sm text-muted-foreground">A knockout needs a winner (super over or bowl-out). Pick the team that went through.</p>
          <div className="flex flex-wrap justify-center gap-3">
            {[teamA, teamB].map((t) => (
              <Button key={t.id} size="lg" variant="outline" onClick={() => decide(t.id)}>
                <TeamBadge colour={t.colour} icon={t.icon} size="xs" /> {t.name}
              </Button>
            ))}
          </div>
        </Card>
      )}

      {view.innings.length > 0 && (
        <>
          <div role="tablist" aria-label="Innings" className="flex gap-2">
            {view.innings.map((i) => {
              const t = i.battingTeamId === teamA?.id ? teamA : teamB;
              const s = summarizeView(view, i.number)!;
              return (
                <button
                  key={i.id}
                  role="tab"
                  aria-selected={tab === i.number}
                  onClick={() => setTab(i.number)}
                  className={cn(
                    "flex h-11 items-center gap-2 rounded-2xl border-2 px-4 text-sm font-semibold transition",
                    tab === i.number ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface text-muted-foreground",
                  )}
                >
                  {t?.shortName} <span className="tabular-nums">{s.runs}/{s.wickets}</span>
                </button>
              );
            })}
          </div>
          <InningsScorecard view={view} inningsNo={view.innings.some((i) => i.number === tab) ? tab : view.innings[0].number} />
        </>
      )}

      {view.innings.some((i) => i.balls.length > 0) && (
        <div className="flex justify-end">
          <Button variant="ghost" onClick={() => setConfirmUndo(true)}>
            <Undo2 className="size-5" /> Correct the last ball
          </Button>
        </div>
      )}
      <Confirm
        open={confirmUndo}
        onOpenChange={setConfirmUndo}
        title="Reopen this match?"
        description="The last delivery is removed and the match goes back to live scoring. If this result had qualified a team for the next round, that slot is cleared again."
        confirmLabel="Reopen and undo"
        tone="primary"
        icon={<Undo2 className="size-6" />}
        onConfirm={async () => {
          const r = await settle(undoLastBallAction(match.id));
          if (r.ok) router.refresh();
        }}
      />
    </div>
  );
}

function ScoreLine({ view }: { view: MatchView }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-x-8 gap-y-2">
      {view.innings.map((i) => {
        const t = i.battingTeamId === view.teamA?.id ? view.teamA : view.teamB;
        const s = summarizeView(view, i.number)!;
        return (
          <p key={i.id} className="text-white/90">
            <span className="font-semibold">{t?.name}</span>{" "}
            <span className="text-2xl font-extrabold tabular-nums">
              {s.runs}/{s.wickets}
            </span>{" "}
            <span className="text-sm text-white/75">({s.overs})</span>
          </p>
        );
      })}
    </div>
  );
}
