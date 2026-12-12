"use client";

import { ArrowLeftRight, ChevronLeft, CloudOff, Ellipsis, Lock, Medal, RotateCcw, Trophy, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import { Stepper } from "@/components/ui/stepper";
import type { ScorerMatch } from "@/contracts/scoring";
import type { LiveView, ScoringEvent } from "@/domain/match-engine";
import { ballLabel, oversText, suggestRevisedTarget } from "@/domain/scoring";
import type { RetirementKind } from "@/domain/types";
import { BallChips } from "@/features/public/ui/ball-chips";
import { cn } from "@/lib/utils";
import { useOutbox, type OutboxSnapshot } from "./outbox";
import { AddPlayerForm, BatterPicker, BowlerPicker, ExtrasSheet, OutSheet, type ExtraKind } from "./sheets";
import { OpenersScreen, SetupScreen, type Act } from "./setup";
import { BottomBar, nameOf, PadKey, ScreenTitle, StatusChip, teamNameOf, Tile, usePendingTooLong, vibrate } from "./ui";

type MoreView = null | "menu" | "bowler" | "batter" | "retire" | "add" | "adjust" | "walkover";
type ConfirmKind = null | "endInnings" | "abandon";

/** The scorer: setup → openers → pad (wickets, extras, over changes) → innings break → result. */
export function Scorer({ initial }: { initial: ScorerMatch }) {
  const onError = useCallback((msg: string) => toast.error(msg), []);
  const [snap, box] = useOutbox(initial.id, initial, onError);
  const m = snap.view;
  const live = snap.live;
  const [more, setMore] = useState<MoreView>(null);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [details, setDetails] = useState(false);

  const actFn = useCallback(
    (type: ScoringEvent["type"], payload: unknown, done?: string) => {
      const r = box.enqueue(type, payload as never);
      if (!r.ok) {
        toast.error(r.error);
        return false;
      }
      vibrate();
      if (done) toast(done, { duration: 1500 });
      return true;
    },
    [box],
  );
  const act = actFn as Act;

  const title = `${m.sideA.name} v ${m.sideB.name}`;
  const inn = m.innings[m.innings.length - 1] ?? null;
  const isLive = m.status === "live" && inn?.status === "live";
  const noBallsYet = (inn?.balls.length ?? 0) === 0;

  let screen: React.ReactNode;
  if (m.status === "scheduled") screen = <SetupScreen m={m} act={act} onWalkover={() => setMore("walkover")} />;
  else if (m.status === "innings-break") screen = <InningsBreak m={m} live={live} act={act} onMore={() => setMore("menu")} />;
  else if (m.status === "completed" || m.status === "abandoned") screen = <Finish m={m} live={live} act={act} />;
  else if (isLive && noBallsYet && (live.needsBatter || live.needsBowler) && !(inn?.strikerId && inn?.nonStrikerId))
    screen = <OpenersScreen key={inn?.number} m={m} live={live} act={act} />;
  else if (isLive && live.needsBatter)
    screen = (
      <div>
        <ScreenTitle sub={!live.crease.strikerId ? "Comes in on strike" : "Comes in at the other end"}>Who comes in?</ScreenTitle>
        <BatterPicker m={m} live={live} act={act} />
        <PadFooter live={live} act={act} m={m} onMore={() => setMore("menu")} />
      </div>
    );
  else if (isLive && live.needsBowler)
    screen = (
      <div>
        <ScreenTitle sub="Greyed players can't bowl this over.">Choose the next bowler</ScreenTitle>
        <BowlerPicker m={m} live={live} act={act} />
        <PadFooter live={live} act={act} m={m} onMore={() => setMore("menu")} />
      </div>
    );
  else screen = <Pad m={m} live={live} act={act} onMore={() => setMore("menu")} />;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      <header className="flex items-center gap-2 border-b border-border bg-surface px-2 py-1.5">
        <Link href="/admin" aria-label="Back to matches" className="grid size-12 shrink-0 place-items-center rounded-xl text-muted-foreground">
          <ChevronLeft className="size-6" />
        </Link>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
        <StatusChip snap={snap} onClick={() => setDetails(true)} />
      </header>
      <Banners snap={snap} matchId={m.id} />
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
        <div className="mx-auto flex min-h-full max-w-md flex-col">{screen}</div>
      </main>

      <MoreSheets view={more} setView={setMore} m={m} live={live} act={act} onConfirm={setConfirm} />
      <Confirm
        open={confirm === "endInnings"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="End this innings now?"
        description="Use this when the batting side can't continue or time is up."
        confirmLabel="End innings"
        onConfirm={() => act("endInnings", { reason: "manual" }, "Innings ended")}
      />
      <Confirm
        open={confirm === "abandon"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Abandon this match?"
        description="The match ends with no result (for example rain). Both teams get the no-result points."
        confirmLabel="Abandon match"
        onConfirm={() => act("abandon", { reason: "Abandoned" }, "Match abandoned")}
      />
      <ConflictSheet snap={snap} onAccept={() => box.acceptServerState()} />
      <Modal open={details} onOpenChange={setDetails} title="Saving">
        <SaveDetails snap={snap} onRetry={() => void box.flush()} />
      </Modal>
    </div>
  );
}

function Banners({ snap, matchId }: { snap: OutboxSnapshot; matchId: string }) {
  const tooLong = usePendingTooLong(snap.pendingSince);
  if (snap.status === "offline")
    return (
      <p role="status" className="flex items-center gap-2 bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-950">
        <CloudOff className="size-4 shrink-0" aria-hidden />
        {tooLong ? "Don't close this page until it says Saved." : "Keep scoring. Balls send when signal returns."}
      </p>
    );
  if (snap.status === "auth")
    return (
      <Link href={`/login?next=${encodeURIComponent(`/admin/matches/${matchId}/score`)}`} className="flex items-center gap-2 bg-accent-soft px-4 py-2 text-sm font-semibold text-accent-soft-foreground">
        <Lock className="size-4 shrink-0" aria-hidden /> Log in to save. Your balls are kept on this phone. Tap to log in.
      </Link>
    );
  return null;
}

function SaveDetails({ snap, onRetry }: { snap: OutboxSnapshot; onRetry: () => void }) {
  return (
    <div className="space-y-3 text-sm">
      <p>
        {snap.pendingCount === 0 ? "Every ball is saved on the server." : `${snap.pendingCount} change${snap.pendingCount === 1 ? "" : "s"} waiting on this phone.`}
      </p>
      {snap.error && <p className="rounded-xl bg-accent-soft px-3 py-2 text-accent-soft-foreground">{snap.error}</p>}
      {snap.view.lastScorer && <p className="text-muted-foreground">Last saved by {snap.view.lastScorer.username}.</p>}
      {snap.pendingCount > 0 && (
        <Button className="w-full" onClick={onRetry}>
          Try sending now
        </Button>
      )}
    </div>
  );
}

function ConflictSheet({ snap, onAccept }: { snap: OutboxSnapshot; onAccept: () => void }) {
  const c = snap.conflict;
  return (
    <Modal open={!!c} onOpenChange={() => undefined} title="Scored on another phone">
      <p>Someone else scored this match. To avoid counting balls twice, this phone switches to their score.</p>
      {c && c.discarded.length > 0 && (
        <p className="mt-3 rounded-xl bg-surface-muted px-3 py-2 text-sm">
          Your {c.discarded.length} unsent ball{c.discarded.length === 1 ? "" : "s"}: <strong>{c.discarded.join(", ")}</strong>. Re-enter any that are really missing.
        </p>
      )}
      <Button size="lg" className="mt-4 w-full" onClick={onAccept}>
        Use the latest score
      </Button>
    </Modal>
  );
}

/** Score header used by the pad and the pickers. */
function ScoreHeader({ m, live }: { m: ScorerMatch; live: LiveView }) {
  const cur = live.current;
  if (!cur) return null;
  const s = cur.summary;
  const limit = m.innings[m.innings.length - 1]?.oversLimit ?? m.rules.oversPerInnings;
  return (
    <section aria-label="Score" className="mb-3">
      <p className="text-sm font-semibold text-muted-foreground">{teamNameOf(m, cur.battingTeamId)} batting</p>
      <p className="flex items-baseline gap-3">
        <span className="text-[44px] leading-none font-extrabold tracking-tight tabular-nums">
          {s.runs}/{s.wickets}
        </span>
        <span className="text-lg text-muted-foreground tabular-nums">
          {s.overs} <span className="text-sm">of {limit} overs</span>
        </span>
      </p>
      {live.chase && <p className="mt-1 text-base font-bold text-accent">{live.chase}</p>}
    </section>
  );
}

function Pad({ m, live, act, onMore }: { m: ScorerMatch; live: LiveView; act: Act; onMore: () => void }) {
  const [extra, setExtra] = useState<ExtraKind | null>(null);
  const [out, setOut] = useState(false);
  const [retire, setRetire] = useState(false);
  const cur = live.current;
  const s = cur?.summary;
  const { strikerId, nonStrikerId, bowlerId } = live.crease;
  const card = (id: string | null) => (id ? s?.batting.find((b) => b.playerId === id) : undefined);
  const bowl = bowlerId ? s?.bowling.find((b) => b.playerId === bowlerId) : undefined;
  const run = (n: number) => act("ball", { batRuns: n, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 } });

  return (
    <div className="flex flex-1 flex-col">
      <ScoreHeader m={m} live={live} />

      <section aria-label="This over" className="mb-3 flex min-h-9 items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground uppercase">This over</span>
        <BallChips labels={live.thisOver.map(ballLabel)} size="sm" empty="New over" />
        {live.freeHitNext && <span className="ml-auto rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950">Free hit</span>}
      </section>

      {live.retireSuggested.length > 0 && (
        <div className="mb-3 flex items-center gap-2 rounded-2xl bg-amber-100 px-3 py-2 text-sm text-amber-950">
          <span className="flex-1">
            <strong>{nameOf(m, live.retireSuggested[0])}</strong> reached {m.rules.retireAtRuns} runs.
          </span>
          <Button variant="outline" className="h-12" onClick={() => act("retire", { playerId: live.retireSuggested[0], kind: "retired" }, "Retired")}>
            Retire
          </Button>
        </div>
      )}

      <button
        type="button"
        onClick={() => act("swap", {}, "Batters swapped")}
        aria-label="Swap batters"
        className="mb-2 w-full rounded-2xl border border-border bg-surface px-3 py-1 text-left"
      >
        {[strikerId, nonStrikerId].map((id, i) =>
          id ? (
            <span key={id} className="flex min-h-11 items-center gap-2">
              <span className={cn("size-3 rounded-full", i === 0 ? "bg-primary" : "bg-transparent ring-1 ring-border")} aria-hidden />
              <span className={cn("min-w-0 flex-1 truncate", i === 0 ? "text-lg font-bold" : "font-medium")}>{nameOf(m, id)}</span>
              <span className="text-lg font-extrabold tabular-nums">{card(id)?.runs ?? 0}</span>
              <span className="w-10 text-right text-sm text-muted-foreground tabular-nums">({card(id)?.balls ?? 0})</span>
            </span>
          ) : null,
        )}
      </button>
      <p className="mb-3 flex items-center gap-2 px-1 text-sm">
        <span className="text-muted-foreground">Bowling</span>
        <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(m, bowlerId)}</span>
        {bowl && (
          <span className="tabular-nums">
            {oversText(bowl.legalBalls)} ov · {bowl.wickets}-{bowl.runs}
          </span>
        )}
      </p>

      <div className="sticky bottom-0 -mx-4 mt-auto border-t border-border bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((n) => (
            <PadKey key={n} onClick={() => run(n)}>
              {n}
            </PadKey>
          ))}
          <PadKey tone="four" onClick={() => run(4)}>
            4
          </PadKey>
          <PadKey tone="six" onClick={() => run(6)}>
            6
          </PadKey>
          <PadKey tone="out" className="col-span-2" onClick={() => setOut(true)}>
            OUT
          </PadKey>
          <PadKey tone="extra" onClick={() => setExtra("wide")}>
            Wide
          </PadKey>
          <PadKey tone="extra" onClick={() => setExtra("noBall")}>
            No ball
          </PadKey>
          <PadKey tone="extra" onClick={() => setExtra("bye")}>
            Bye
          </PadKey>
          <PadKey tone="extra" onClick={() => setExtra("legBye")}>
            Leg bye
          </PadKey>
          <UndoKey m={m} live={live} act={act} className="col-span-2" />
          <PadKey tone="soft" onClick={() => act("swap", {}, "Batters swapped")}>
            <ArrowLeftRight /> Swap
          </PadKey>
          <PadKey tone="soft" onClick={onMore}>
            <Ellipsis /> More
          </PadKey>
        </div>
      </div>

      <ExtrasSheet kind={extra} m={m} act={act} onClose={() => setExtra(null)} />
      <OutSheet open={out} m={m} live={live} act={act} onClose={() => setOut(false)} onRetire={() => setRetire(true)} />
      <Modal open={retire} onOpenChange={setRetire} title="Retire batter">
        <RetireForm m={m} live={live} act={act} onDone={() => setRetire(false)} />
      </Modal>
    </div>
  );
}

