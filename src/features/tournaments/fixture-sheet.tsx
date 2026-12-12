"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import { Stepper } from "@/components/ui/stepper";
import type { FixtureInput, FixtureView, Tournament } from "@/contracts/models";
import type { SideSource } from "@/domain/match-engine";
import { isoToLocalInput, localInputToIso } from "@/features/admin/ui/format";
import { TeamPicker, type PickTeam } from "@/features/admin/ui/team-picker";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { cn } from "@/lib/utils";
import { addFixtureAction, deleteFixtureAction, updateFixtureAction } from "@/server/actions/fixtures";

const KNOCKOUTS = [
  { stage: "Quarter Final", round: 2 },
  { stage: "Semi Final", round: 3 },
  { stage: "Final", round: 4 },
] as const;

/** Stage chips for this tournament: Group A, Group B… (or League), then the knockout rounds. */
function stagePresets(t: Tournament): { stage: string; round: number; groupName: string | null }[] {
  const groups = t.groups.length
    ? t.groups.map((g) => ({ stage: `Group ${g.name}`, round: 1, groupName: g.name }))
    : [{ stage: "League", round: 1, groupName: null }];
  return [...groups, ...KNOCKOUTS.map((k) => ({ ...k, groupName: null }))];
}

function sameSource(a: SideSource, b: SideSource) {
  if (a.kind === "team" && b.kind === "team") return a.teamId === b.teamId;
  if (a.kind === "from" && b.kind === "from") return a.fromMatchNo === b.fromMatchNo && a.take === b.take;
  return false;
}

type Kind = SideSource["kind"] | "loser";

