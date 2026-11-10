"use client";

import {
  Ban,
  ChevronDown,
  CircleAlert,
  Flag,
  Flame,
  Repeat,
  Target,
  Undo2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BallIcon, ROLE_META } from "@/components/cricket-icons";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import {
  blockedBowlers,
  DISMISSAL_LABELS,
  FREE_HIT_DISMISSALS,
  NEEDS_FIELDER,
  NO_BALL_DISMISSALS,
  WIDE_DISMISSALS,
  type BallInput,
} from "@/domain/scoring";
import { fmt } from "@/domain/stats";
import { DISMISSAL_KINDS, NO_EXTRAS, type DismissalKind } from "@/domain/types";
import { settle } from "@/lib/act";
import { cn } from "@/lib/utils";
import {
  abandonMatchAction,
  endInningsAction,
  recordBallAction,
  setCreaseAction,
  startSecondInningsAction,
  swapStrikeAction,
  undoLastBallAction,
} from "@/server/actions";
import type { MatchView } from "@/server/services/matches";
import { BallChip, playerName, summarizeView, teamOf } from "./scorecard";

type Sheet = null | "wide" | "noball" | "bye" | "legbye" | "wicket" | "batter" | "bowler" | "menu";

/** The scoring pad. Big targets, one tap per ball, undo always one tap away. */
export function LiveScoring({ view }: { view: MatchView }) {
  const router = useRouter();
  const { match } = view;
  const inn = [...view.innings].reverse().find((i) => i.status === "live") ?? view.innings[view.innings.length - 1];
  const summary = summarizeView(view, inn.number)!;
  const batTeam = teamOf(view, inn.battingTeamId)!;
  const bowlTeam = teamOf(view, inn.bowlingTeamId)!;
  const name = (id: string | null | undefined) => playerName(view, id);

  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "end" | "abandon">(null);

  const live = match.status === "live" && inn.status === "live";
  const needsBatters = live && (!inn.strikerId || !inn.nonStrikerId);
  const needsBowler = live && !!inn.strikerId && !!inn.nonStrikerId && !inn.bowlerId;
  const lastBall = inn.balls[inn.balls.length - 1];

  // The picker opens by itself whenever the scorer must choose someone.
  const openSheet: Sheet = needsBatters ? "batter" : needsBowler ? "bowler" : sheet;
  const lastKey = lastBall?.seq ?? 0;

  async function send<T>(p: Promise<{ ok: true; data: T } | { ok: false; error: string }>) {
    setBusy(true);
    const r = await settle(p);
    setBusy(false);
    if (r.ok) router.refresh();
    return r;
  }

  async function record(input: BallInput) {
    const r = await send(recordBallAction(match.id, input));
    if (!r.ok) return false;
    if (r.data.matchComplete) toast.success("Match complete");
    else if (r.data.inningsComplete) toast.success("Innings complete");
    setSheet(null);
    return true;
  }

  const runs = (n: number) => record({ batRuns: n, extras: NO_EXTRAS });

  // Players
  const batXi = match.playingXi?.[inn.battingTeamId] ?? [];
  const bowlXi = match.playingXi?.[inn.bowlingTeamId] ?? [];
  const batCards = new Map(summary.batting.map((b) => [b.playerId, b]));
  const bowlCards = new Map(summary.bowling.map((b) => [b.playerId, b]));
  const striker = inn.strikerId ? batCards.get(inn.strikerId) : undefined;
  const nonStriker = inn.nonStrikerId ? batCards.get(inn.nonStrikerId) : undefined;
  const bowler = inn.bowlerId ? bowlCards.get(inn.bowlerId) : undefined;
  const blocked = useMemo(() => blockedBowlers(summary, match.rules), [summary, match.rules]);

  const chase = inn.target !== null && inn.target !== undefined;
  const freeHit = summary.nextBallIsFreeHit;

  return (
    <div className="space-y-4">
      {/* Scoreboard */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-green-700 via-green-800 to-emerald-950 p-5 text-white shadow-card sm:p-6" aria-label="Scoreboard">
        <div className="flex items-center gap-3">
          <TeamBadge colour={batTeam.colour} icon={batTeam.icon} size="md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-white/80">
              {batTeam.name} batting · {inn.number === 1 ? "1st" : "2nd"} innings
            </p>
            <p className="flex items-baseline gap-2">
              <span className="text-5xl leading-none font-extrabold tabular-nums sm:text-6xl">
                {summary.runs}/{summary.wickets}
              </span>
              <span className="text-lg text-white/85 tabular-nums">
                ({summary.overs}/{match.rules.oversPerInnings})
              </span>
            </p>
          </div>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/15" aria-label="More actions" onClick={() => setSheet("menu")}>
            <ChevronDown className="size-6" />
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-white/90">
          <span>CRR {fmt(summary.runRate, 2)}</span>
          {chase && summary.runsNeeded !== null && (
            <>
              <span className="inline-flex items-center gap-1 font-semibold">
                <Target className="size-4" /> Need {summary.runsNeeded} off {summary.ballsRemaining} {summary.ballsRemaining === 1 ? "ball" : "balls"}
              </span>
              <span>RRR {fmt(summary.requiredRate, 2)}</span>
            </>
          )}
          {!chase && <span>Partnership {summary.partnership.runs} ({summary.partnership.balls})</span>}
          {freeHit && (
            <span key={`fh-${lastKey}`} className="inline-flex animate-flash items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-bold text-amber-950">
              <Flame className="size-3.5" /> FREE HIT
            </span>
          )}
        </div>
      </section>

      {/* This over */}
      <Card className="flex items-center gap-3 px-4 py-3">
        <span className="shrink-0 text-xs font-semibold text-muted-foreground uppercase">This over</span>
        <div className="flex min-h-9 flex-1 flex-wrap items-center gap-1.5" aria-label="Balls this over">
          {summary.thisOver.length === 0 ? (
            <span className="text-sm text-muted-foreground">{summary.legalBalls > 0 ? "New over" : "Waiting for the first ball"}</span>
          ) : (
            summary.thisOver.map((b) => <BallChip key={b.seq} ball={b} className={b.seq === lastBall?.seq ? "animate-flash" : undefined} />)
          )}
        </div>
        {lastBall && !live ? null : (
          <Button variant="outline" size="sm" onClick={() => void send(undoLastBallAction(match.id))} disabled={busy || !lastBall}>
            <Undo2 className="size-4" /> Undo
          </Button>
        )}
      </Card>

      {/* At the crease */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="divide-y divide-border">
          <CreaseRow
            label="Striker"
            id={inn.strikerId}
            name={name(inn.strikerId)}
            line={striker ? `${striker.runs} (${striker.balls})` : "–"}
            sub={striker ? `${striker.fours}×4 · ${striker.sixes}×6` : undefined}
            strike
            onPick={() => setSheet("batter")}
          />
          <CreaseRow
            label="Non-striker"
            id={inn.nonStrikerId}
            name={name(inn.nonStrikerId)}
            line={nonStriker ? `${nonStriker.runs} (${nonStriker.balls})` : "–"}
            onPick={() => setSheet("batter")}
          />
        </Card>
        <Card>
          <CreaseRow
            label="Bowler"
            id={inn.bowlerId}
            name={name(inn.bowlerId)}
            line={bowler ? `${Math.floor(bowler.legalBalls / 6)}.${bowler.legalBalls % 6}-${bowler.maidens}-${bowler.runs}-${bowler.wickets}` : "0.0-0-0-0"}
            sub={`${bowlTeam.name}`}
            onPick={() => setSheet("bowler")}
          />
          <div className="border-t border-border px-4 py-2">
            <Button variant="ghost" size="sm" onClick={() => void send(swapStrikeAction(match.id))} disabled={busy || !inn.strikerId || !inn.nonStrikerId}>
              <Repeat className="size-4" /> Swap strike
            </Button>
          </div>
        </Card>
      </div>

      {/* Innings finished / waiting for a pick */}
      {!live ? (
        <InningsBreak view={view} inningsNo={inn.number} onNext={() => void send(startSecondInningsAction(match.id))} busy={busy} />
      ) : needsBatters || needsBowler ? (
        <Card className="p-6 text-center">
          <p className="mb-3 font-semibold">{needsBatters ? "Choose the batters at the crease" : "Choose the next bowler"}</p>
          <Button size="lg" onClick={() => setSheet(needsBatters ? "batter" : "bowler")}>
            {needsBatters ? "Pick batter" : "Pick bowler"}
          </Button>
        </Card>
      ) : (
        <Pad
          disabled={busy}
          onRuns={runs}
          onWide={() => setSheet("wide")}
          onNoBall={() => setSheet("noball")}
          onBye={() => setSheet("bye")}
          onLegBye={() => setSheet("legbye")}
          onWicket={() => setSheet("wicket")}
        />
      )}

      {/* Sheets */}
      <ExtraRunsSheet
        kind={openSheet === "wide" || openSheet === "noball" || openSheet === "bye" || openSheet === "legbye" ? openSheet : null}
        wideRuns={match.rules.wideRuns}
        noBallRuns={match.rules.noBallRuns}
        busy={busy}
        onClose={() => setSheet(null)}
        onSubmit={record}
      />
      <WicketSheet
        open={openSheet === "wicket"}
        view={view}
        strikerId={inn.strikerId}
        nonStrikerId={inn.nonStrikerId}
        bowlerId={inn.bowlerId}
        bowlXi={bowlXi}
        freeHit={freeHit}
        busy={busy}
        onClose={() => setSheet(null)}
        onSubmit={record}
      />
      <BatterSheet
        open={openSheet === "batter"}
        view={view}
        batXi={batXi}
        batCards={batCards}
        strikerId={inn.strikerId}
        nonStrikerId={inn.nonStrikerId}
        required={needsBatters}
        onClose={() => setSheet(null)}
        onPick={async (patch) => {
          const r = await send(setCreaseAction(match.id, patch));
          if (r.ok) setSheet(null);
        }}
      />
      <BowlerSheet
        open={openSheet === "bowler"}
        view={view}
        bowlXi={bowlXi}
        bowlCards={bowlCards}
        blocked={blocked}
        current={inn.bowlerId}
        maxOvers={match.rules.maxOversPerBowler}
        required={needsBowler}
        onClose={() => setSheet(null)}
        onPick={async (id) => {
          const r = await send(setCreaseAction(match.id, { bowlerId: id }));
          if (r.ok) setSheet(null);
        }}
      />
      <Modal open={openSheet === "menu"} onOpenChange={(o) => !o && setSheet(null)} title="Match actions">
        <div className="grid gap-2 pt-2">
          <Button variant="outline" size="lg" className="justify-start" onClick={() => { setSheet("bowler"); }}>
            <BallIcon className="size-5" /> Change bowler (injury)
          </Button>
          <Button variant="outline" size="lg" className="justify-start" onClick={() => { setSheet(null); setConfirm("end"); }}>
            <Flag className="size-5" /> End innings now
          </Button>
          <Button variant="danger-soft" size="lg" className="justify-start" onClick={() => { setSheet(null); setConfirm("abandon"); }}>
            <Ban className="size-5" /> Abandon match
          </Button>
        </div>
      </Modal>
      <Confirm
        open={confirm === "end"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="End this innings now?"
        description="Use for a declaration or when play stops. The innings is closed at the current score."
        confirmLabel="End innings"
        tone="primary"
        icon={<Flag className="size-6" />}
        onConfirm={() => void send(endInningsAction(match.id))}
      />
      <Confirm
        open={confirm === "abandon"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Abandon the match?"
        description="The match is recorded as no result (each side gets the no-result points). Balls already scored are kept."
        confirmLabel="Abandon"
        icon={<Ban className="size-6" />}
        onConfirm={() => void send(abandonMatchAction(match.id))}
      />
    </div>
  );
}

function CreaseRow({
  label,
  id,
  name,
  line,
  sub,
  strike,
  onPick,
}: {
  label: string;
  id: string | null;
  name: string;
  line: string;
  sub?: string;
  strike?: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" onClick={onPick} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-surface-muted">
      {id ? (
        <PlayerAvatar id={id} name={name} size="md" />
      ) : (
        <span className="grid size-12 place-items-center rounded-full border-2 border-dashed border-border text-lg text-muted-foreground">+</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-muted-foreground uppercase">
          {label}
          {strike && <span className="ml-1 text-primary">●</span>}
        </span>
        <span className={cn("block truncate font-semibold", !id && "font-normal text-muted-foreground italic")}>{id ? name : "Tap to choose"}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      <span className="text-right text-lg font-bold tabular-nums">{line}</span>
    </button>
  );
}

// ─── Scoring pad ────────────────────────────────────────────────────────────

function Pad({
  disabled,
  onRuns,
  onWide,
  onNoBall,
  onBye,
  onLegBye,
  onWicket,
}: {
  disabled: boolean;
  onRuns: (n: number) => void;
  onWide: () => void;
  onNoBall: () => void;
  onBye: () => void;
  onLegBye: () => void;
  onWicket: () => void;
}) {
  const key = (label: string, cls: string, onClick: () => void, aria?: string) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={aria}
      className={cn(
        "grid h-16 place-items-center rounded-2xl text-2xl font-extrabold shadow-sm transition select-none active:scale-95 disabled:opacity-50 sm:h-20 sm:rounded-3xl sm:text-3xl md:h-24",
        cls,
      )}
    >
      {label}
    </button>
  );
  const run = "bg-surface text-foreground border-2 border-border hover:border-primary/50";
  const extra = "bg-warning-soft text-warning-soft-foreground text-xl sm:text-2xl";
  return (
    <section
      aria-label="Scoring pad"
      className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 -mx-4 grid grid-cols-4 gap-2 bg-background/95 px-4 pt-2 pb-2 backdrop-blur sm:-mx-6 sm:px-6 md:static md:mx-0 md:gap-2.5 md:bg-transparent md:p-0 md:backdrop-blur-none"
    >
      {key("0", run, () => onRuns(0), "Dot ball")}
      {key("1", run, () => onRuns(1), "1 run")}
      {key("2", run, () => onRuns(2), "2 runs")}
      {key("3", run, () => onRuns(3), "3 runs")}
      {key("4", "bg-primary text-primary-foreground", () => onRuns(4), "Four")}
      {key("6", "bg-amber-400 text-amber-950", () => onRuns(6), "Six")}
      {key("5", run, () => onRuns(5), "5 runs")}
      {key("OUT", "bg-accent text-white text-xl sm:text-2xl dark:text-black", onWicket, "Wicket")}
      {key("Wd", extra, onWide, "Wide")}
      {key("Nb", extra, onNoBall, "No ball")}
      {key("Bye", extra, onBye, "Byes")}
      {key("LB", extra, onLegBye, "Leg byes")}
    </section>
  );
}

// ─── Sheets ─────────────────────────────────────────────────────────────────

function RunPicker({ values, value, onChange }: { values: number[]; value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Runs">
      {values.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          onClick={() => onChange(n)}
          className={cn(
            "size-14 rounded-2xl border-2 text-xl font-bold transition",
            value === n ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface",
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

interface ExtraProps {
  kind: "wide" | "noball" | "bye" | "legbye" | null;
  wideRuns: number;
  noBallRuns: number;
  busy: boolean;
  onClose: () => void;
  onSubmit: (b: BallInput) => Promise<boolean>;
}

function ExtraRunsSheet(props: ExtraProps) {
  // Remounted per kind so the run picker always starts fresh.
  return props.kind ? <ExtraRunsBody key={props.kind} {...props} kind={props.kind} /> : null;
}

function ExtraRunsBody({
  kind,
  wideRuns,
  noBallRuns,
  busy,
  onClose,
  onSubmit,
}: ExtraProps & { kind: NonNullable<ExtraProps["kind"]> }) {
  const [n, setN] = useState(kind === "bye" || kind === "legbye" ? 1 : 0);
  const [nbType, setNbType] = useState<"bat" | "bye" | "legbye">("bat");
  const titles = { wide: "Wide", noball: "No ball", bye: "Byes", legbye: "Leg byes" } as const;

  function submit() {
    if (kind === "wide") return onSubmit({ batRuns: 0, extras: { ...NO_EXTRAS, wides: wideRuns + n } });
    if (kind === "noball")
      return onSubmit({
        batRuns: nbType === "bat" ? n : 0,
        extras: { ...NO_EXTRAS, noBalls: noBallRuns, byes: nbType === "bye" ? n : 0, legByes: nbType === "legbye" ? n : 0 },
      });
    if (kind === "bye") return onSubmit({ batRuns: 0, extras: { ...NO_EXTRAS, byes: n } });
    return onSubmit({ batRuns: 0, extras: { ...NO_EXTRAS, legByes: n } });
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={titles[kind]}
      description={
        kind === "wide"
          ? `+${wideRuns} penalty. How many extra runs did they run?`
          : kind === "noball"
            ? `+${noBallRuns} penalty. Next ball is a free hit. Runs scored off this ball:`
            : "How many runs?"
      }
      footer={
        <Button size="lg" onClick={submit} disabled={busy}>
          {kind === "wide"
            ? `Wide${n ? ` + ${n}` : ""}`
            : kind === "noball"
              ? `No ball${n ? ` + ${n}` : ""}`
              : `${n} ${kind === "bye" ? (n === 1 ? "bye" : "byes") : n === 1 ? "leg bye" : "leg byes"}`}
        </Button>
      }
    >
      <div className="space-y-5 pt-2">
        <RunPicker values={kind === "bye" || kind === "legbye" ? [1, 2, 3, 4, 5, 6] : kind === "noball" ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4]} value={n} onChange={setN} />
        {kind === "noball" && (
          <div role="radiogroup" aria-label="Runs came from" className="flex flex-wrap gap-2">
            {(
              [
                ["bat", "Off the bat"],
                ["bye", "Byes"],
                ["legbye", "Leg byes"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={nbType === k}
                onClick={() => setNbType(k)}
                className={cn(
                  "h-11 rounded-xl border-2 px-4 text-sm font-semibold",
                  nbType === k ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

interface WicketProps {
  open: boolean;
  view: MatchView;
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  bowlXi: string[];
  freeHit: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (b: BallInput) => Promise<boolean>;
}

function WicketSheet(props: WicketProps) {
  // Mounted only while open, so every wicket starts from a clean form.
  return props.open ? <WicketBody {...props} /> : null;
}

function WicketBody({
  open,
  view,
  strikerId,
  nonStrikerId,
  bowlerId,
  bowlXi,
  freeHit,
  busy,
  onClose,
  onSubmit,
}: WicketProps) {
  const [kind, setKind] = useState<DismissalKind | null>(null);
  const [outId, setOutId] = useState<string | null>(strikerId);
  const [fielder, setFielder] = useState<string | null>(null);
  const [runs, setRuns] = useState(0);
  const [type, setType] = useState<"none" | "wide" | "noball">("none");
  const name = (id: string | null) => playerName(view, id);

  const allowed = (k: DismissalKind) => {
    if (freeHit && !FREE_HIT_DISMISSALS.has(k)) return false;
    if (type === "wide" && !WIDE_DISMISSALS.has(k)) return false;
    if (type === "noball" && !NO_BALL_DISMISSALS.has(k)) return false;
    return true;
  };
  // Dismissals that can involve the non-striker.
  const nonStrikerOk = (k: DismissalKind) => ["run-out", "obstructing", "retired-hurt", "retired-out", "timed-out"].includes(k);
  const needsFielder = kind ? NEEDS_FIELDER.has(kind) : false;
  const fielderRequired = kind === "caught" || kind === "stumped";
  const showRuns = kind === "run-out";
  const keeperId = bowlXi.find((id) => view.players[id]?.role === "keeper");

  function pickKind(k: DismissalKind) {
    setKind(k);
    if (!nonStrikerOk(k) || (k !== "run-out" && k !== "obstructing")) setOutId(strikerId);
    setFielder(k === "stumped" ? (keeperId ?? null) : k === "caught" && fielder === bowlerId ? fielder : null);
  }

  const canSubmit = !!kind && !!outId && (!fielderRequired || !!fielder);

  function submit() {
    if (!kind || !outId) return;
    const extras = { ...NO_EXTRAS, wides: type === "wide" ? view.match.rules.wideRuns : 0, noBalls: type === "noball" ? view.match.rules.noBallRuns : 0 };
    void onSubmit({ batRuns: showRuns && type !== "wide" ? runs : 0, extras, wicket: { kind, playerOutId: outId, fielderId: fielder } });
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Wicket!"
      description={freeHit ? "Free hit: only a run out (or obstructing) can dismiss a batter." : "How was the batter out?"}
      className="sm:max-w-xl"
      footer={
        <Button variant="danger" size="lg" onClick={submit} disabled={!canSubmit || busy}>
          Confirm wicket
        </Button>
      }
    >
      <div className="space-y-5 pt-2">
        <div role="radiogroup" aria-label="Ball type" className="flex flex-wrap gap-2">
          {(
            [
              ["none", "Normal ball"],
              ["wide", "Off a wide"],
              ["noball", "Off a no-ball"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={type === k}
              onClick={() => {
                setType(k);
                if (kind && !(k === "none" ? true : k === "wide" ? WIDE_DISMISSALS.has(kind) : NO_BALL_DISMISSALS.has(kind))) setKind(null);
              }}
              className={cn("h-10 rounded-xl border-2 px-3 text-sm font-semibold", type === k ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border")}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Dismissal type">
          {DISMISSAL_KINDS.filter((k) => k !== "timed-out" || true).map((k) => {
            const ok = allowed(k);
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                disabled={!ok}
                onClick={() => pickKind(k)}
                className={cn(
                  "h-14 rounded-2xl border-2 px-2 text-sm font-semibold transition disabled:opacity-35",
                  kind === k ? "border-accent bg-accent-soft text-accent-soft-foreground" : "border-border bg-surface",
                )}
              >
                {DISMISSAL_LABELS[k]}
              </button>
            );
          })}
        </div>

        {kind && (kind === "run-out" || kind === "obstructing" || nonStrikerOk(kind)) && strikerId && nonStrikerId && (
          <div>
            <p className="mb-2 text-sm font-semibold">Who is out?</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Batter out">
              {[strikerId, nonStrikerId].map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={outId === id}
                  onClick={() => setOutId(id)}
                  className={cn(
                    "flex items-center gap-2 rounded-2xl border-2 p-2.5 text-left",
                    outId === id ? "border-accent bg-accent-soft" : "border-border",
                  )}
                >
                  <PlayerAvatar id={id} name={name(id)} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{name(id)}</span>
                    <span className="text-xs text-muted-foreground">{id === strikerId ? "Striker" : "Non-striker"}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showRuns && (
          <div>
            <p className="mb-2 text-sm font-semibold">Runs completed before the run out</p>
            <RunPicker values={[0, 1, 2, 3]} value={runs} onChange={setRuns} />
          </div>
        )}

        {needsFielder && (
          <div>
            <p className="mb-2 text-sm font-semibold">
              {kind === "caught" ? "Caught by" : kind === "stumped" ? "Wicket-keeper" : "Fielder (optional)"}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {bowlXi.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={fielder === id}
                  onClick={() => setFielder(fielder === id && !fielderRequired ? null : id)}
                  className={cn(
                    "flex items-center gap-2 rounded-2xl border-2 p-2 text-left",
                    fielder === id ? "border-primary bg-primary-soft" : "border-border",
                  )}
                >
                  <PlayerAvatar id={id} name={name(id)} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {name(id)}
                    {id === bowlerId && kind === "caught" && <span className="block text-xs font-normal text-muted-foreground">(c &amp; b)</span>}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function BatterSheet({
  open,
  view,
  batXi,
  batCards,
  strikerId,
  nonStrikerId,
  required,
  onClose,
  onPick,
}: {
  open: boolean;
  view: MatchView;
  batXi: string[];
  batCards: Map<string, { out: unknown; runs: number; balls: number; retiredHurt: boolean }>;
  strikerId: string | null;
  nonStrikerId: string | null;
  required: boolean;
  onClose: () => void;
  onPick: (patch: { strikerId?: string | null; nonStrikerId?: string | null }) => void;
}) {
  // Which end are we filling? Missing ones first; otherwise the scorer chooses.
  const missingStriker = !strikerId;
  const missingNon = !nonStrikerId;
  const [end, setEnd] = useState<"strikerId" | "nonStrikerId">("strikerId");
  const target: "strikerId" | "nonStrikerId" = missingStriker ? "strikerId" : missingNon ? "nonStrikerId" : end;
  const available = batXi.filter((id) => id !== strikerId && id !== nonStrikerId && !batCards.get(id)?.out);

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && !required && onClose()}
      title={required ? (missingStriker && missingNon ? "Opening batters" : "New batter in") : "Change a batter"}
      description={
        missingStriker && missingNon
          ? "Pick the striker first, then the non-striker."
          : required
            ? `${target === "strikerId" ? "Striker" : "Non-striker"} end`
            : "Replace the batter at the chosen end (for example a retirement)."
      }
    >
      <div className="space-y-4 pt-2">
        {!required && (
          <div className="grid grid-cols-2 gap-2">
            {(["strikerId", "nonStrikerId"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={end === k}
                onClick={() => setEnd(k)}
                className={cn("h-11 rounded-xl border-2 text-sm font-semibold", end === k ? "border-primary bg-primary-soft" : "border-border")}
              >
                {k === "strikerId" ? "Striker" : "Non-striker"}
              </button>
            ))}
          </div>
        )}
        {available.length === 0 ? (
          <p className="rounded-2xl bg-surface-muted p-4 text-center text-sm text-muted-foreground">No batters left.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {available.map((id, i) => {
              const p = view.players[id];
              const card = batCards.get(id);
              const { Icon } = ROLE_META[p?.role ?? "allrounder"];
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onPick({ [target]: id })}
                    className="flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 border-border bg-surface p-2.5 text-left transition hover:border-primary hover:bg-primary-soft/40"
                  >
                    <PlayerAvatar id={id} name={p?.name ?? "?"} size="md" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{p?.name}</span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Icon className="size-3.5" /> {card?.retiredHurt ? `Retired hurt · ${card.runs}` : `#${i + 1} available`}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function BowlerSheet({
  open,
  view,
  bowlXi,
  bowlCards,
  blocked,
  current,
  maxOvers,
  required,
  onClose,
  onPick,
}: {
  open: boolean;
  view: MatchView;
  bowlXi: string[];
  bowlCards: Map<string, { legalBalls: number; runs: number; wickets: number; maidens: number }>;
  blocked: Map<string, string>;
  current: string | null;
  maxOvers: number;
  required: boolean;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && !required && onClose()}
      title="Who bowls?"
      description={`Each bowler can bowl at most ${maxOvers} ${maxOvers === 1 ? "over" : "overs"}, and not two in a row.`}
    >
      <ul className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
        {bowlXi.map((id) => {
          const p = view.players[id];
          const c = bowlCards.get(id);
          const reason = id === current ? "Bowling now" : blocked.get(id);
          const disabled = !!reason && id !== current;
          return (
            <li key={id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => (id === current ? onClose() : onPick(id))}
                className={cn(
                  "flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 p-2.5 text-left transition",
                  id === current ? "border-primary bg-primary-soft" : "border-border bg-surface hover:border-primary hover:bg-primary-soft/40",
                  disabled && "opacity-45",
                )}
              >
                <PlayerAvatar id={id} name={p?.name ?? "?"} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p?.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {reason ?? (c ? `${Math.floor(c.legalBalls / 6)}.${c.legalBalls % 6} ov · ${c.runs} runs · ${c.wickets} wkts` : "Hasn't bowled")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

// ─── Innings break ──────────────────────────────────────────────────────────

function InningsBreak({ view, inningsNo, onNext, busy }: { view: MatchView; inningsNo: number; onNext: () => void; busy: boolean }) {
  const s = summarizeView(view, inningsNo)!;
  const inn = view.innings.find((i) => i.number === inningsNo)!;
  const bat = teamOf(view, inn.battingTeamId)!;
  const chaser = teamOf(view, inn.bowlingTeamId)!;
  const reason = { overs: "Overs completed", "all-out": "All out", target: "Target reached", manual: "Innings closed" }[inn.endReason ?? "overs"];
  return (
    <Card className="p-6 text-center">
      <CircleAlert className="mx-auto mb-2 size-8 text-primary" />
      <h2 className="text-xl font-bold">Innings break</h2>
      <p className="mt-1 text-muted-foreground">
        {reason}: {bat.name} {s.runs}/{s.wickets} ({s.overs} overs)
      </p>
      <p className="mt-3 text-lg font-semibold">
        {chaser.name} need <span className="text-primary">{s.runs + 1}</span> to win
      </p>
      <Button size="lg" className="mt-5" onClick={onNext} disabled={busy}>
        Start {chaser.name} innings
      </Button>
    </Card>
  );
}