function undoText(m: ScorerMatch, live: LiveView): string {
  const b = live.lastBall;
  if (!b) return "";
  const label = ballLabel(b);
  return `Removed: ${label === "0" ? "dot ball" : label} to ${nameOf(m, b.strikerId)}`;
}

function UndoKey({ m, live, act, className }: { m: ScorerMatch; live: LiveView; act: Act; className?: string }) {
  const can = !!live.lastBall && m.status !== "abandoned" && m.result?.method !== "walkover";
  return (
    <PadKey tone="soft" className={className} disabled={!can} onClick={() => live.lastBall && act("undo", { ballId: live.lastBall.id }, undoText(m, live))}>
      <Undo2 /> Undo last ball
    </PadKey>
  );
}

/** Small footer on the picker screens: Undo + More stay reachable. */
function PadFooter({ m, live, act, onMore }: { m: ScorerMatch; live: LiveView; act: Act; onMore: () => void }) {
  return (
    <div className="mt-6 grid grid-cols-2 gap-2">
      <UndoKey m={m} live={live} act={act} />
      <PadKey tone="soft" onClick={onMore}>
        <Ellipsis /> More
      </PadKey>
    </div>
  );
}

function RetireForm({ m, live, act, onDone }: { m: ScorerMatch; live: LiveView; act: Act; onDone: () => void }) {
  const [who, setWho] = useState<string | null>(live.crease.strikerId);
  const kinds: { kind: RetirementKind; label: string; hint: string }[] = [
    { kind: "retired-hurt", label: "Retired hurt", hint: "Can come back later" },
    { kind: "retired", label: "Retired (not out)", hint: "e.g. reached the run limit" },
    { kind: "retired-out", label: "Retired out", hint: "Counts as a wicket" },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {[live.crease.strikerId, live.crease.nonStrikerId].filter((x): x is string => !!x).map((id) => (
          <Tile key={id} selected={who === id} onClick={() => setWho(id)}>
            {nameOf(m, id)}
          </Tile>
        ))}
      </div>
      <div className="grid gap-2">
        {kinds.map((k) => (
          <Tile key={k.kind} hint={k.hint} disabled={!who} onClick={() => who && act("retire", { playerId: who, kind: k.kind }, `${nameOf(m, who)}: ${k.label.toLowerCase()}`) && onDone()}>
            {k.label}
          </Tile>
        ))}
      </div>
    </div>
  );
}

