import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db, type Executor } from "@/db";
import {
  divisionTeams,
  divisions,
  matches,
  tournaments,
  type DivisionRow,
  type MatchRow,
  type TournamentRow,
} from "@/db/schema";
import { classificationLabel } from "@/domain/classification";
import { DEFAULT_POINTS, defaultMaxOversPerBowler } from "@/domain/defaults";
import { makeDraw, shuffle, validateDraw, type DrawResult } from "@/domain/draw";
import { pointsTable, type TableRow } from "@/domain/stats";
import type { AgeGroupKey, MatchRules, PointsRules, TeamCategory, TournamentFormat } from "@/domain/types";
import { assert, UserError } from "./errors";
import { cleanName } from "./players";
import { loadMatchData } from "./stats";

export interface DivisionInput {
  name?: string;
  category: TeamCategory;
  ageGroup: AgeGroupKey;
  format: TournamentFormat;
  doubleRoundRobin?: boolean;
  groupCount?: number;
  qualifiersPerGroup?: number;
  teamIds: string[];
}

export interface NewTournament {
  name: string;
  venue?: string | null;
  startDate?: string | null;
  ageCutoffDate?: string | null;
  rules: MatchRules;
  points?: PointsRules;
  divisions: DivisionInput[];
}

export type DivisionWithTeams = DivisionRow & { teams: { teamId: string; seed: number; groupName: string | null }[] };

export interface TournamentDetail {
  tournament: TournamentRow;
  divisions: DivisionWithTeams[];
  matches: MatchRow[];
}

export function normalizeRules(r: MatchRules): MatchRules {
  const overs = Math.min(50, Math.max(1, Math.round(r.oversPerInnings)));
  return {
    oversPerInnings: overs,
    playersPerSide: Math.min(11, Math.max(2, Math.round(r.playersPerSide))),
    maxOversPerBowler: Math.min(overs, Math.max(1, Math.round(r.maxOversPerBowler || defaultMaxOversPerBowler(overs)))),
    wideRuns: Math.max(0, r.wideRuns ?? 1),
    noBallRuns: Math.max(0, r.noBallRuns ?? 1),
    freeHit: !!r.freeHit,
    lastManStands: !!r.lastManStands,
  };
}

export async function createTournament(input: NewTournament): Promise<TournamentRow> {
  const name = cleanName(input.name);
  assert(name, "Tournament name is required.");
  const divs = input.divisions.filter((d) => d.teamIds.length > 0);
  assert(divs.length > 0, "Pick at least two teams.");
  for (const d of divs) {
    const err = validateDraw(d.teamIds.length, d);
    if (err) throw new UserError(`${d.name ?? classificationLabel(d.category, d.ageGroup)}: ${err}`);
  }
  const rules = normalizeRules(input.rules);
  return db.transaction(async (tx) => {
    const [t] = await tx
      .insert(tournaments)
      .values({
        name,
        venue: input.venue || null,
        startDate: input.startDate || null,
        ageCutoffDate: input.ageCutoffDate || input.startDate || null,
        defaultRules: rules,
        points: input.points ?? DEFAULT_POINTS,
      })
      .returning();
    for (const [i, d] of divs.entries()) {
      const [div] = await tx
        .insert(divisions)
        .values({
          tournamentId: t.id,
          name: d.name || classificationLabel(d.category, d.ageGroup),
          category: d.category,
          ageGroup: d.ageGroup,
          format: d.format,
          doubleRoundRobin: !!d.doubleRoundRobin,
          groupCount: d.groupCount ?? 2,
          qualifiersPerGroup: d.qualifiersPerGroup ?? 2,
          rules,
          position: i,
        })
        .returning();
      await tx.insert(divisionTeams).values(d.teamIds.map((teamId, seed) => ({ divisionId: div.id, teamId, seed })));
    }
    return t;
  });
}

export async function listTournaments() {
  const ts = await db.select().from(tournaments).orderBy(desc(tournaments.createdAt));
  if (ts.length === 0) return [];
  const ids = ts.map((t) => t.id);
  const divs = await db.select().from(divisions).where(inArray(divisions.tournamentId, ids)).orderBy(asc(divisions.position));
  const dts = divs.length
    ? await db.select().from(divisionTeams).where(inArray(divisionTeams.divisionId, divs.map((d) => d.id)))
    : [];
  const ms = await db
    .select({ tournamentId: matches.tournamentId, status: matches.status })
    .from(matches)
    .where(inArray(matches.tournamentId, ids));
  return ts.map((t) => {
    const myDivs = divs.filter((d) => d.tournamentId === t.id);
    const myMatches = ms.filter((m) => m.tournamentId === t.id);
    return {
      ...t,
      divisions: myDivs.map((d) => ({ id: d.id, name: d.name, status: d.status, format: d.format })),
      teamCount: new Set(dts.filter((x) => myDivs.some((d) => d.id === x.divisionId)).map((x) => x.teamId)).size,
      matchCount: myMatches.length,
      completedCount: myMatches.filter((m) => m.status === "completed" || m.status === "abandoned").length,
      liveCount: myMatches.filter((m) => m.status === "live" || m.status === "innings-break").length,
    };
  });
}

