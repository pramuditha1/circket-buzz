"use client";

import { Plus, Shield } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import type { Team } from "@/contracts/models";
import { plural } from "@/features/admin/ui/format";
import { List, RowLink, StickyAction } from "@/features/admin/ui/layout";
import { TeamLogo } from "@/features/admin/ui/team-logo";
import { TeamFormSheet } from "./team-form-sheet";

export function AdminTeamsList({ teams }: { teams: Team[] }) {
  const [adding, setAdding] = useState(false);
  const router = useRouter();

  return (
    <>
      {teams.length === 0 ? (
        <EmptyState
          icon={<Shield />}
          title="No teams yet"
          description="Add your first team, then type in its players."
          action={
            <Button size="lg" onClick={() => setAdding(true)}>
              <Plus className="size-5" />
              Add team
            </Button>
          }
        />
      ) : (
        <List>
          {teams.map((t) => (
            <li key={t.id}>
              <RowLink href={`/admin/teams/${t.id}`}>
                <TeamLogo team={t} size="md" />
                <div className="min-w-0">
                  <p className="truncate text-[17px] font-semibold">{t.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {t.shortName} · {plural(t.playerIds.length, "player")}
                  </p>
                </div>
              </RowLink>
            </li>
          ))}
        </List>
      )}
      {teams.length > 0 && (
        <StickyAction>
          <Button size="lg" onClick={() => setAdding(true)}>
            <Plus className="size-5" />
            Add team
          </Button>
        </StickyAction>
      )}
      <TeamFormSheet open={adding} onOpenChange={setAdding} onSaved={(t) => router.push(`/admin/teams/${t.id}`)} />
    </>
  );
}
