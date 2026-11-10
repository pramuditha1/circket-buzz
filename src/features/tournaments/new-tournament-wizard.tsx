"use client";

import { ArrowLeft, ArrowRight, Check, Layers, Shield, Trophy, Users, Workflow } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ClassificationPill } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, FieldLabel, Input } from "@/components/ui/misc";
import { Stepper, ToggleRow } from "@/components/ui/stepper";
import { classificationKey, classificationLabel, groupByClassification, todayIso } from "@/domain/classification";
import { defaultMatchRules, defaultMaxOversPerBowler } from "@/domain/defaults";
import type { MatchRules } from "@/domain/types";
import { call } from "@/lib/act";
import { cn, plural } from "@/lib/utils";
import { createTournamentAction } from "@/server/actions";
import type { TeamWithSquad } from "@/server/services/teams";

const STEPS = ["Details", "Rules", "Teams", "Draw"] as const;

export function NewTournamentWizard({ teams }: { teams: TeamWithSquad[] }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [venue, setVenue] = useState("");
  const [startDate, setStartDate] = useState(todayIso());
  const [cutoff, setCutoff] = useState("");
  const [rules, setRules] = useState<MatchRules>(defaultMatchRules(10, 11));
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** One draw with every team (default), or one draw per age group and category. */
  const [oneDraw, setOneDraw] = useState(true);

  const chosen = teams.filter((t) => selected.includes(t.id));
  const buckets = useMemo(() => groupByClassification(chosen), [chosen]);
  const allBuckets = useMemo(() => groupByClassification(teams), [teams]);
  const setRule = <K extends keyof MatchRules>(k: K, v: MatchRules[K]) =>
    setRules((r) => {
      const next = { ...r, [k]: v };
      if (k === "oversPerInnings") next.maxOversPerBowler = defaultMaxOversPerBowler(v as number);
      return next;
    });

  const divisionErrors = oneDraw
    ? []
    : buckets.map((b) => (b.teamIds.length < 2 ? "A division needs at least 2 teams. Add another team or leave this one out." : null));
  const single = buckets.length === 1 ? buckets[0] : null;
  const divisions = oneDraw
    ? [
        {
          name: single ? classificationLabel(single.category, single.ageGroup) : "All teams",
          category: single?.category ?? ("open" as const),
          ageGroup: single?.ageGroup ?? ("open" as const),
          teamIds: chosen.map((t) => t.id),
        },
      ]
    : buckets.map((b) => ({ name: b.name, category: b.category, ageGroup: b.ageGroup, teamIds: b.teamIds }));

  const canNext = [!!name.trim(), true, selected.length >= 2, divisionErrors.every((e) => !e)][step];

  async function create() {
    setBusy(true);
    const id = await call(
      createTournamentAction({
        name,
        venue: venue || null,
        startDate: startDate || null,
        ageCutoffDate: cutoff || null,
        rules,
        divisions,
      }),
      { success: "Tournament created", description: "Next: pair the teams on the draw board." },
    );
    setBusy(false);
    if (id) router.push(`/tournaments/${id}`);
  }

  if (teams.length < 2) {
    return (
      <EmptyState
        icon={<Shield />}
        title="You need at least two teams"
        description="Create your teams first, then come back to set up the tournament."
        action={
          <Button asChild>
            <Link href="/teams?new=1">Create a team</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/tournaments" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Tournaments
      </Link>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">New tournament</h1>

      {/* Step indicator */}
      <ol className="mt-5 mb-6 grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => setStep(i)}
              aria-current={i === step ? "step" : undefined}
              className="w-full text-left"
            >
              <span className={cn("block h-1.5 rounded-full", i <= step ? "bg-primary" : "bg-border")} />
              <span className={cn("mt-1.5 block text-xs font-semibold sm:text-sm", i === step ? "text-foreground" : "text-muted-foreground")}>
                {i + 1}. {s}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <Card className="p-5 sm:p-7">
        {step === 0 && (
          <div className="space-y-5">
            <div>
              <FieldLabel htmlFor="t-name">Tournament name</FieldLabel>
              <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Inter-school Cup 2026" autoFocus maxLength={60} />
            </div>
            <div>
              <FieldLabel htmlFor="t-venue">Venue (optional)</FieldLabel>
              <Input id="t-venue" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. P. Sara Oval" maxLength={80} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="t-start">Start date</FieldLabel>
                <Input id="t-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div>
                <FieldLabel htmlFor="t-cutoff">Age cut-off date</FieldLabel>
                <Input id="t-cutoff" type="date" value={cutoff} onChange={(e) => setCutoff(e.target.value)} />
                <p className="mt-1 text-xs text-muted-foreground">Ages for U13/U15… are measured on this date. Defaults to the start date.</p>
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-6">
              <Stepper label="Overs per innings" value={rules.oversPerInnings} min={1} max={50} onChange={(v) => setRule("oversPerInnings", v)} />
              <Stepper label="Players per side" value={rules.playersPerSide} min={2} max={11} onChange={(v) => setRule("playersPerSide", v)} />
              <Stepper label="Max overs per bowler" value={rules.maxOversPerBowler} min={1} max={rules.oversPerInnings} onChange={(v) => setRule("maxOversPerBowler", v)} />
            </div>
            <div className="flex flex-wrap gap-2">
              {[5, 6, 8, 10, 20].map((o) => (
                <Button key={o} variant={rules.oversPerInnings === o ? "soft" : "outline"} size="sm" onClick={() => setRule("oversPerInnings", o)}>
                  {o === 20 ? "T20" : `${o} overs`}
                </Button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <ToggleRow label="Free hit after a no-ball" checked={rules.freeHit} onChange={(v) => setRule("freeHit", v)} />
              <ToggleRow label="Last man stands" hint="The last batter can bat alone" checked={rules.lastManStands} onChange={(v) => setRule("lastManStands", v)} />
            </div>
            <div className="flex flex-wrap gap-6">
              <Stepper label="Runs for a wide" value={rules.wideRuns} min={0} max={2} onChange={(v) => setRule("wideRuns", v)} />
              <Stepper label="Runs for a no-ball" value={rules.noBallRuns} min={0} max={2} onChange={(v) => setRule("noBallRuns", v)} />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Tap teams to include them. Teams are drawn <strong>within their own age group and category</strong>.
              </p>
              <Button variant="ghost" size="sm" onClick={() => setSelected(selected.length === teams.length ? [] : teams.map((t) => t.id))}>
                {selected.length === teams.length ? "Clear all" : "Select all"}
              </Button>
            </div>
            {allBuckets.map((b) => (
              <div key={b.key}>
                <div className="mb-2 flex items-center gap-2">
                  <ClassificationPill category={b.category} ageGroupKey={b.ageGroup} />
                  <button
                    type="button"
                    className="text-xs font-medium text-primary hover:underline"
                    onClick={() => {
                      const all = b.teamIds.every((id) => selected.includes(id));
                      setSelected((s) => (all ? s.filter((id) => !b.teamIds.includes(id)) : [...new Set([...s, ...b.teamIds])]));
                    }}
                  >
                    {b.teamIds.every((id) => selected.includes(id)) ? "Remove all" : "Add all"}
                  </button>
                </div>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {teams
                    .filter((t) => classificationKey(t.category, t.ageGroup) === b.key)
                    .map((t) => {
                      const on = selected.includes(t.id);
                      return (
                        <li key={t.id}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => setSelected((s) => (on ? s.filter((x) => x !== t.id) : [...s, t.id]))}
                            className={cn(
                              "relative flex w-full items-center gap-2.5 rounded-2xl border-2 p-2.5 text-left transition",
                              on ? "border-primary bg-primary-soft" : "border-border bg-surface hover:border-primary/40",
                            )}
                          >
                            <TeamBadge colour={t.colour} icon={t.icon} size="sm" />
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{t.name}</span>
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Users className="size-3" /> {t.playerIds.length}
                              </span>
                            </span>
                            {on && (
                              <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                                <Check className="size-3.5" strokeWidth={3} />
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))}
            <p className="text-sm font-medium">{plural(selected.length, "team")} selected</p>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="How to draw">
              {[
                { on: true, icon: <Workflow />, title: "One draw for all teams", text: `All ${plural(chosen.length, "team")} on one board. You pair them however you like.` },
                {
                  on: false,
                  icon: <Layers />,
                  title: "A draw per age group",
                  text: `${plural(buckets.length, "separate draw")}, one for each age group and category.`,
                },
              ].map((o) => (
                <button
                  key={o.title}
                  type="button"
                  role="radio"
                  aria-checked={oneDraw === o.on}
                  onClick={() => setOneDraw(o.on)}
                  className={cn(
                    "relative flex gap-3 rounded-3xl border-2 p-4 text-left transition [&>svg]:size-6 [&>svg]:shrink-0",
                    oneDraw === o.on ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface hover:border-primary/40",
                  )}
                >
                  {o.icon}
                  <span>
                    <span className="block font-bold">{o.title}</span>
                    <span className="mt-0.5 block text-sm opacity-80">{o.text}</span>
                  </span>
                  {oneDraw === o.on && (
                    <span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3.5" strokeWidth={3} />
                    </span>
                  )}
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              After you create the tournament, you build the draw on one board: pair teams into matches, give byes, and send winners on to the next round.
              Later rounds fill in by themselves as you score the matches.
            </p>
            {(oneDraw ? [{ key: "all", name: divisions[0].name, teamIds: divisions[0].teamIds }] : buckets).map((b, i) => (
              <div key={b.key} className="rounded-3xl border border-border p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Trophy className="size-5 text-primary" />
                  <h3 className="font-bold">{b.name}</h3>
                  <span className="text-sm text-muted-foreground">· {plural(b.teamIds.length, "team")}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {b.teamIds.map((id) => {
                    const t = teams.find((x) => x.id === id)!;
                    return (
                      <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted py-1 pr-3 pl-1 text-sm">
                        <TeamBadge colour={t.colour} icon={t.icon} size="xs" /> {t.name}
                      </span>
                    );
                  })}
                </div>
                {divisionErrors[i] && <p className="mt-3 text-sm font-medium text-accent">{divisionErrors[i]}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="mt-5 flex justify-between gap-2">
        <Button variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
          <ArrowLeft className="size-5" /> Back
        </Button>
        {step < STEPS.length - 1 ? (
          <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
            Next <ArrowRight className="size-5" />
          </Button>
        ) : (
          <Button onClick={create} disabled={!canNext || busy} size="lg">
            <Trophy className="size-5" /> Create tournament
          </Button>
        )}
      </div>
    </div>
  );
}
