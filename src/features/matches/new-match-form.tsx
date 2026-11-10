"use client";

import { ArrowLeft, Shield, Swords } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ClassificationPill } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/misc";
import { Stepper } from "@/components/ui/stepper";
import { defaultMatchRules, defaultMaxOversPerBowler } from "@/domain/defaults";
import { call } from "@/lib/act";
import { cn } from "@/lib/utils";
import { createFriendlyMatchAction } from "@/server/actions";
import type { TeamWithSquad } from "@/server/services/teams";

/** Quick friendly: tap two teams, set overs, go. */
export function NewMatchForm({ teams }: { teams: TeamWithSquad[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [overs, setOvers] = useState(10);
  const [side, setSide] = useState(11);
  const [busy, setBusy] = useState(false);

  if (teams.length < 2)
    return (
      <EmptyState
        icon={<Shield />}
        title="You need at least two teams"
        action={
          <Button asChild>
            <Link href="/teams?new=1">Create a team</Link>
          </Button>
        }
      />
    );

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 2 ? [p[1], id] : [...p, id]));
  }

  async function create() {
    setBusy(true);
    const id = await call(
      createFriendlyMatchAction({
        teamAId: picked[0],
        teamBId: picked[1],
        rules: { ...defaultMatchRules(overs, side), maxOversPerBowler: defaultMaxOversPerBowler(overs) },
      }),
    );
    setBusy(false);
    if (id) router.push(`/matches/${id}`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/matches" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Matches
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Quick match</h1>
      <Card className="p-5 sm:p-6">
        <p className="mb-3 text-sm text-muted-foreground">Tap two teams.</p>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {teams.map((t) => {
            const on = picked.includes(t.id);
            return (
              <li key={t.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(t.id)}
                  className={cn(
                    "relative flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 p-3 text-center transition",
                    on ? "border-primary bg-primary-soft" : "border-border bg-surface hover:border-primary/40",
                  )}
                >
                  <TeamBadge colour={t.colour} icon={t.icon} size="md" />
                  <span className="max-w-full truncate font-semibold">{t.name}</span>
                  <ClassificationPill category={t.category} ageGroupKey={t.ageGroup} />
                  {on && (
                    <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                      {picked.indexOf(t.id) + 1}
                      <span className="sr-only"> selected</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card className="flex flex-wrap items-end gap-6 p-5 sm:p-6">
        <Stepper label="Overs per innings" value={overs} min={1} max={50} onChange={setOvers} />
        <Stepper label="Players per side" value={side} min={2} max={11} onChange={setSide} />
      </Card>
      <div className="flex justify-end">
        <Button size="lg" disabled={picked.length !== 2 || busy} onClick={create}>
          <Swords className="size-5" /> Continue to toss
        </Button>
      </div>
    </div>
  );
}
