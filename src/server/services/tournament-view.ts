import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { matches } from "@/db/schema";
import { eligibilityIssues, todayIso } from "@/domain/classification";
import { describeSource } from "@/domain/draw";
import type { DivisionData, TeamInfo, TournamentData } from "@/features/tournaments/tournament-view";
import { decorateMatches } from "./matches";
import { getLeaderboards } from "./stats";
import { getTeamsByIds } from "./teams";
import { divisionTables, getTournamentDetail } from "./tournaments";
import { players } from "@/db/schema";

/** Everything the tournament page needs, in plain serialisable objects. */
export async function loadTournamentView(id: string): Promise<TournamentData | null> {
  const detail = await getTournamentDetail(id);
  if (!detail) return null;
  const { tournament, divisions, matches: ms } = detail;
  const cutoff = tournament.ageCutoffDate ?? tournament.startDate ?? todayIso();

  const teamIds = [...new Set(divisions.flatMap((d) => d.teams.map((t) => t.teamId)))];
  const teams = await getTeamsByIds(teamIds);
  const squadIds = [...new Set(teams.flatMap((t) => t.playerIds))];
  const ps = squadIds.length
    ? await db.select({ id: players.id, gender: players.gender, dateOfBirth: players.dateOfBirth }).from(players).where(inArray(players.id, squadIds))
    : [];
  const pById = new Map(ps.map((p) => [p.id, p]));

  // Eligibility is judged against the team's own classification, on the tournament's cut-off date.
  const teamInfo: Record<string, TeamInfo> = {};
  for (const t of teams) {
    let ineligible = 0;
    let unknown = 0;
    for (const pid of t.playerIds) {
      const p = pById.get(pid);
      if (!p) continue;
      const issues = eligibilityIssues(p, t, cutoff);
      if (issues.some((i) => i.severity === "error")) ineligible++;
      else if (issues.length) unknown++;
    }
    teamInfo[t.id] = {
      id: t.id,
      name: t.name,
      shortName: t.shortName,
      colour: t.colour,
      icon: t.icon,
      playerCount: t.playerIds.length,
      ineligible,
      unknown,
    };
  }

  const decorated = await decorateMatches(ms);
  const labelOf = new Map(ms.map((m) => [m.id, m.label ?? "match"]));

  const divisionData: DivisionData[] = [];
  for (const d of divisions) {
    const dm = decorated.filter((m) => m.divisionId === d.id);
    const raw = ms.filter((m) => m.divisionId === d.id);
    const tables = await divisionTables(d.id);
    divisionData.push({
      id: d.id,
      name: d.name,
      category: d.category,
      ageGroup: d.ageGroup,
      format: d.format,
      doubleRoundRobin: d.doubleRoundRobin,
      groupCount: d.groupCount,
      qualifiersPerGroup: d.qualifiersPerGroup,
      status: d.status,
      teams: d.teams.map((x) => ({ teamId: x.teamId, groupName: x.groupName })),
      matches: dm,
      slotLabels: Object.fromEntries(
        raw.map((m) => [
          m.id,
          { a: describeSource(m.teamASource, (mid) => labelOf.get(mid)), b: describeSource(m.teamBSource, (mid) => labelOf.get(mid)) },
        ]),
      ),
      tables: tables.tables,
      started: raw.some((m) => m.status !== "scheduled"),
      canvas: d.drawCanvas ?? null,
      stats: await getLeaderboards({ divisionId: d.id }, 5).then(({ boards, players: pl, playerTeam, matchCount }) => ({ boards, players: pl, playerTeam, matchCount })),
    });
  }

  return {
    id: tournament.id,
    name: tournament.name,
    venue: tournament.venue,
    startDate: tournament.startDate,
    ageCutoffDate: tournament.ageCutoffDate,
    status: tournament.status,
    oversPerInnings: tournament.defaultRules.oversPerInnings,
    playersPerSide: tournament.defaultRules.playersPerSide,
    divisions: divisionData,
    teams: teamInfo,
  };
}

/** Whether any match in the tournament has started (used to lock editing). */
export async function tournamentStarted(id: string): Promise<boolean> {
  const rows = await db
    .select({ id: matches.id })
    .from(matches)
    .where(and(eq(matches.tournamentId, id), inArray(matches.status, ["live", "innings-break", "completed"])))
    .limit(1);
  return rows.length > 0;
}
