"use client";

import { Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Stepper, ToggleRow } from "@/components/ui/stepper";
import type { GroupInput } from "@/contracts/models";
import { cn } from "@/lib/utils";
import { TeamLogo } from "./team-logo";
import type { PickTeam } from "./team-picker";

export const GROUP_LETTERS = "ABCDEFGH".split("");

/** Split teams evenly over `count` groups, in the order given. */
export function splitEvenly(teamIds: string[], count: number): GroupInput[] {
  const groups = GROUP_LETTERS.slice(0, count).map((name) => ({ name, teamIds: [] as string[] }));
  teamIds.forEach((id, i) => groups[i % count].teamIds.push(id));
  return groups;
}

/**
 * "Play in groups?" switch, number of groups, and one row per team with big A / B / C buttons.
 * `groups` empty = no groups (one table for everyone).
 */
export function GroupsEditor({ teams, groups, onChange }: { teams: PickTeam[]; groups: GroupInput[]; onChange: (g: GroupInput[]) => void }) {
  const on = groups.length > 0;
  const count = Math.max(groups.length, 2);
  const groupOf = (teamId: string) => groups.find((g) => g.teamIds.includes(teamId))?.name ?? null;
  const unassigned = teams.filter((t) => !groupOf(t.id)).length;

  function setCount(n: number) {
    const next = GROUP_LETTERS.slice(0, n).map((name) => ({ name, teamIds: groups.find((g) => g.name === name)?.teamIds ?? [] }));
    onChange(next);
  }

  function assign(teamId: string, name: string) {
    onChange(
      groups.map((g) => ({
        ...g,
        teamIds: g.name === name ? (g.teamIds.includes(teamId) ? g.teamIds : [...g.teamIds, teamId]) : g.teamIds.filter((id) => id !== teamId),
      })),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ToggleRow
        label="Play in groups"
        hint={on ? "Each group has its own points table." : "Off: all teams are in one points table."}
        checked={on}
        onChange={(v) => onChange(v ? splitEvenly(teams.map((t) => t.id), 2) : [])}
      />
      {on && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Stepper label="Number of groups" value={count} min={2} max={Math.min(GROUP_LETTERS.length, Math.max(2, teams.length))} onChange={setCount} />
            <Button variant="outline" className="h-12" onClick={() => onChange(splitEvenly(teams.map((t) => t.id), count))}>
              <Shuffle className="size-4" />
              Split evenly
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">Tap a letter to put each team in a group.</p>
          <ul className="flex flex-col gap-2">
            {teams.map((t) => {
              const mine = groupOf(t.id);
              return (
                <li key={t.id} className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2">
                  <TeamLogo team={t} size="sm" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{t.name}</span>
                  <div role="radiogroup" aria-label={`Group for ${t.name}`} className="flex shrink-0 flex-wrap justify-end gap-1">
                    {groups.map((g) => (
                      <button
                        key={g.name}
                        type="button"
                        role="radio"
                        aria-checked={mine === g.name}
                        aria-label={`Group ${g.name}`}
                        onClick={() => assign(t.id, g.name)}
                        className={cn(
                          "grid size-11 place-items-center rounded-xl border-2 text-base font-bold transition",
                          mine === g.name ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary/40",
                        )}
                      >
                        {g.name}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {unassigned > 0 && (
            <p className="rounded-2xl bg-warning-soft p-3 text-sm text-warning-soft-foreground">
              {unassigned === 1 ? "1 team is" : `${unassigned} teams are`} not in a group yet.
            </p>
          )}
        </>
      )}
    </div>
  );
}