function MoreSheets({
  view,
  setView,
  m,
  live,
  act,
  onConfirm,
}: {
  view: MoreView;
  setView: (v: MoreView) => void;
  m: ScorerMatch;
  live: LiveView;
  act: Act;
  onConfirm: (c: ConfirmKind) => void;
}) {
  const close = () => setView(null);
  const isLive = m.status === "live";
  const inn = m.innings[m.innings.length - 1];
  const titles: Record<Exclude<MoreView, null>, string> = {
    menu: "More",
    bowler: "Change bowler",
    batter: "Change batter",
    retire: "Retire batter",
    add: "Add a player",
    adjust: "Overs and target",
    walkover: m.status === "scheduled" ? "Walkover" : "Award the match",
  };
  return (
    <Modal open={!!view} onOpenChange={(o) => !o && close()} title={view ? titles[view] : ""}>
      {view === "menu" && (
        <div className="grid gap-2">
          {isLive && (
            <>
              <Tile onClick={() => setView("bowler")} hint="Injury or a wrong bowler, even mid-over">Change bowler</Tile>
              <Tile onClick={() => setView("batter")} hint="Wrong batter at the crease">Change batter</Tile>
              <Tile onClick={() => setView("retire")} hint="Retired hurt, retired not out">Retire batter</Tile>
            </>
          )}
          {m.status !== "completed" && m.status !== "abandoned" && <Tile onClick={() => setView("add")} hint="Late arrival or substitute fielder">Add a player</Tile>}
          {isLive && <Tile onClick={() => setView("adjust")} hint="Rain or short of time">Change overs or target</Tile>}
          {isLive && (
            <Tile onClick={() => { close(); onConfirm("endInnings"); }} hint="Stop this innings now">
              End innings
            </Tile>
          )}
          {m.status !== "completed" && m.status !== "abandoned" && (
            <>
              <Tile onClick={() => setView("walkover")} hint="A team didn't play or the organiser decides">Walkover / award match</Tile>
              <Tile onClick={() => { close(); onConfirm("abandon"); }} hint="No result (rain…)" className="border-accent/40">
                Abandon match
              </Tile>
            </>
          )}
        </div>
      )}
      {view === "bowler" && <BowlerPicker m={m} live={live} act={act} onDone={close} current={live.crease.bowlerId} />}
      {view === "batter" && <ChangeBatter m={m} live={live} act={act} onDone={close} />}
      {view === "retire" && <RetireForm m={m} live={live} act={act} onDone={close} />}
      {view === "add" && <AddPlayerForm m={m} act={act} onDone={close} />}
      {view === "adjust" && inn && <AdjustForm m={m} live={live} act={act} onDone={close} />}
      {view === "walkover" && <WalkoverForm m={m} act={act} onDone={close} />}
    </Modal>
  );
}