export async function getTournamentDetail(id: string): Promise<TournamentDetail | null> {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
  if (!t) return null;
  const divs = await db.select().from(divisions).where(eq(divisions.tournamentId, id)).orderBy(asc(divisions.position));
  const dts = divs.length
    ? await db
        .select()
        .from(divisionTeams)
        .where(inArray(divisionTeams.divisionId, divs.map((d) => d.id)))
        .orderBy(asc(divisionTeams.seed))
    : [];
  const ms = await db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, id))
    .orderBy(asc(matches.round), asc(matches.matchNo));
  return {
    tournament: t,
    divisions: divs.map((d) => ({
      ...d,
      teams: dts.filter((x) => x.divisionId === d.id).map((x) => ({ teamId: x.teamId, seed: x.seed, groupName: x.groupName })),
    })),
    matches: ms,
  };
}

export async function deleteTournament(id: string): Promise<void> {
  await db.delete(tournaments).where(eq(tournaments.id, id));
}

async function divisionStarted(divisionId: string, ex: Executor = db): Promise<boolean> {
  const [m] = await ex
    .select({ id: matches.id })
    .from(matches)
    .where(and(eq(matches.divisionId, divisionId), ne(matches.status, "scheduled")))
    .limit(1);
  return !!m;
}

export interface DivisionSettings {
  format?: TournamentFormat;
  doubleRoundRobin?: boolean;
  groupCount?: number;
  qualifiersPerGroup?: number;
  rules?: MatchRules;
}

export async function updateDivisionSettings(divisionId: string, patch: DivisionSettings): Promise<void> {
  assert(!(await divisionStarted(divisionId)), "Matches have started: the format can't be changed now.");
  const next: Partial<typeof divisions.$inferInsert> = { ...patch };
  if (patch.rules) next.rules = normalizeRules(patch.rules);
  await db.update(divisions).set(next).where(eq(divisions.id, divisionId));
}

/**
 * Make (or remake) a division's draw. `random` shuffles the teams first;
 * otherwise the given order is used as the seeding (seed 1 first).
 */
export async function drawDivision(
  divisionId: string,
  opts: { random: boolean; order?: string[]; rng?: () => number },
): Promise<DrawResult> {
  return db.transaction(async (tx) => {
    const [div] = await tx.select().from(divisions).where(eq(divisions.id, divisionId)).for("update");
    assert(div, "Division not found.");
    assert(!(await divisionStarted(divisionId, tx)), "Matches have started: the draw is locked.");
    const dts = await tx.select().from(divisionTeams).where(eq(divisionTeams.divisionId, divisionId)).orderBy(asc(divisionTeams.seed));
    let order = dts.map((d) => d.teamId);
    if (opts.order) {
      assert(
        opts.order.length === order.length && opts.order.every((id) => order.includes(id)),
        "The seeding list doesn't match the division's teams.",
      );
      order = opts.order;
    }
    if (opts.random) order = shuffle(order, opts.rng);

    const result = makeDraw(order, {
      format: div.format,
      doubleRoundRobin: div.doubleRoundRobin,
      groupCount: div.groupCount,
      qualifiersPerGroup: div.qualifiersPerGroup,
      newId: randomUUID,
    });

    await tx.delete(matches).where(eq(matches.divisionId, divisionId));
    const groupOf = new Map<string, string>();
    for (const g of result.groups) for (const id of g.teamIds) groupOf.set(id, g.name);
    for (const [seed, teamId] of order.entries()) {
      await tx
        .update(divisionTeams)
        .set({ seed, groupName: groupOf.get(teamId) ?? null })
        .where(and(eq(divisionTeams.divisionId, divisionId), eq(divisionTeams.teamId, teamId)));
    }
    if (result.fixtures.length) {
      await tx.insert(matches).values(
        result.fixtures.map((f) => ({
          id: f.id,
          tournamentId: div.tournamentId,
          divisionId,
          stage: f.stage,
          round: f.round,
          matchNo: f.matchNo,
          label: f.label,
          groupName: f.groupName ?? null,
          teamAId: f.teamAId,
          teamBId: f.teamBId,
          teamASource: f.teamASource ?? null,
          teamBSource: f.teamBSource ?? null,
          rules: div.rules,
        })),
      );
    }
    await tx.update(divisions).set({ status: "drawn" }).where(eq(divisions.id, divisionId));
    return result;
  });
}

