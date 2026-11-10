"use client";

import { Crown, Plus, Shield, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { usePlayers, useTeams } from "@/data/hooks";
import { createTeam } from "@/data/repositories/teams";
import type { Player, Team } from "@/domain/types";
import { TeamDesignModal, type TeamDesign } from "@/features/teams/team-design-modal";
import { TEAM_COLOURS, teamColour } from "@/lib/palette";
import { TEAM_ICON_KEYS } from "@/lib/team-icon-keys";
import { plural } from "@/lib/utils";

export function TeamsView() {
  const teams = useTeams();
  const players = usePlayers(true);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  // `?new=1` (from the home page) opens the new-team sheet straight away.
  const creating = open || params.get("new") === "1";

  function setCreating(o: boolean) {
    setOpen(o);
    if (!o && params.get("new")) router.replace(pathname);
  }

  const n = teams?.length ?? 0;
  const initial: TeamDesign = {
    name: "",
    shortName: "",
    colour: TEAM_COLOURS[n % TEAM_COLOURS.length].key,
    icon: TEAM_ICON_KEYS[n % TEAM_ICON_KEYS.length],
  };

  async function create(d: TeamDesign) {
    try {
      const team = await createTeam(d);
      toast.success(`${team.name} created`, { description: "Now add some players to the squad." });
      router.push(`/teams/edit?id=${team.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const playerById = new Map((players ?? []).map((p) => [p.id, p]));

  return (
    <>
      <PageHeader
        icon={<Shield />}
        title="Teams"
        subtitle={teams ? plural(teams.length, "team") : "Loading…"}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-5" /> New team
          </Button>
        }
      />

      {!teams ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : teams.length === 0 ? (
        <EmptyState
          icon={<Shield />}
          title="No teams yet"
          description="Create a team in seconds: give it a name, then pick a colour and a badge."
          action={
            <Button size="lg" onClick={() => setCreating(true)}>
              <Plus className="size-5" /> Create your first team
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((t) => (
            <TeamCard key={t.id} team={t} captain={t.captainId ? playerById.get(t.captainId) : undefined} />
          ))}
          <li>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-border text-muted-foreground transition hover:border-primary hover:text-primary"
            >
              <Plus className="size-8" />
              <span className="font-semibold">New team</span>
            </button>
          </li>
        </ul>
      )}

      <TeamDesignModal open={creating} onOpenChange={setCreating} initial={initial} mode="create" onSave={create} />
    </>
  );
}

function TeamCard({ team, captain }: { team: Team; captain?: Player }) {
  const c = teamColour(team.colour);
  return (
    <li>
      <Link
        href={`/teams/edit?id=${team.id}`}
        className="group block overflow-hidden rounded-3xl border border-border bg-surface shadow-card transition hover:-translate-y-0.5"
      >
        <div className="h-16" style={{ background: `linear-gradient(120deg, ${c.bg}, ${c.bg}99)` }} />
        <div className="-mt-10 px-5 pb-5">
          <TeamBadge colour={team.colour} icon={team.icon} size="lg" className="ring-4 ring-surface" />
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <h2 className="truncate text-lg font-bold group-hover:underline">{team.name}</h2>
            <span className="font-mono text-sm font-semibold tracking-widest text-muted-foreground">{team.shortName}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-4" /> {plural(team.playerIds.length, "player")}
            </span>
            {captain && (
              <span className="inline-flex items-center gap-1.5">
                <Crown className="size-4 text-amber-500" /> {captain.name}
              </span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}