function ChangeBatter({ m, live, act, onDone }: { m: ScorerMatch; live: LiveView; act: Act; onDone: () => void }) {
  const [end, setEnd] = useState<"strikerId" | "nonStrikerId">("strikerId");
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Which batter is wrong?</p>
      <div className="grid grid-cols-2 gap-2">
        <Tile selected={end === "strikerId"} onClick={() => setEnd("strikerId")} hint="On strike">
          {nameOf(m, live.crease.strikerId)}
        </Tile>
        <Tile selected={end === "nonStrikerId"} onClick={() => setEnd("nonStrikerId")} hint="Other end">
          {nameOf(m, live.crease.nonStrikerId)}
        </Tile>
      </div>
      <p className="text-sm text-muted-foreground">Who should be there?</p>
      <BatterPicker m={m} live={live} act={act} onDone={onDone} end={end} />
    </div>
  );
}

function AdjustForm({ m, live, act, onDone }: { m: ScorerMatch; live: LiveView; act: Act; onDone: () => void }) {
  const inn = m.innings[m.innings.length - 1];
  const [overs, setOvers] = useState(inn.oversLimit ?? m.rules.oversPerInnings);
  const first = live.innings[0]?.summary;
  const suggested = inn.number === 2 && first ? suggestRevisedTarget(first.runs, m.innings[0].oversLimit ?? m.rules.oversPerInnings, overs) : null;
  const [target, setTarget] = useState(inn.target ?? suggested ?? 1);
  const save = () => {
    const payload: { inningsNumber: number; oversLimit?: number | null; target?: number | null } = { inningsNumber: inn.number };
    if (overs !== (inn.oversLimit ?? m.rules.oversPerInnings)) payload.oversLimit = overs;
    if (inn.number === 2 && target !== inn.target) payload.target = target;
    if (act("adjust", payload, "Updated")) onDone();
  };
  return (
    <div className="space-y-5">
      <Stepper label={`Overs for ${teamNameOf(m, inn.battingTeamId)}`} value={overs} onChange={setOvers} min={1} max={50} />
      {inn.number === 2 && (
        <div>
          <Stepper label="Target (runs to win)" value={target} onChange={setTarget} min={1} max={999} />
          {suggested !== null && (
            <button type="button" className="mt-2 min-h-12 text-sm font-medium text-primary underline underline-offset-4" onClick={() => setTarget(suggested)}>
              Use the fair target for {overs} overs: {suggested}
            </button>
          )}
        </div>
      )}
      <Button size="lg" className="w-full" onClick={save}>
        Save
      </Button>
    </div>
  );
}

