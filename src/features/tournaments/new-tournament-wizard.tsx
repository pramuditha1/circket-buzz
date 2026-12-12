"use client";

import { ArrowLeft, ArrowRight, Trophy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, FieldLabel, Input } from "@/components/ui/misc";
import type { GroupInput } from "@/contracts/models";
import { defaultMatchRules } from "@/domain/defaults";
import type { MatchRules } from "@/domain/types";
import { GroupsEditor } from "@/features/admin/ui/groups-editor";
import { RulesEditor } from "@/features/admin/ui/rules-editor";
import { TeamPicker, type PickTeam } from "@/features/admin/ui/team-picker";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { cn } from "@/lib/utils";
import { createTournamentAction } from "@/server/actions/tournaments";

const STEPS = ["Name and rules", "Teams", "Groups"] as const;

/** New tournament in three short steps: name + rules → teams → groups (optional). */
export function NewTournamentWizard({ teams }: { teams: PickTeam[] }) {
  const router = useRouter();
  const { run, pending } = useAdminAction();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [rules, setRules] = useState<MatchRules>(() => ({ ...defaultMatchRules(6, 8), lastBatterCanBat: false }));
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [groups, setGroups] = useState<GroupInput[]>([]);

  const picked = teams.filter((t) => teamIds.includes(t.id));

  function next() {
    if (step === 0 && !name.trim()) {
      toast.error("Give the tournament a name.");
      return;
    }
    if (step === 1 && teamIds.length < 2) {
      toast.error("Pick at least 2 teams.");
      return;
    }
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      window.scrollTo({ top: 0 });
      return;
    }
    create();
  }

  function toggleTeam(id: string) {
    setTeamIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    // Keep groups in step with the picked teams.
    setGroups((gs) => gs.map((g) => ({ ...g, teamIds: g.teamIds.filter((x) => x !== id) })));
  }

  function create() {
    const cleanGroups = groups.map((g) => ({ name: g.name, teamIds: g.teamIds.filter((id) => teamIds.includes(id)) })).filter((g) => g.teamIds.length > 0);
    run(() => createTournamentAction({ name: name.trim(), rules, teamIds, groups: cleanGroups }), {
      success: "Tournament created",
      onOk: ({ id }) => router.push(`/admin/tournaments/${id}`),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex gap-1.5" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1" aria-current={i === step ? "step" : undefined}>
            <div className={cn("h-1.5 rounded-full", i <= step ? "bg-primary" : "bg-border")} />
            <span className={cn("mt-1.5 block text-xs font-semibold", i === step ? "text-foreground" : "text-muted-foreground")}>
              {i + 1}. {s}
            </span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <>
          <Card className="p-4">
            <FieldLabel htmlFor="t-name">Tournament name</FieldLabel>
            <Input
              id="t-name"
              placeholder="e.g. SR League - Kids"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  next();
                }
              }}
              autoComplete="off"
              autoFocus
            />
          </Card>
          <Card className="p-4">
            <h2 className="mb-1 text-lg font-semibold">Match rules</h2>
            <p className="mb-4 text-sm text-muted-foreground">Already set for a family tournament. Change only what is different.</p>
            <RulesEditor rules={rules} onChange={setRules} />
          </Card>
        </>
      )}

      {step === 1 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="flex-1 text-lg font-semibold">Which teams play?</h2>
            <Button variant="ghost" className="h-12" onClick={() => setTeamIds(teamIds.length === teams.length ? [] : teams.map((t) => t.id))}>
              {teamIds.length === teams.length ? "Clear" : "Pick all"}
            </Button>
          </div>
          {teams.length === 0 ? (
            <p className="text-muted-foreground">There are no teams yet. Add teams first (Admin → Teams).</p>
          ) : (
            <TeamPicker label="Teams in this tournament" teams={teams} selected={teamIds} onToggle={toggleTeam} />
          )}
          <p className="mt-3 text-sm font-medium text-muted-foreground">{teamIds.length} picked</p>
        </Card>
      )}

      {step === 2 && (
        <Card className="p-4">
          <h2 className="mb-3 text-lg font-semibold">Groups</h2>
          <GroupsEditor teams={picked} groups={groups} onChange={setGroups} />
        </Card>
      )}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-20 mt-2 flex gap-2 rounded-[1.25rem] bg-background/80 p-1 backdrop-blur md:bottom-4">
        {step > 0 && (
          <Button variant="outline" size="lg" onClick={() => setStep(step - 1)} disabled={pending}>
            <ArrowLeft className="size-5" />
            Back
          </Button>
        )}
        <Button size="lg" className="flex-1" onClick={next} disabled={pending}>
          {step < STEPS.length - 1 ? (
            <>
              Next
              <ArrowRight className="size-5" />
            </>
          ) : (
            <>
              <Trophy className="size-5" />
              {pending ? "Creating…" : "Create tournament"}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
