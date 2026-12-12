"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { Stepper } from "@/components/ui/stepper";
import type { ScorerMatch } from "@/contracts/scoring";
import type { LiveView } from "@/domain/match-engine";
import type { DismissalKind, Extras } from "@/domain/types";
import { NO_EXTRAS } from "@/domain/types";
import { newClientId } from "@/lib/ids";
import { cn } from "@/lib/utils";
import type { Act } from "./setup";
import { nameOf, teamNameOf, Tile } from "./ui";

export type ExtraKind = "wide" | "noBall" | "bye" | "legBye";

const EXTRA_TITLE: Record<ExtraKind, string> = { wide: "Wide", noBall: "No ball", bye: "Byes", legBye: "Leg byes" };

function NumberGrid({ values, onPick, render }: { values: number[]; onPick: (n: number) => void; render?: (n: number) => string }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {values.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onPick(n)}
          className="h-16 rounded-2xl border-2 border-border bg-surface text-2xl font-extrabold tabular-nums active:scale-95"
        >
          {render ? render(n) : n}
        </button>
      ))}
    </div>
  );
}

/** Wide / No ball / Bye / Leg bye: one tap on the number saves the ball. */
export function ExtrasSheet({ kind, m, act, onClose }: { kind: ExtraKind | null; m: ScorerMatch; act: Act; onClose: () => void }) {
  const r = m.rules;
  const save = (batRuns: number, extras: Partial<Extras>, label: string) => {
    if (act("ball", { batRuns, extras: { ...NO_EXTRAS, ...extras } }, label)) onClose();
  };
  return (
    <Modal open={!!kind} onOpenChange={(o) => !o && onClose()} title={kind ? EXTRA_TITLE[kind] : ""} description={kind ? describe(kind, r.wideRuns, r.noBallRuns) : undefined}>
      {kind === "wide" && <NumberGrid values={[0, 1, 2, 3, 4]} render={(n) => (n === 0 ? "Wd" : `+${n}`)} onPick={(n) => save(0, { wides: r.wideRuns + n }, n ? `Wide + ${n}` : "Wide")} />}
      {kind === "noBall" && (
        <NumberGrid values={[0, 1, 2, 3, 4, 6]} render={(n) => (n === 0 ? "Nb" : `+${n}`)} onPick={(n) => save(n, { noBalls: r.noBallRuns }, n ? `No ball + ${n}` : "No ball")} />
      )}
      {kind === "bye" && <NumberGrid values={[1, 2, 3, 4]} onPick={(n) => save(0, { byes: n }, `${n} bye${n === 1 ? "" : "s"}`)} />}
      {kind === "legBye" && <NumberGrid values={[1, 2, 3, 4]} onPick={(n) => save(0, { legByes: n }, `${n} leg bye${n === 1 ? "" : "s"}`)} />}
    </Modal>
  );
}

function describe(kind: ExtraKind, wideRuns: number, noBallRuns: number): string {
  switch (kind) {
    case "wide":
      return `${wideRuns} run for the wide. Tap extra runs they ran, or Wd for none.`;
    case "noBall":
      return `${noBallRuns} run for the no ball. Tap runs off the bat, or Nb for none.`;
    default:
      return "How many runs did they run?";
  }
}

const HOW_OUT: { kind: DismissalKind; label: string }[] = [
  { kind: "bowled", label: "Bowled" },
  { kind: "caught", label: "Caught" },
  { kind: "lbw", label: "LBW" },
  { kind: "run-out", label: "Run out" },
  { kind: "stumped", label: "Stumped" },
  { kind: "hit-wicket", label: "Hit wicket" },
];