function WalkoverForm({ m, act, onDone }: { m: ScorerMatch; act: Act; onDone: () => void }) {
  const teams = [m.sideA.teamId, m.sideB.teamId].filter((t): t is string => !!t);
  const [winner, setWinner] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const started = m.status !== "scheduled";
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Who wins?</p>
      <div className="grid grid-cols-2 gap-2">
        {teams.map((t) => (
          <Tile key={t} selected={winner === t} onClick={() => setWinner(t)}>
            {teamNameOf(m, t)}
          </Tile>
        ))}
      </div>
      <div>
        <p className="mb-2 text-sm text-muted-foreground">{started ? "Reason (needed)" : "Note (optional)"}</p>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={started ? "e.g. Organiser's decision" : "e.g. Legends didn't turn up"} maxLength={80} />
      </div>
      {!sure ? (
        <Button size="lg" variant="danger" className="w-full" disabled={!winner || (started && !reason.trim())} onClick={() => setSure(true)}>
          {started ? "Award match" : "Give walkover"}
        </Button>
      ) : (
        <div className="space-y-2">
          <p className="font-semibold">{teamNameOf(m, winner)} win{started ? "s" : ""} this match. Sure?</p>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" variant="outline" onClick={() => setSure(false)}>
              Cancel
            </Button>
            <Button
              size="lg"
              variant="danger"
              onClick={() => winner && act("walkover", { winnerTeamId: winner, reason: reason.trim() || null }, "Result saved") && onDone()}
            >
              {started ? "Award match" : "Give walkover"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function InningsBreak({ m, live, act, onMore }: { m: ScorerMatch; live: LiveView; act: Act; onMore: () => void }) {
  const first = live.innings[live.innings.length - 1];
  if (!first) return null;
  const s = first.summary;
  return (
    <div className="flex flex-1 flex-col">
      <ScreenTitle>Innings break</ScreenTitle>
      <div className="rounded-3xl border border-border bg-surface p-4">
        <p className="text-sm text-muted-foreground">{teamNameOf(m, first.battingTeamId)}</p>
        <p className="text-4xl font-extrabold tabular-nums">
          {s.runs}/{s.wickets} <span className="text-lg font-medium text-muted-foreground">({s.overs} ov)</span>
        </p>
        <p className="mt-2 text-lg font-bold">
          {teamNameOf(m, first.bowlingTeamId)} need {s.runs + 1} to win
        </p>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">Rain or short of time? Start the 2nd innings, then use More → Change overs or target.</p>
      <PadFooter m={m} live={live} act={act} onMore={onMore} />
      <BottomBar>
        <Button size="lg" className="w-full" onClick={() => act("startInnings", {}, "2nd innings started")}>
          Start 2nd innings
        </Button>
      </BottomBar>
    </div>
  );
}

function Finish({ m, live, act }: { m: ScorerMatch; live: LiveView; act: Act }) {
  const [tieWinner, setTieWinner] = useState<string | null>(null);
  const [method, setMethod] = useState<"super-over" | "decision">("super-over");
  const [reopening, setReopening] = useState(false);
  const teams = [m.sideA.teamId, m.sideB.teamId].filter((t): t is string => !!t);
  const tied = live.prompts.includes("decide-tie");
  // League / group ties stay ties (R-RES-03): only knockouts and friendlies pick a winner.
  const needsTie = tied && m.canDecideTie !== false;
  const reopenHint = {
    abandon: "Abandoned by mistake? Reopen puts the match back exactly as it was.",
    walkover: "Walkover or award by mistake? Reopen puts the match back exactly as it was.",
    decideTie: "Wrong tie winner? Reopen goes back to the tie.",
  }[m.previous?.cause ?? "abandon"];
  const players = teams.flatMap((t) => (m.playingXi[t] ?? []).map((id) => ({ id, team: t })));
  return (
    <div className="space-y-5 pb-6">
      <div className="rounded-3xl bg-primary-soft p-5 text-primary-soft-foreground">
        <p className="flex items-center gap-2 text-xl font-extrabold">
          <Trophy className="size-6 shrink-0" aria-hidden /> {m.result?.summary ?? (m.status === "abandoned" ? "No result" : "Match over")}
        </p>
        <ul className="mt-2 space-y-0.5 text-sm">
          {live.innings.map((i) => (
            <li key={i.number}>
              {teamNameOf(m, i.battingTeamId)} {i.summary.runs}/{i.summary.wickets} ({i.summary.overs} ov)
            </li>
          ))}
        </ul>
      </div>

      {needsTie && (
        <section className="rounded-3xl border-2 border-warning bg-surface p-4">
          <h3 className="mb-1 font-bold">It&apos;s a tie. Who won?</h3>
          <p className="mb-3 text-sm text-muted-foreground">Play a super over at the ground, then pick the winner. Or leave it as a tie.</p>
          <div className="grid grid-cols-2 gap-2">
            {teams.map((t) => (
              <Tile key={t} selected={tieWinner === t} onClick={() => setTieWinner(t)}>
                {teamNameOf(m, t)}
              </Tile>
            ))}
            <Tile selected={method === "super-over"} onClick={() => setMethod("super-over")}>
              Super over
            </Tile>
            <Tile selected={method === "decision"} onClick={() => setMethod("decision")}>
              Decided by organiser
            </Tile>
          </div>
          <Button size="lg" className="mt-3 w-full" disabled={!tieWinner} onClick={() => tieWinner && act("decideTie", { winnerTeamId: tieWinner, method }, "Winner saved")}>
            Save winner
          </Button>
        </section>
      )}

      {tied && !needsTie && (
        <p className="rounded-2xl bg-surface-muted p-3 text-sm text-muted-foreground">
          League or group match: the tie stands and both teams get the tie points.
        </p>
      )}

      {m.status === "completed" && players.length > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-2 font-bold">
            <Medal className="size-5 text-primary" aria-hidden /> Player of the match
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {players.map((p) => (
              <Tile
                key={p.id}
                selected={m.playerOfMatchId === p.id}
                hint={teamNameOf(m, p.team)}
                onClick={() => act("playerOfMatch", { playerId: m.playerOfMatchId === p.id ? null : p.id }, "Player of the match saved")}
              >
                {nameOf(m, p.id)}
              </Tile>
            ))}
          </div>
        </section>
      )}

      {live.lastBall && m.status !== "abandoned" && m.result?.method !== "walkover" && (
        <div>
          <UndoKey m={m} live={live} act={act} className="w-full" />
          <p className="mt-1 text-center text-xs text-muted-foreground">Wrong last ball? Undo reopens the match.</p>
        </div>
      )}

      {live.canReopen && (
        <div>
          <Button size="lg" variant="outline" className="w-full" onClick={() => setReopening(true)}>
            <RotateCcw /> Reopen match
          </Button>
          <p className="mt-1 text-center text-xs text-muted-foreground">{reopenHint}</p>
        </div>
      )}
      <Confirm
        open={reopening}
        onOpenChange={setReopening}
        title="Reopen this match?"
        description="The result is removed and the match goes back to how it was before. Bracket places that depend on it are cleared."
        confirmLabel="Reopen match"
        onConfirm={() => act("reopen", {}, "Match reopened")}
      />

      <div className="grid gap-2">
        <Button asChild size="lg">
          <Link href="/admin">Back to matches</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href={`/matches/${m.id}`}>Open the match page</Link>
        </Button>
      </div>
    </div>
  );
}
