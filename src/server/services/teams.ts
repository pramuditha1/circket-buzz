import { and, asc, count, eq, inArray, max, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { divisionTeams, matches, players, teamPlayers, teams, type PlayerRow, type TeamRow } from "@/db/schema";
import { eligibilityIssues, todayIso, type EligibilityIssue } from "@/domain/classification";
import { suggestShortName } from "@/domain/defaults";
import type { AgeGroupKey, Gender, PlayerRole, TeamCategory } from "@/domain/types";
import { TEAM_COLOURS } from "@/lib/palette";
import { TEAM_ICON_KEYS } from "@/lib/team-icon-keys";
import { assert, UserError } from "./errors";
import { cleanName, createPlayers } from "./players";

export type TeamWithSquad = TeamRow & { playerIds: string[] };

export interface NewTeam {
  name: string;
  shortName?: string;
  colour?: string;
  icon?: string;
  category?: TeamCategory;
  ageGroup?: AgeGroupKey;
}

export type TeamPatch = Partial<NewTeam & { archived: boolean }>;

async function attachSquads(rows: TeamRow[]): Promise<TeamWithSquad[]> {
  if (rows.length === 0) return [];
  const squad = await db
    .select({ teamId: teamPlayers.teamId, playerId: teamPlayers.playerId })
    .from(teamPlayers)
    .where(inArray(teamPlayers.teamId, rows.map((r) => r.id)))
    .orderBy(asc(teamPlayers.position), asc(teamPlayers.createdAt));
  const byTeam = new Map<string, string[]>();
  for (const s of squad) byTeam.set(s.teamId, [...(byTeam.get(s.teamId) ?? []), s.playerId]);
  return rows.map((r) => ({ ...r, playerIds: byTeam.get(r.id) ?? [] }));
}

export async function listTeams(opts: { includeArchived?: boolean } = {}): Promise<TeamWithSquad[]> {
  const rows = await db
    .select()
    .from(teams)
    .where(opts.includeArchived ? undefined : eq(teams.archived, false))
    .orderBy(asc(teams.name));
  return attachSquads(rows);
}

export async function getTeam(id: string): Promise<TeamWithSquad | null> {
  const [t] = await db.select().from(teams).where(eq(teams.id, id));
  return t ? (await attachSquads([t]))[0] : null;
}

export async function getTeamsByIds(ids: string[]): Promise<TeamWithSquad[]> {
  if (ids.length === 0) return [];
  return attachSquads(await db.select().from(teams).where(inArray(teams.id, ids)));
}

export async function createTeam(input: NewTeam): Promise<TeamRow> {
  const name = cleanName(input.name);
  assert(name, "Team name is required.");
  const [{ n }] = await db.select({ n: count() }).from(teams);
  const [t] = await db
    .insert(teams)
    .values({
      name,
      shortName: (input.shortName || suggestShortName(name)).toUpperCase().slice(0, 4),
      colour: input.colour ?? TEAM_COLOURS[n % TEAM_COLOURS.length].key,
      icon: input.icon ?? TEAM_ICON_KEYS[n % TEAM_ICON_KEYS.length],
      category: input.category ?? "open",
      ageGroup: input.ageGroup ?? "open",
    })
    .returning();
  return t;
}

export async function updateTeam(id: string, patch: TeamPatch): Promise<void> {
  const next: Partial<typeof teams.$inferInsert> = { ...patch };
  if (patch.name !== undefined) {
    next.name = cleanName(patch.name);
    assert(next.name, "Team name is required.");
  }
  if (patch.shortName !== undefined) next.shortName = patch.shortName.toUpperCase().slice(0, 4);
  await db.update(teams).set(next).where(eq(teams.id, id));
}

async function nextPosition(teamId: string): Promise<number> {
  const [{ m }] = await db.select({ m: max(teamPlayers.position) }).from(teamPlayers).where(eq(teamPlayers.teamId, teamId));
  return (m ?? 0) + 1;
}

/** The team a player currently belongs to (a player can be in at most one), or null if they're free. */
export async function teamOfPlayer(playerId: string): Promise<{ teamId: string; teamName: string } | null> {
  const [row] = await db
    .select({ teamId: teams.id, teamName: teams.name })
    .from(teamPlayers)
    .innerJoin(teams, eq(teams.id, teamPlayers.teamId))
    .where(eq(teamPlayers.playerId, playerId));
  return row ?? null;
}

/**
 * Add a player to a squad. A player can only be in ONE team, so this refuses if they're already
 * in another team (remove them there first). Adding someone already in this squad is a no-op.
 */
export async function addToSquad(teamId: string, playerId: string): Promise<void> {
  const current = await teamOfPlayer(playerId);
  if (current?.teamId === teamId) return;
  if (current) {
    const [p] = await db.select({ name: players.name }).from(players).where(eq(players.id, playerId));
    throw new UserError(`${p?.name ?? "This player"} is already in ${current.teamName}. A player can only be in one team: remove them there first.`);
  }
  try {
    await db.insert(teamPlayers).values({ teamId, playerId, position: await nextPosition(teamId) });
  } catch (e) {
    // Lost a race with another request: the unique index caught it.
    if ((e as { code?: string }).code === "23505") throw new UserError("That player was just added to another team.");
    throw e;
  }
}

export async function removeFromSquad(teamId: string, playerId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(teamPlayers).where(and(eq(teamPlayers.teamId, teamId), eq(teamPlayers.playerId, playerId)));
    const [t] = await tx.select().from(teams).where(eq(teams.id, teamId));
    if (t && (t.captainId === playerId || t.keeperId === playerId)) {
      await tx
        .update(teams)
        .set({
          captainId: t.captainId === playerId ? null : t.captainId,
          keeperId: t.keeperId === playerId ? null : t.keeperId,
        })
        .where(eq(teams.id, teamId));
    }
  });
}

