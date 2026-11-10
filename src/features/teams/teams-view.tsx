"use client";

import { Crown, Plus, Shield, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ClassificationPill } from "@/components/pickers";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { classificationKey, classificationLabel, groupByClassification } from "@/domain/classification";
import { FilterChip } from "@/features/players/players-view";
import { TeamDesignModal, type TeamDesign } from "@/features/teams/team-design-modal";
import { call } from "@/lib/act";
import { TEAM_COLOURS, teamColour } from "@/lib/palette";
import { TEAM_ICON_KEYS } from "@/lib/team-icon-keys";
import { plural } from "@/lib/utils";
import { createTeamAction } from "@/server/actions";
import type { TeamWithSquad } from "@/server/services/teams";

export function TeamsView({ teams, captainNames }: { teams: TeamWithSquad[]; captainNames: Record<string, string> }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const creating = open || params.get("new") === "1";

  function setCreating(o: boolean) {
    setOpen(o);
    if (!o && params.get("new")) router.replace(pathname);
  }

  const buckets = useMemo(() => groupByClassification(teams), [teams]);
  const visible = filter === "all" ? teams : teams.filter((t) => classificationKey(t.category, t.ageGroup) === filter);
  const n = teams.length;
  const initial: TeamDesign = {
    name: "",
    shortName: "",
    colour: TEAM_COLOURS[n % TEAM_COLOURS.length].key,
    icon: TEAM_ICON_KEYS[n % TEAM_ICON_KEYS.length],
    category: "open",
    ageGroup: "open",
  };

  async function create(d: TeamDesign) {
    const t = await call(createTeamAction(d), { success: (x) => `${x.name} created`, description: "Now add players to the squad." });
    if (t) router.push(`/teams/${t.id}`);
  }

  return (
    <>
      <PageHeader
        icon={<Shield />}
        title="Teams"
        subtitle={plural(teams.length, "team")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-5" /> New team
          </Button>
        }
      />

      {buckets.length > 1 && (
        <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter by classification">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")}>
            All
          </FilterChip>
          {buckets.map((b) => (
            <FilterChip key={b.key} active={filter === b.key} onClick={() => setFilter(b.key)}>
              {classificationLabel(b.category, b.ageGroup)} ({b.teamIds.length})
            </FilterChip>
          ))}
        </div>
      )}

      {teams.length === 0 ? (
        <EmptyState
          icon={<Shield />}
          title="No teams yet"
          description="Create a team in seconds: name it, choose the age group and category, then pick a colour and badge."
          action={
            <Button size="lg" onClick={() => setCreating(true)}>
              <Plus className="size-5" /> Create your first team
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((team) => {
            const c = teamColour(team.colour);
            return (
              <li key={team.id}>
                <Link
                  href={`/teams/${team.id}`}
                  className="group block overflow-hidden rounded-3xl border border-border bg-surface shadow-card transition hover:-translate-y-0.5"
                >
                  <div className="h-16" style={{ background: `linear-gradient(120deg, ${c.bg}, ${c.bg}99)` }} />
                  <div className="-mt-10 px-5 pb-5">
                    <TeamBadge colour={team.colour} icon={team.icon} size="lg" className="ring-4 ring-surface" />
                    <div className="mt-3 flex items-baseline justify-between gap-2">
                      <h2 className="truncate text-lg font-bold group-hover:underline">{team.name}</h2>
                      <span className="font-mono text-sm font-semibold tracking-widest text-muted-foreground">{team.shortName}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
                      <ClassificationPill category={team.category} ageGroupKey={team.ageGroup} />
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="size-4" /> {plural(team.playerIds.length, "player")}
                      </span>
                      {team.captainId && captainNames[team.captainId] && (
                        <span className="inline-flex items-center gap-1.5">
                          <Crown className="size-4 text-amber-500" /> {captainNames[team.captainId]}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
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
