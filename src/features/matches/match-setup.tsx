"use client";

import { Check, CircleAlert, Coins, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROLE_META } from "@/components/cricket-icons";
import { ClassificationPill } from "@/components/pickers";
import { PlayerAvatar } from "@/components/player-avatar";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { ChoiceTiles } from "@/components/ui/choice";
import { Card } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import { Stepper } from "@/components/ui/stepper";
import { settle } from "@/lib/act";
import { cn } from "@/lib/utils";
import { BatIcon, BallIcon } from "@/components/cricket-icons";
import { deleteMatchAction, startMatchAction } from "@/server/actions";
import type { MatchView } from "@/server/services/matches";
import type { TeamWithSquad } from "@/server/services/teams";

type Decision = "bat" | "bowl";

/** Before the first ball: toss, choose to bat or bowl, pick both playing XIs. */
export function MatchSetup({ view }: { view: MatchView }) {
  const router = useRouter();
  const { match, teamA, teamB } = view;
  const [winner, setWinner] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>("bat");
  const [flipping, setFlipping] = useState(false);
  const [coin, setCoin] = useState<{ side: "A" | "B"; n: number } | null>(null);
  const [overs, setOvers] = useState(match.rules.oversPerInnings);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const limit = match.rules.playersPerSide;
  const initialXi = (t: TeamWithSquad | null) => (t ? t.playerIds.slice(0, limit) : []);
  const [xi, setXi] = useState<Record<string, string[]>>(() => ({
    ...(teamA ? { [teamA.id]: initialXi(teamA) } : {}),
    ...(teamB ? { [teamB.id]: initialXi(teamB) } : {}),
  }));

  if (!teamA || !teamB) {
    return (
      <Card className="p-8 text-center">
        <CircleAlert className="mx-auto mb-3 size-10 text-warning" />
        <h2 className="text-xl font-bold">Waiting for both teams</h2>
        <p className="mt-1 text-muted-foreground">
          {view.slotLabels.a} v {view.slotLabels.b}. This match can start once the earlier results are in.
        </p>
      </Card>
    );
  }

  const teams = [teamA, teamB];
  const ready = !!winner && teams.every((t) => (xi[t.id]?.length ?? 0) >= 2);

  function flip() {
    if (flipping) return;
    setFlipping(true);
    setWinner(null);
    const side = Math.random() < 0.5 ? "A" : "B";
    setCoin({ side, n: (coin?.n ?? 0) + 1 });
    setTimeout(() => {
      setWinner(side === "A" ? teamA!.id : teamB!.id);
      setFlipping(false);
    }, 1400);
  }

  function toggle(teamId: string, playerId: string) {
    setXi((s) => {
      const cur = s[teamId] ?? [];
      const has = cur.includes(playerId);
      return { ...s, [teamId]: has ? cur.filter((x) => x !== playerId) : [...cur, playerId] };
    });
  }

  async function start() {
    if (!winner) return;
    setBusy(true);
    const r = await settle(startMatchAction(match.id, { tossWinnerId: winner, tossDecision: decision, playingXi: xi, oversLimit: overs !== match.rules.oversPerInnings ? overs : null }));
    setBusy(false);
    if (r.ok) router.refresh();
  }

  const winnerTeam = teams.find((t) => t.id === winner);

  return (
    <div className="space-y-6">
      {/* Toss */}
      <Card className="p-5 sm:p-6">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">
          <Coins className="size-5 text-amber-500" /> 1 · The toss
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">Flip the coin, or just tap the team that won the toss.</p>
        <div className="grid items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
          <TossTile team={teamA} selected={winner === teamA.id} onClick={() => !flipping && setWinner(teamA.id)} />
          <button
            type="button"
            onClick={flip}
            disabled={flipping}
            aria-label="Flip the coin"
            className="mx-auto grid size-24 place-items-center [perspective:600px]"
          >
            <span
              key={coin?.n ?? 0}
              className={cn(
                "grid size-20 place-items-center rounded-full border-4 border-amber-600 bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-lg",
                flipping && "animate-flip",
              )}
              style={{ transformStyle: "preserve-3d" }}
            >
              <Coins className="size-9" />
            </span>
          </button>
          <TossTile team={teamB} selected={winner === teamB.id} onClick={() => !flipping && setWinner(teamB.id)} />
        </div>
        <p className="mt-3 h-6 text-center font-semibold" aria-live="polite">
          {flipping ? "Flipping…" : winnerTeam ? `${winnerTeam.name} won the toss` : ""}
        </p>

        {winnerTeam && (
          <div className="mx-auto mt-3 max-w-sm">
            <p className="mb-2 text-center text-sm font-semibold">{winnerTeam.name} choose to…</p>
            <ChoiceTiles<Decision>
              label="Toss decision"
              value={decision}
              onChange={setDecision}
              columns={2}
              options={[
                { value: "bat", label: "Bat first", icon: <BatIcon /> },
                { value: "bowl", label: "Bowl first", icon: <BallIcon /> },
              ]}
            />
          </div>
        )}
      </Card>

      {/* Playing XI */}
      <Card className="p-5 sm:p-6">
        <h2 className="mb-1 text-lg font-bold">2 · Playing XI</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Squads are pre-selected (first {limit}). Tap a player to swap them in or out.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          {teams.map((t) => (
            <div key={t.id}>
              <div className="mb-3 flex items-center gap-2">
                <TeamBadge colour={t.colour} icon={t.icon} size="sm" />
                <h3 className="min-w-0 flex-1 truncate font-bold">{t.name}</h3>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums",
                    (xi[t.id]?.length ?? 0) > limit
                      ? "bg-warning-soft text-warning-soft-foreground"
                      : (xi[t.id]?.length ?? 0) >= 2
                        ? "bg-primary-soft text-primary-soft-foreground"
                        : "bg-accent-soft text-accent-soft-foreground",
                  )}
                >
                  {xi[t.id]?.length ?? 0}/{limit}
                </span>
              </div>
              {t.playerIds.length < 2 ? (
                <p className="rounded-2xl bg-warning-soft p-3 text-sm text-warning-soft-foreground">
                  Needs at least 2 players.{" "}
                  <Link href={`/teams/${t.id}`} className="font-semibold underline">
                    Edit squad
                  </Link>
                </p>
              ) : (
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  {t.playerIds.map((pid) => {
                    const p = view.players[pid];
                    if (!p) return null;
                    const on = xi[t.id]?.includes(pid);
                    const { Icon, label } = ROLE_META[p.role];
                    return (
                      <li key={pid}>
                        <button
                          type="button"
                          aria-pressed={!!on}
                          onClick={() => toggle(t.id, pid)}
                          className={cn(
                            "flex min-h-14 w-full items-center gap-2.5 rounded-2xl border-2 p-2 text-left transition",
                            on ? "border-primary bg-primary-soft" : "border-border bg-surface opacity-70 hover:opacity-100",
                          )}
                        >
                          <PlayerAvatar id={pid} name={p.name} size="sm" captain={t.captainId === pid} keeper={t.keeperId === pid} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{p.name}</span>
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Icon className="size-3.5" /> {label}
                            </span>
                          </span>
                          {on && <Check className="size-5 shrink-0 text-primary" strokeWidth={3} />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card className="flex flex-wrap items-end justify-between gap-4 p-5 sm:p-6">
        <Stepper label="Overs per innings (change for rain)" value={overs} min={1} max={50} onChange={setOvers} />
        <div className="flex flex-wrap gap-2">
          {match.stage === "friendly" && (
            <Button variant="danger-soft" size="lg" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-5" /> Delete
            </Button>
          )}
          <Button size="lg" onClick={start} disabled={!ready || busy}>
            <Play className="size-5" /> Start match
          </Button>
        </div>
        {!winner && <p className="w-full text-sm text-muted-foreground">Choose the toss winner to continue.</p>}
      </Card>

      <Confirm
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this match?"
        description="The fixture is removed. Nothing has been scored."
        confirmLabel="Delete match"
        icon={<Trash2 className="size-6" />}
        onConfirm={async () => {
          if ((await settle(deleteMatchAction(match.id), { success: "Match deleted" })).ok) router.push("/matches");
        }}
      />
    </div>
  );
}

function TossTile({ team, selected, onClick }: { team: TeamWithSquad; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-2 rounded-3xl border-2 p-4 transition",
        selected ? "scale-[1.03] border-primary bg-primary-soft shadow-lg" : "border-border bg-surface hover:border-primary/40",
      )}
    >
      <TeamBadge colour={team.colour} icon={team.icon} size="lg" />
      <span className="max-w-full truncate text-lg font-bold">{team.name}</span>
      <ClassificationPill category={team.category} ageGroupKey={team.ageGroup} />
      {selected && <span className="text-sm font-semibold text-primary">Won the toss</span>}
    </button>
  );
}