/** Tap again to clear. */
export async function toggleCaptain(teamId: string, playerId: string): Promise<void> {
  await db
    .update(teams)
    .set({ captainId: sql`case when ${teams.captainId} = ${playerId} then null else ${playerId}::uuid end` })
    .where(eq(teams.id, teamId));
}

export async function toggleKeeper(teamId: string, playerId: string): Promise<void> {
  await db
    .update(teams)
    .set({ keeperId: sql`case when ${teams.keeperId} = ${playerId} then null else ${playerId}::uuid end` })
    .where(eq(teams.id, teamId));
}

/** Default gender for new players typed into a team (a girls' team adds girls). */
export function defaultGenderFor(category: TeamCategory): Gender | null {
  return category === "female" ? "female" : category === "male" ? "male" : null;
}

export async function createPlayersInSquad(
  teamId: string,
  names: string[],
  opts: { role?: PlayerRole; gender?: Gender | null } = {},
): Promise<PlayerRow[]> {
  const [team] = await db.select().from(teams).where(eq(teams.id, teamId));
  assert(team, "Team not found.");
  const gender = opts.gender === undefined ? defaultGenderFor(team.category) : opts.gender;
  return db.transaction(async (tx) => {
    const created = await createPlayers(
      names.map((name) => ({ name, role: opts.role, gender })),
      tx,
    );
    const [{ m }] = await tx.select({ m: max(teamPlayers.position) }).from(teamPlayers).where(eq(teamPlayers.teamId, teamId));
    if (created.length)
      await tx.insert(teamPlayers).values(created.map((p, i) => ({ teamId, playerId: p.id, position: (m ?? 0) + i + 1 })));
    return created;
  });
}

export async function isTeamUsed(id: string): Promise<boolean> {
  const [inDivision] = await db.select({ one: sql<number>`1` }).from(divisionTeams).where(eq(divisionTeams.teamId, id)).limit(1);
  if (inDivision) return true;
  const [inMatch] = await db
    .select({ one: sql<number>`1` })
    .from(matches)
    .where(or(eq(matches.teamAId, id), eq(matches.teamBId, id)))
    .limit(1);
  return !!inMatch;
}

/** Teams in a tournament or match are archived; unused teams are deleted (players stay in the pool). */
export async function removeTeam(id: string): Promise<"deleted" | "archived"> {
  if (await isTeamUsed(id)) {
    await db.update(teams).set({ archived: true }).where(eq(teams.id, id));
    return "archived";
  }
  await db.delete(teams).where(eq(teams.id, id));
  return "deleted";
}

/** Eligibility issues for each squad player against the team's classification. */
export async function squadEligibility(team: TeamWithSquad, cutoffDate = todayIso()): Promise<Record<string, EligibilityIssue[]>> {
  if (team.playerIds.length === 0) return {};
  const rows = await db
    .select({ id: players.id, gender: players.gender, dateOfBirth: players.dateOfBirth })
    .from(players)
    .where(inArray(players.id, team.playerIds));
  const out: Record<string, EligibilityIssue[]> = {};
  for (const p of rows) {
    const issues = eligibilityIssues(p, team, cutoffDate);
    if (issues.length) out[p.id] = issues;
  }
  return out;
}