function SidePicker({
  label,
  value,
  onChange,
  teams,
  otherTeamId,
  earlier,
  teamLabel,
}: {
  label: string;
  value: SideSource;
  onChange: (s: SideSource) => void;
  teams: PickTeam[];
  otherTeamId: string | null;
  earlier: FixtureView[];
  teamLabel: (f: FixtureView) => string;
}) {
  const kind: Kind = value.kind === "from" ? (value.take === "winner" ? "from" : "loser") : value.kind;
  const options: { k: Kind; label: string }[] = [
    { k: "team", label: "Team" },
    { k: "from", label: "Winner of" },
    { k: "loser", label: "Loser of" },
    { k: "tbd", label: "Later" },
  ];

  function pickKind(k: Kind) {
    if (k === kind) return;
    if (k === "team") onChange({ kind: "team", teamId: "" });
    else if (k === "tbd") onChange({ kind: "tbd" });
    else {
      const first = earlier[earlier.length - 1];
      onChange(first?.matchNo ? { kind: "from", fromMatchNo: first.matchNo, take: k === "from" ? "winner" : "loser" } : { kind: "from", fromMatchNo: 0, take: k === "from" ? "winner" : "loser" });
    }
  }

  return (
    <fieldset className="rounded-2xl border border-border p-3">
      <legend className="px-1 text-sm font-bold">{label}</legend>
      <div role="radiogroup" aria-label={`${label}: who plays`} className="mb-3 grid grid-cols-4 gap-1 rounded-xl bg-surface-muted p-1">
        {options.map((o) => (
          <button
            key={o.k}
            type="button"
            role="radio"
            aria-checked={kind === o.k}
            onClick={() => pickKind(o.k)}
            className={cn(
              "h-11 rounded-lg px-1 text-[13px] leading-tight font-semibold transition",
              kind === o.k ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>

      {value.kind === "team" && (
        <TeamPicker
          label={`${label} team`}
          mode="one"
          teams={teams}
          selected={value.teamId ? [value.teamId] : []}
          onToggle={(id) => onChange({ kind: "team", teamId: id })}
          disabled={otherTeamId ? { [otherTeamId]: "Other side" } : {}}
        />
      )}

      {value.kind === "from" &&
        (earlier.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            There are no earlier matches yet. Add those first, or choose “Later” and pick the team when you know it.
          </p>
        ) : (
          <div role="radiogroup" aria-label={`${label}: which match`} className="flex flex-col gap-1.5">
            {earlier.map((f) => {
              const on = value.fromMatchNo === f.matchNo;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => f.matchNo && onChange({ kind: "from", fromMatchNo: f.matchNo, take: value.take })}
                  className={cn(
                    "flex min-h-12 items-center gap-2 rounded-xl border-2 px-3 text-left text-[15px] transition",
                    on ? "border-primary bg-primary-soft" : "border-border hover:border-primary/40",
                  )}
                >
                  <span className="shrink-0 font-bold">Match {f.matchNo}</span>
                  <span className="min-w-0 truncate text-muted-foreground">{teamLabel(f)}</span>
                </button>
              );
            })}
          </div>
        ))}

      {value.kind === "tbd" && <p className="text-sm text-muted-foreground">Pick the team later, for example when the group table is final.</p>}
    </fieldset>
  );
}

/** "Add match" / edit match bottom sheet for the fixtures manager. */
export function FixtureSheet({
  tournament,
  teams,
  fixtures,
  fixture,
  onClose,
  onWarnings,
}: {
  tournament: Tournament;
  /** Teams of this tournament. */
  teams: PickTeam[];
  fixtures: FixtureView[];
  /** Set when editing. */
  fixture?: FixtureView;
  onClose: () => void;
  onWarnings: (w: string[]) => void;
}) {
  const presets = stagePresets(tournament);
  const initialStage = fixture?.stage ?? presets[0].stage;
  const initialPreset = presets.find((p) => p.stage.toLowerCase() === initialStage.toLowerCase());
  const [stage, setStage] = useState(initialStage);
  const [custom, setCustom] = useState(!initialPreset);
  const [round, setRound] = useState(fixture?.round ?? initialPreset?.round ?? 1);
  const [groupName, setGroupName] = useState<string | null>(fixture ? fixture.groupName : (initialPreset?.groupName ?? null));
  const [sideA, setSideA] = useState<SideSource>(fixture?.sideA.source ?? { kind: "team", teamId: "" });
  const [sideB, setSideB] = useState<SideSource>(fixture?.sideB.source ?? { kind: "team", teamId: "" });
  const [when, setWhen] = useState(isoToLocalInput(fixture?.scheduledAt));
  const [venue, setVenue] = useState(fixture?.venue ?? "");
  const baseOvers = fixture?.rules.oversPerInnings ?? tournament.rules.oversPerInnings;
  const [overs, setOvers] = useState(baseOvers);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { run, pending } = useAdminAction();

  // Group matches pick from that group's teams.
  const group = groupName ? tournament.groups.find((g) => g.name === groupName) : undefined;
  const pickable = group ? teams.filter((t) => group.teamIds.includes(t.id)) : teams;
  const earlier = fixtures.filter((f) => f.id !== fixture?.id && f.matchNo !== null && f.round < round);
  const teamName = (id: string | null) => teams.find((t) => t.id === id)?.name;
  const label = (f: FixtureView) => `${teamName(f.sideA.teamId) ?? f.sideA.name} v ${teamName(f.sideB.teamId) ?? f.sideB.name}`;

  function choosePreset(p: (typeof presets)[number]) {
    setCustom(false);
    setStage(p.stage);
    setRound(p.round);
    setGroupName(p.groupName);
    // A group match is between teams of that group: drop a team picked from another group.
    const g = p.groupName ? tournament.groups.find((x) => x.name === p.groupName) : undefined;
    const keep = (s: SideSource): SideSource => (g && s.kind === "team" && s.teamId && !g.teamIds.includes(s.teamId) ? { kind: "team", teamId: "" } : s);
    setSideA(keep);
    setSideB(keep);
  }

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const s = stage.trim();
    if (!s) return setError("Choose a stage, or type one.");
    if (sideA.kind === "team" && !sideA.teamId) return setError("Pick a team for Side A.");
    if (sideB.kind === "team" && !sideB.teamId) return setError("Pick a team for Side B.");
    if (sideA.kind === "from" && !sideA.fromMatchNo) return setError("Pick a match for Side A, or choose “Later”.");
    if (sideB.kind === "from" && !sideB.fromMatchNo) return setError("Pick a match for Side B, or choose “Later”.");
    if (sameSource(sideA, sideB)) return setError("Side A and Side B can't be the same.");
    setError(null);
    const input: FixtureInput = {
      stage: s,
      round,
      groupName,
      sideA,
      sideB,
      scheduledAt: localInputToIso(when),
      venue: venue.trim() || null,
      ...(overs !== baseOvers ? { rules: { oversPerInnings: overs } } : {}),
    };
    if (fixture) {
      run(() => updateFixtureAction(fixture.id, input), {
        success: `Match ${fixture.matchNo ?? ""} saved`,
        onFail: (r) => {
          setError(r.error);
          return r.code !== "auth";
        },
        onOk: (d) => {
          onWarnings(d.warnings);
          onClose();
        },
      });
    } else {
      run(() => addFixtureAction(tournament.id, input), {
        success: (d) => `Match ${d.matchNo} added`,
        onFail: (r) => {
          setError(r.error);
          return r.code !== "auth";
        },
        onOk: (d) => {
          onWarnings(d.warnings);
          onClose();
        },
      });
    }
  }

  function remove() {
    if (!fixture) return;
    run(() => deleteFixtureAction(fixture.id), {
      success: `Match ${fixture.matchNo ?? ""} deleted`,
      onOk: (d) => {
        onWarnings(d.warnings);
        onClose();
      },
    });
  }

  const otherOf = (s: SideSource) => (s.kind === "team" ? s.teamId : null);

  return (
    <>
      <Modal
        open
        onOpenChange={(o) => !o && onClose()}
        title={fixture ? `Edit Match ${fixture.matchNo ?? ""}` : "Add match"}
        footer={
          <div className="flex w-full gap-2">
            {fixture && (
              <Button variant="danger-soft" size="lg" onClick={() => setConfirmDelete(true)} disabled={pending} aria-label="Delete match">
                <Trash2 className="size-5" />
              </Button>
            )}
            <Button size="lg" className="flex-1" onClick={() => submit()} disabled={pending}>
              {fixture ? "Save match" : "Add match"}
            </Button>
          </div>
        }
      >
        <form onSubmit={submit} className="flex flex-col gap-5 pt-1" noValidate>
          <div>
            <span className="mb-2 block text-sm font-semibold">Stage</span>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => {
                const on = !custom && stage === p.stage;
                return (
                  <button
                    key={p.stage}
                    type="button"
                    aria-pressed={on}
                    onClick={() => choosePreset(p)}
                    className={cn(
                      "h-12 rounded-xl border-2 px-3.5 text-[15px] font-semibold transition",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary/40",
                    )}
                  >
                    {p.stage}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={custom}
                onClick={() => {
                  setCustom(true);
                  setGroupName(null);
                  if (presets.some((p) => p.stage === stage)) setStage("");
                }}
                className={cn(
                  "h-12 rounded-xl border-2 px-3.5 text-[15px] font-semibold transition",
                  custom ? "border-primary bg-primary text-primary-foreground" : "border-dashed border-border hover:border-primary/40",
                )}
              >
                Other…
              </button>
            </div>
            {custom && (
              <div className="mt-3 flex flex-col gap-3">
                <div>
                  <FieldLabel htmlFor="stage-name">Stage name</FieldLabel>
                  <Input id="stage-name" placeholder="e.g. Plate Final" value={stage} onChange={(e) => setStage(e.target.value)} autoComplete="off" autoFocus />
                </div>
                <Stepper label="Column in the bracket" value={round} min={1} max={10} onChange={setRound} />
                <p className="-mt-1 text-sm text-muted-foreground">1 = first matches. A match can take winners only from a smaller column.</p>
              </div>
            )}
          </div>

          <SidePicker label="Side A" value={sideA} onChange={setSideA} teams={pickable} otherTeamId={otherOf(sideB)} earlier={earlier} teamLabel={label} />
          <p className="-my-2 text-center text-sm font-bold text-muted-foreground">v</p>
          <SidePicker label="Side B" value={sideB} onChange={setSideB} teams={pickable} otherTeamId={otherOf(sideA)} earlier={earlier} teamLabel={label} />

          <div className="flex flex-col gap-4 rounded-2xl border border-border p-3">
            <span className="text-sm font-bold">Time and ground (optional)</span>
            <div>
              <FieldLabel htmlFor="match-when">Start time</FieldLabel>
              <Input id="match-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="match-venue">Ground</FieldLabel>
              <Input id="match-venue" placeholder="e.g. Ground 1" value={venue} onChange={(e) => setVenue(e.target.value)} autoComplete="off" />
            </div>
            <Stepper label="Overs for this match" value={overs} min={1} max={50} onChange={setOvers} />
            {overs !== tournament.rules.oversPerInnings && (
              <p className="-mt-2 text-sm text-muted-foreground">The tournament plays {tournament.rules.oversPerInnings} overs. Only this match changes.</p>
            )}
          </div>

          {error && (
            <p role="alert" className="rounded-2xl bg-accent-soft p-3 text-[15px] font-medium text-accent-soft-foreground">
              {error}
            </p>
          )}
          <button type="submit" hidden />
        </form>
      </Modal>
      {fixture && (
        <Confirm
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={`Delete Match ${fixture.matchNo ?? ""}?`}
          description={label(fixture)}
          confirmLabel="Delete match"
          icon={<Trash2 className="size-6" />}
          onConfirm={remove}
        />
      )}
    </>
  );
}