/** OUT: how out → who (run out) → fielder → runs completed (run out). */
export function OutSheet({ open, m, live, act, onClose, onRetire }: { open: boolean; m: ScorerMatch; live: LiveView; act: Act; onClose: () => void; onRetire: () => void }) {
  const [kind, setKind] = useState<DismissalKind | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [fielder, setFielder] = useState<string | null>(null);
  const [ballType, setBallType] = useState<"legal" | "wide" | "noBall">("legal");
  const [runs, setRuns] = useState(0);
  const inn = m.innings[m.innings.length - 1];
  const close = () => {
    setKind(null);
    setWho(null);
    setFielder(null);
    setBallType("legal");
    setRuns(0);
    onClose();
  };
  if (!inn) return null;
  const striker = live.crease.strikerId;
  const nonStriker = live.crease.nonStrikerId;
  const fielders = [...(m.playingXi[inn.bowlingTeamId] ?? []), ...(m.substitutes[inn.bowlingTeamId] ?? [])];

  const save = (k: DismissalKind, out: string | null, f: string | null, r = 0, bt: typeof ballType = "legal") => {
    if (!out) return;
    const extras: Extras = { ...NO_EXTRAS };
    let batRuns = 0;
    if (bt === "wide") extras.wides = m.rules.wideRuns + r;
    else if (bt === "noBall") {
      extras.noBalls = m.rules.noBallRuns;
      batRuns = r;
    } else batRuns = r;
    const label = `OUT – ${nameOf(m, out)}`;
    if (act("ball", { batRuns, extras, wicket: { kind: k, playerOutId: out, fielderId: f } }, label)) close();
  };

  const pickKind = (k: DismissalKind) => {
    setKind(k);
    if (k === "bowled" || k === "lbw" || k === "hit-wicket") save(k, striker, null);
    else if (k !== "run-out") setWho(striker);
  };

  const needsFielder = kind === "caught" || kind === "stumped" || kind === "run-out";
  const canSave = kind && who && (kind !== "caught" && kind !== "stumped" ? true : !!fielder);

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && close()}
      title={kind ? HOW_OUT.find((h) => h.kind === kind)?.label ?? "Out" : "How out?"}
      footer={
        kind && kind !== "bowled" && kind !== "lbw" && kind !== "hit-wicket" ? (
          <Button size="lg" variant="danger" className="w-full" disabled={!canSave} onClick={() => save(kind, who, fielder, runs, ballType)}>
            Save wicket
          </Button>
        ) : undefined
      }
    >
      {!kind && (
        <>
          {live.freeHitNext && <p className="mb-3 rounded-xl bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950">Free hit: only a run out counts.</p>}
          <div className="grid grid-cols-2 gap-2">
            {HOW_OUT.map((h) => (
              <Tile key={h.kind} onClick={() => pickKind(h.kind)} className="min-h-16">
                {h.label}
              </Tile>
            ))}
          </div>
          <button type="button" onClick={() => { close(); onRetire(); }} className="mt-4 min-h-11 w-full text-center text-sm font-medium text-muted-foreground underline underline-offset-4">
            Retired (hurt or out)? Use Retire batter
          </button>
        </>
      )}

      {kind === "run-out" && (
        <section className="mb-4">
          <h3 className="mb-2 font-semibold">Who is out?</h3>
          <div className="grid grid-cols-2 gap-2">
            {[striker, nonStriker].filter((x): x is string => !!x).map((id) => (
              <Tile key={id} selected={who === id} onClick={() => setWho(id)} hint={id === striker ? "On strike" : "Other end"}>
                {nameOf(m, id)}
              </Tile>
            ))}
          </div>
        </section>
      )}

      {(kind === "run-out" || kind === "stumped") && (
        <section className="mb-4">
          <h3 className="mb-2 font-semibold">Was the ball a…</h3>
          <div className="grid grid-cols-3 gap-2">
            {(kind === "run-out" ? (["legal", "wide", "noBall"] as const) : (["legal", "wide"] as const)).map((t) => (
              <Tile key={t} selected={ballType === t} onClick={() => setBallType(t)}>
                {t === "legal" ? "Normal" : t === "wide" ? "Wide" : "No ball"}
              </Tile>
            ))}
          </div>
        </section>
      )}

      {kind === "run-out" && (
        <section className="mb-4">
          <Stepper label="Runs completed before the run out" value={runs} onChange={setRuns} min={0} max={6} />
        </section>
      )}

      {needsFielder && (
        <section>
          <h3 className="mb-2 font-semibold">
            {kind === "caught" ? "Who took the catch?" : kind === "stumped" ? "Keeper" : "Fielder (optional)"}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {fielders.map((id) => (
              <Tile key={id} selected={fielder === id} onClick={() => setFielder(fielder === id ? null : id)}>
                {nameOf(m, id)}
              </Tile>
            ))}
          </div>
        </section>
      )}
    </Modal>
  );
}

