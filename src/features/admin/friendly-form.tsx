"use client";

import { Swords } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { Stepper } from "@/components/ui/stepper";
import { defaultMatchRules } from "@/domain/defaults";
import { createFriendlyAction } from "@/server/actions/fixtures";
import { StickyAction } from "./ui/layout";
import { TeamPicker, type PickTeam } from "./ui/team-picker";
import { useAdminAction } from "./ui/use-action";

/** Friendly match: two teams + overs → straight to the scorer. */
export function FriendlyForm({ teams }: { teams: PickTeam[] }) {
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [overs, setOvers] = useState(6);
  const [players, setPlayers] = useState(8);
  const { run, pending } = useAdminAction();
  const router = useRouter();

  function create() {
    if (!a || !b) {
      toast.error("Pick both teams.");
      return;
    }
    run(() => createFriendlyAction({ teamAId: a, teamBId: b, rules: defaultMatchRules(overs, players) }), {
      success: "Match created",
      onOk: ({ id }) => router.push(`/admin/matches/${id}/score`),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <h2 className="mb-3 text-lg font-semibold">Team 1</h2>
        <TeamPicker label="Team 1" mode="one" teams={teams} selected={a ? [a] : []} onToggle={setA} disabled={b ? { [b]: "Team 2" } : {}} />
      </Card>
      <Card className="p-4">
        <h2 className="mb-3 text-lg font-semibold">Team 2</h2>
        <TeamPicker label="Team 2" mode="one" teams={teams} selected={b ? [b] : []} onToggle={setB} disabled={a ? { [a]: "Team 1" } : {}} />
      </Card>
      <Card className="grid grid-cols-1 gap-5 p-4 min-[400px]:grid-cols-2">
        <Stepper label="Overs per innings" value={overs} min={1} max={50} onChange={setOvers} />
        <Stepper label="Players per side" value={players} min={2} max={15} onChange={setPlayers} />
      </Card>
      <StickyAction>
        <Button size="lg" onClick={create} disabled={pending || !a || !b}>
          <Swords className="size-5" />
          {pending ? "Creating…" : "Create and score"}
        </Button>
      </StickyAction>
    </div>
  );
}
