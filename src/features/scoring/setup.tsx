"use client";

import { Check, UserPlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { Stepper } from "@/components/ui/stepper";
import type { ScorerMatch } from "@/contracts/scoring";
import type { LiveView, ScoringEvent } from "@/domain/match-engine";
import type { TossDecision } from "@/domain/types";
import { newClientId } from "@/lib/ids";
import { cn } from "@/lib/utils";
import { BottomBar, nameOf, ScreenTitle, teamNameOf, Tile } from "./ui";

export type Act = <T extends ScoringEvent["type"]>(type: T, payload: Extract<ScoringEvent, { type: T }>["payload"], done?: string) => boolean;

/** Toss + playing players (all pre-ticked) + guest players + overs → Start match. */
export function SetupScreen({ m, act, onWalkover }: { m: ScorerMatch; act: Act; onWalkover: () => void }) {
  const a = m.sideA.teamId;
  const b = m.sideB.teamId;
  const max = m.rules.playersPerSide;
  const [toss, setToss] = useState<string | null>(null);
  const [decision, setDecision] = useState<TossDecision | null>(null);
  const [guests, setGuests] = useState<Record<string, { id: string; name: string }[]>>({});
  const [picked, setPicked] = useState<Record<string, string[]>>(() => {
    const out: Record<string, string[]> = {};
    for (const t of [a, b]) if (t) out[t] = (m.squads[t] ?? []).slice(0, max).map((p) => p.id);
    return out;
  });
  const [overs, setOvers] = useState(m.rules.oversPerInnings);

  if (!a || !b) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-border p-6 text-center text-muted-foreground">
        Both teams must be known before this match can start. Pick the teams in the league&apos;s match list first.
      </div>
    );
  }

  const toggle = (t: string, id: string) =>
    setPicked((p) => ({ ...p, [t]: p[t]?.includes(id) ? p[t].filter((x) => x !== id) : [...(p[t] ?? []), id] }));

  const ready = toss && decision && [a, b].every((t) => (picked[t]?.length ?? 0) >= 2);
  const tooMany = [a, b].some((t) => (picked[t] ?? []).filter((id) => !guests[t]?.some((g) => g.id === id)).length > max);

  const start = () => {
    if (!toss || !decision) return;
    const isGuest = (t: string, id: string) => guests[t]?.some((g) => g.id === id);
    const xi: Record<string, string[]> = { [a]: picked[a].filter((id) => !isGuest(a, id)), [b]: picked[b].filter((id) => !isGuest(b, id)) };
    const ok = act("start", {
      tossWinnerId: toss,
      tossDecision: decision,
      playingXi: xi,
      oversLimit: overs !== m.rules.oversPerInnings ? overs : undefined,
    });
    if (!ok) return;
    // Guest players join after the start (the server adds them to the team's squad).
    for (const t of [a, b]) for (const g of guests[t] ?? []) if (picked[t].includes(g.id)) act("addPlayer", { teamId: t, playerId: g.id, name: g.name, as: "playing" });
  };

  return (
    <div className="flex flex-1 flex-col">
      <ScreenTitle sub="Three quick steps, then the scoring pad.">Start the match</ScreenTitle>

      <section className="space-y-2">
        <h3 className="font-bold">1. Who won the toss?</h3>
        <div className="grid grid-cols-2 gap-2">
          {[a, b].map((t) => (
            <Tile key={t} selected={toss === t} onClick={() => setToss(t)}>
              {teamNameOf(m, t)}
            </Tile>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-1">
          {(["bat", "bowl"] as const).map((d) => (
            <Tile key={d} selected={decision === d} onClick={() => setDecision(d)} disabled={!toss}>
              {d === "bat" ? "Chose to bat" : "Chose to bowl"}
            </Tile>
          ))}
        </div>
      </section>

      <section className="mt-6 space-y-5">
        <h3 className="font-bold">2. Playing players</h3>
        {[a, b].map((t) => (
          <TeamPicker
            key={t}
            title={teamNameOf(m, t)}
            max={max}
            players={[...(m.squads[t] ?? []), ...(guests[t] ?? [])]}
            picked={picked[t] ?? []}
            onToggle={(id) => toggle(t, id)}
            onAddGuest={(name) => {
              const g = { id: newClientId(), name };
              setGuests((x) => ({ ...x, [t]: [...(x[t] ?? []), g] }));
              setPicked((p) => ({ ...p, [t]: [...(p[t] ?? []), g.id] }));
            }}
          />
        ))}
      </section>

      <section className="mt-6">
        <h3 className="mb-2 font-bold">3. Overs per side</h3>
        <Stepper label="Overs" value={overs} onChange={setOvers} min={1} max={50} />
        {overs !== m.rules.oversPerInnings && <p className="mt-1 text-sm text-muted-foreground">League setting is {m.rules.oversPerInnings} overs.</p>}
      </section>

      <p className="mt-6 text-center">
        <button type="button" onClick={onWalkover} className="min-h-11 px-3 text-sm font-medium text-muted-foreground underline underline-offset-4">
          A team didn&apos;t turn up? Give a walkover
        </button>
      </p>

      <BottomBar>
        {tooMany && <p className="mb-2 text-sm font-medium text-accent">At most {max} players per side (league rule). Untick some, or add the extra as a guest.</p>}
        <Button size="lg" className="w-full" disabled={!ready || tooMany} onClick={start}>
          Start match
        </Button>
      </BottomBar>
    </div>
  );
}

function TeamPicker({
  title,
  players,
  picked,
  max,
  onToggle,
  onAddGuest,
}: {
  title: string;
  players: { id: string; name: string }[];
  picked: string[];
  max: number;
  onToggle: (id: string) => void;
  onAddGuest: (name: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  return (
    <div className="rounded-3xl border border-border bg-surface p-3">
      <p className="mb-2 flex items-baseline justify-between px-1">
        <span className="font-bold">{title}</span>
        <span className={cn("text-sm", picked.length > max ? "font-semibold text-accent" : "text-muted-foreground")}>
          {picked.length} playing
        </span>
      </p>
      <ul className="grid grid-cols-1 gap-1.5">
        {players.map((p) => {
          const on = picked.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onToggle(p.id)}
                className={cn("flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left", on ? "bg-primary-soft" : "bg-surface-muted/50 text-muted-foreground")}
              >
                <span className={cn("grid size-6 shrink-0 place-items-center rounded-md border-2", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
                  {on && <Check className="size-4" strokeWidth={3} />}
                </span>
                <span className="truncate font-medium">{p.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {adding ? (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return;
            onAddGuest(n);
            setName("");
            setAdding(false);
          }}
        >
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Guest player's name" maxLength={40} />
          <Button type="submit" size="md" className="h-12">
            Add
          </Button>
        </form>
      ) : (
        <Button variant="ghost" className="mt-1 w-full" onClick={() => setAdding(true)}>
          <UserPlus className="size-5" /> Add a guest player
        </Button>
      )}
    </div>
  );
}

/** Openers and the first bowler, on one screen. */
export function OpenersScreen({ m, live, act }: { m: ScorerMatch; live: LiveView; act: Act }) {
  const inn = m.innings[m.innings.length - 1];
  const [striker, setStriker] = useState<string | null>(inn?.strikerId ?? null);
  const [other, setOther] = useState<string | null>(inn?.nonStrikerId ?? null);
  const [bowler, setBowler] = useState<string | null>(inn?.bowlerId ?? null);
  if (!inn) return null;
  const batters = m.playingXi[inn.battingTeamId] ?? [];
  const bowlers = m.playingXi[inn.bowlingTeamId] ?? [];
  const tapBatter = (id: string) => {
    if (striker === id) return setStriker(null);
    if (other === id) return setOther(null);
    if (!striker) setStriker(id);
    else if (!other) setOther(id);
    else setOther(id);
  };
  const go = () => act("crease", { strikerId: striker, nonStrikerId: other, bowlerId: bowler });
  return (
    <div className="flex flex-1 flex-col">
      <ScreenTitle sub={`${teamNameOf(m, inn.battingTeamId)} batting`}>Openers and bowler</ScreenTitle>
      <h3 className="mb-2 font-bold">Tap two batters <span className="font-normal text-muted-foreground">(first = on strike)</span></h3>
      <div className="grid grid-cols-2 gap-2">
        {batters.map((id) => (
          <Tile key={id} selected={striker === id || other === id} onClick={() => tapBatter(id)} hint={striker === id ? "● On strike" : other === id ? "Other batter" : undefined}>
            {nameOf(m, id)}
          </Tile>
        ))}
      </div>
      <h3 className="mt-6 mb-2 font-bold">Who bowls first? <span className="font-normal text-muted-foreground">({teamNameOf(m, inn.bowlingTeamId)})</span></h3>
      <div className="grid grid-cols-2 gap-2">
        {bowlers.map((id) => (
          <Tile key={id} selected={bowler === id} onClick={() => setBowler(id)} disabled={!!live.blockedBowlers[id]} hint={live.blockedBowlers[id]}>
            {nameOf(m, id)}
          </Tile>
        ))}
      </div>
      <BottomBar>
        <Button size="lg" className="w-full" disabled={!striker || (!other && !live.canBatAlone) || !bowler} onClick={go}>
          Start scoring
        </Button>
      </BottomBar>
    </div>
  );
}
