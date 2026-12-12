"use client";

import { TriangleAlert } from "lucide-react";
import { Stepper, ToggleRow } from "@/components/ui/stepper";
import type { MatchRules } from "@/domain/types";
import { bowlingFeasibilityIssue, defaultMaxOversPerBowler } from "@/domain/defaults";

/** Match rules with steppers and switches (no typing). */
export function RulesEditor({ rules, onChange }: { rules: MatchRules; onChange: (r: MatchRules) => void }) {
  const set = (patch: Partial<MatchRules>) => onChange({ ...rules, ...patch });
  const issue = bowlingFeasibilityIssue(rules);
  const lastAlone = rules.lastBatterCanBat ?? rules.lastManStands;
  const retireOn = !!rules.retireAtRuns && rules.retireAtRuns > 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 min-[400px]:grid-cols-2">
        <Stepper
          label="Overs per innings"
          value={rules.oversPerInnings}
          min={1}
          max={50}
          onChange={(v) => {
            // Keep "max overs per bowler" sensible when it was still the automatic value.
            const wasAuto = rules.maxOversPerBowler === defaultMaxOversPerBowler(rules.oversPerInnings);
            set({ oversPerInnings: v, ...(wasAuto ? { maxOversPerBowler: defaultMaxOversPerBowler(v) } : {}) });
          }}
        />
        <Stepper label="Players per side" value={rules.playersPerSide} min={2} max={15} onChange={(v) => set({ playersPerSide: v })} />
        <Stepper
          label="Max overs per bowler"
          value={rules.maxOversPerBowler || defaultMaxOversPerBowler(rules.oversPerInnings)}
          min={1}
          max={rules.oversPerInnings}
          onChange={(v) => set({ maxOversPerBowler: v })}
        />
        <Stepper label="Runs for a wide" value={rules.wideRuns} min={0} max={5} onChange={(v) => set({ wideRuns: v })} />
        <Stepper label="Runs for a no ball" value={rules.noBallRuns} min={0} max={5} onChange={(v) => set({ noBallRuns: v })} />
      </div>
      {issue && (
        <p className="flex gap-2 rounded-2xl bg-warning-soft p-3 text-sm text-warning-soft-foreground">
          <TriangleAlert className="size-5 shrink-0" />
          {issue}: raise the overs per bowler or the players.
        </p>
      )}
      <div className="flex flex-col gap-2">
        <ToggleRow label="Free hit after a no ball" checked={rules.freeHit} onChange={(v) => set({ freeHit: v })} />
        <ToggleRow
          label="Last batter may bat alone"
          hint="When all partners are out, the last batter keeps batting."
          checked={!!lastAlone}
          onChange={(v) => set({ lastManStands: v, lastBatterCanBat: v })}
        />
        <ToggleRow
          label="Retire at a score"
          hint="A batter leaves after reaching a set score (kids' rule)."
          checked={retireOn}
          onChange={(v) => set({ retireAtRuns: v ? 25 : null })}
        />
        {retireOn && (
          <Stepper
            className="pl-1"
            label="Retire at"
            suffix="runs"
            value={rules.retireAtRuns ?? 25}
            min={5}
            max={200}
            step={5}
            onChange={(v) => set({ retireAtRuns: v })}
          />
        )}
      </div>
    </div>
  );
}