/** Choose a bowler (over break or mid-over change). Blocked bowlers are greyed with the reason. */
export function BowlerPicker({ m, live, act, onDone, current }: { m: ScorerMatch; live: LiveView; act: Act; onDone?: () => void; current?: string | null }) {
  const [extra, setExtra] = useState(false);
  const inn = m.innings[m.innings.length - 1];
  if (!inn) return null;
  const ids = m.playingXi[inn.bowlingTeamId] ?? [];
  const lastOver = live.current?.summary.lastOverBowlerId ?? null;
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {ids.map((id) => {
          const reason = live.blockedBowlers[id];
          const blocked = !!reason && !(extra && id !== lastOver);
          const card = live.current?.summary.bowling.find((b) => b.playerId === id);
          return (
            <Tile
              key={id}
              disabled={blocked || id === current}
              selected={id === current}
              hint={blocked ? reason : card ? `${Math.floor(card.legalBalls / 6)}.${card.legalBalls % 6} ov · ${card.wickets}-${card.runs}` : "Not bowled yet"}
              onClick={() => {
                if (act("crease", { bowlerId: id, ...(extra ? { allowExtraOver: true } : {}) }, `${nameOf(m, id)} to bowl`)) onDone?.();
              }}
            >
              {nameOf(m, id)}
            </Tile>
          );
        })}
      </div>
      {(live.extraOverNeeded || extra) && (
        <button
          type="button"
          onClick={() => setExtra((x) => !x)}
          className={cn("mt-4 min-h-12 w-full rounded-2xl border-2 px-4 text-sm font-semibold", extra ? "border-primary bg-primary-soft" : "border-dashed border-border")}
        >
          {extra ? "Extra over allowed – pick a bowler" : "Everyone has bowled their overs. Allow an extra over?"}
        </button>
      )}
    </div>
  );
}

/** Next batter in: fresh players first; retired ones only when nobody else is left. */
export function BatterPicker({ m, live, act, onDone, end }: { m: ScorerMatch; live: LiveView; act: Act; onDone?: () => void; end?: "strikerId" | "nonStrikerId" }) {
  const target = end ?? (!live.crease.strikerId ? "strikerId" : "nonStrikerId");
  if (live.availableBatters.length === 0) return <p className="text-muted-foreground">No batter is left.</p>;
  return (
    <div className="grid grid-cols-2 gap-2">
      {live.availableBatters.map((id) => (
        <Tile
          key={id}
          hint={live.retiredBatters.includes(id) ? "Returns (was retired)" : undefined}
          onClick={() => {
            if (act("crease", { [target]: id }, `${nameOf(m, id)} in`)) onDone?.();
          }}
        >
          {nameOf(m, id)}
        </Tile>
      ))}
    </div>
  );
}

/** Add a player on the day (late arrival / substitute fielder). */
export function AddPlayerForm({ m, act, onDone }: { m: ScorerMatch; act: Act; onDone: () => void }) {
  const teams = [m.sideA.teamId, m.sideB.teamId].filter((t): t is string => !!t);
  const [team, setTeam] = useState(teams[0]);
  const [as, setAs] = useState<"playing" | "substitute">("playing");
  const [existing, setExisting] = useState<string | null>(null);
  const [name, setName] = useState("");
  const inMatch = new Set([...Object.values(m.playingXi).flat(), ...Object.values(m.substitutes).flat()]);
  const squad = (m.squads[team] ?? []).filter((p) => !inMatch.has(p.id));
  const save = () => {
    const pick = existing ? squad.find((p) => p.id === existing) : null;
    const playerName = pick?.name ?? name.trim();
    if (!playerName) return;
    if (act("addPlayer", { teamId: team, playerId: pick?.id ?? newClientId(), name: playerName, as }, `${playerName} added`)) onDone();
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {teams.map((t) => (
          <Tile key={t} selected={team === t} onClick={() => { setTeam(t); setExisting(null); }}>
            {teamNameOf(m, t)}
          </Tile>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Tile selected={as === "playing"} onClick={() => setAs("playing")} hint="Can bat and bowl">
          Playing
        </Tile>
        <Tile selected={as === "substitute"} onClick={() => setAs("substitute")} hint="Fields only">
          Substitute
        </Tile>
      </div>
      {squad.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold">From the squad</p>
          <div className="grid grid-cols-2 gap-2">
            {squad.map((p) => (
              <Tile key={p.id} selected={existing === p.id} onClick={() => setExisting(existing === p.id ? null : p.id)}>
                {p.name}
              </Tile>
            ))}
          </div>
        </div>
      )}
      {!existing && (
        <div>
          <p className="mb-2 text-sm font-semibold">Or a new guest player</p>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" maxLength={40} />
        </div>
      )}
      <Button size="lg" className="w-full" onClick={save} disabled={!existing && !name.trim()}>
        Add player
      </Button>
    </div>
  );
}