export async function clearDraw(divisionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    assert(!(await divisionStarted(divisionId, tx)), "Matches have started: the draw is locked.");
    await tx.delete(matches).where(eq(matches.divisionId, divisionId));
    await tx.update(divisionTeams).set({ groupName: null }).where(eq(divisionTeams.divisionId, divisionId));
    await tx.update(divisions).set({ status: "draft" }).where(eq(divisions.id, divisionId));
  });
}

// ─── Tables & progression ───────────────────────────────────────────────────

export interface DivisionTables {
  /** One table per group (or a single table named "" for a league). */
  tables: { groupName: string; rows: TableRow[]; complete: boolean }[];
}

export async function divisionTables(divisionId: string, ex: Executor = db): Promise<DivisionTables> {
  const [div] = await ex.select().from(divisions).where(eq(divisions.id, divisionId));
  if (!div || div.format === "knockout") return { tables: [] };
  const [t] = await ex.select().from(tournaments).where(eq(tournaments.id, div.tournamentId));
  const dts = await ex.select().from(divisionTeams).where(eq(divisionTeams.divisionId, divisionId)).orderBy(asc(divisionTeams.seed));
  const all = await ex.select().from(matches).where(eq(matches.divisionId, divisionId));
  const stage = div.format === "league" ? "league" : "group";
  const data = await loadMatchData({ divisionId }, ex);
  const groupNames = div.format === "league" ? [""] : [...new Set(dts.map((d) => d.groupName ?? ""))].sort();
  return {
    tables: groupNames.map((g) => {
      const teamIds = dts.filter((d) => div.format === "league" || (d.groupName ?? "") === g).map((d) => d.teamId);
      const groupMatches = all.filter((m) => m.stage === stage && (div.format === "league" || (m.groupName ?? "") === g));
      const ids = new Set(groupMatches.map((m) => m.id));
      return {
        groupName: g,
        rows: pointsTable(teamIds, data.filter((d) => ids.has(d.id)), t?.points ?? DEFAULT_POINTS),
        complete: groupMatches.length > 0 && groupMatches.every((m) => m.status === "completed" || m.status === "abandoned"),
      };
    }),
  };
}

/**
 * Fill knockout slots whose source is now known (winner of a finished match,
 * or a final group position), and roll division/tournament status forward.
 */
export async function progressDivision(divisionId: string, ex: Executor = db): Promise<void> {
  const ms = await ex.select().from(matches).where(eq(matches.divisionId, divisionId));
  const byId = new Map(ms.map((m) => [m.id, m]));
  let tables: DivisionTables | null = null;

  const resolve = async (src: MatchRow["teamASource"]): Promise<string | null> => {
    if (!src) return null;
    if (src.kind === "match") {
      const m = byId.get(src.matchId);
      if (!m || m.status !== "completed" || !m.result?.winnerTeamId) return null;
      const winner = m.result.winnerTeamId;
      return src.outcome === "winner" ? winner : winner === m.teamAId ? m.teamBId : m.teamAId;
    }
    tables ??= await divisionTables(divisionId, ex);
    const table = tables.tables.find((t) => t.groupName === src.group);
    if (!table?.complete) return null;
    return table.rows[src.position - 1]?.teamId ?? null;
  };

  for (const m of ms) {
    if (m.status !== "scheduled") continue;
    const patch: Partial<MatchRow> = {};
    if (!m.teamAId && m.teamASource) {
      const id = await resolve(m.teamASource);
      if (id) patch.teamAId = id;
    }
    if (!m.teamBId && m.teamBSource) {
      const id = await resolve(m.teamBSource);
      if (id) patch.teamBId = id;
    }
    if (Object.keys(patch).length) await ex.update(matches).set(patch).where(eq(matches.id, m.id));
  }

  const fresh = await ex.select({ status: matches.status }).from(matches).where(eq(matches.divisionId, divisionId));
  const done = fresh.length > 0 && fresh.every((m) => m.status === "completed" || m.status === "abandoned");
  const [div] = await ex.select().from(divisions).where(eq(divisions.id, divisionId));
  if (!div) return;
  if (done && div.status !== "completed") await ex.update(divisions).set({ status: "completed" }).where(eq(divisions.id, divisionId));
  const sibs = await ex.select({ status: divisions.status }).from(divisions).where(eq(divisions.tournamentId, div.tournamentId));
  if (sibs.every((d) => d.status === "completed"))
    await ex.update(tournaments).set({ status: "completed" }).where(eq(tournaments.id, div.tournamentId));
}

export async function markTournamentLive(tournamentId: string, ex: Executor = db): Promise<void> {
  await ex
    .update(tournaments)
    .set({ status: "live" })
    .where(and(eq(tournaments.id, tournamentId), eq(tournaments.status, "draft")));
}
