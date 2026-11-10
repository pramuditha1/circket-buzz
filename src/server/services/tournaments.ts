import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db, type Executor } from "@/db";
import {
  divisionTeams,
  divisions,
  matches,
  teams,
  tournaments,
  type DivisionRow,
  type MatchRow,
  type TournamentRow,
} from "@/db/schema";
import { classificationLabel } from "@/domain/classification";
import { DEFAULT_POINTS, defaultMaxOversPerBowler } from "@/domain/defaults";
import { normalizeBoard } from "@/domain/draw-board";
import { compileDraw, reconcileCanvas, type CompiledDraw, type DrawCanvas } from "@/domain/draw-canvas";
import { pointsTable, type TableRow } from "@/domain/stats";
import type { AgeGroupKey, MatchRules, PointsRules, TeamCategory } from "@/domain/types";
import { assert, UserError } from "./errors";
import { cleanName } from "./players";
import { loadMatchData } from "./stats";

export interface DivisionInput {
  name?: string;
  category: TeamCategory;
  ageGroup: AgeGroupKey;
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
    if (new Set(d.teamIds).size < 2) throw new UserError(`${d.name ?? classificationLabel(d.category, d.ageGroup)}: a division needs at least 2 teams.`);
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

/** Save the canvas as a draft (draft divisions only: a published draw changes only by publishing). */
export async function saveDrawDraft(divisionId: string, canvas: DrawCanvas): Promise<void> {
  await db.transaction(async (tx) => {
    const [div] = await tx.select().from(divisions).where(eq(divisions.id, divisionId)).for("update");
    assert(div, "Division not found.");
    assert(div.status === "draft", "This draw is published. Publish your changes to update it.");
    const dts = await tx.select({ teamId: divisionTeams.teamId }).from(divisionTeams).where(eq(divisionTeams.divisionId, divisionId));
    await tx
      .update(divisions)
      .set({ drawCanvas: reconcileCanvas(canvas, dts.map((d) => d.teamId)) })
      .where(eq(divisions.id, divisionId));
  });
}

/**
 * Publish the draw the user built: validate the canvas, then replace the
 * division's fixtures with the compiled ones. Allowed until a match starts.
 */
export async function publishDraw(divisionId: string, canvas: DrawCanvas): Promise<CompiledDraw> {
  return db.transaction(async (tx) => {
    const [div] = await tx.select().from(divisions).where(eq(divisions.id, divisionId)).for("update");
    assert(div, "Division not found.");
    assert(!(await divisionStarted(divisionId, tx)), "Matches have started: the draw is locked.");
    const dts = await tx.select().from(divisionTeams).where(eq(divisionTeams.divisionId, divisionId)).orderBy(asc(divisionTeams.seed));
    const teamIds = dts.map((d) => d.teamId);
    const clean = normalizeBoard(reconcileCanvas(canvas, teamIds));
    // Match boxes become matches with the same id, so ids must be real UUIDs.
    for (const n of clean.nodes) if (n.type === "match") assert(UUID.test(n.id), "The draw has an invalid match box. Delete it and add it again.");

    const result = compileDraw(clean, { teamIds, newId: randomUUID });
    const firstError = result.issues.find((i) => i.level === "error");
    if (firstError) throw new UserError(firstError.message);

    await tx.delete(matches).where(eq(matches.divisionId, divisionId));
    const groupOf = new Map<string, string>();
    if (result.format !== "league") for (const g of result.groups) for (const id of g.teamIds) groupOf.set(id, g.name);
    for (const teamId of teamIds) {
      await tx
        .update(divisionTeams)
        .set({ groupName: groupOf.get(teamId) ?? null })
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
    await tx
      .update(divisions)
      .set({
        drawCanvas: clean,
        format: result.format,
        doubleRoundRobin: clean.doubleRoundRobin,
        groupCount: result.groupCount,
        qualifiersPerGroup: result.qualifiersPerGroup,
        status: "drawn",
      })
      .where(eq(divisions.id, divisionId));
    return result;
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Unpublish: remove the fixtures but keep the canvas so the user can keep editing. */
export async function clearDraw(divisionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    assert(!(await divisionStarted(divisionId, tx)), "Matches have started: the draw is locked.");
    await tx.delete(matches).where(eq(matches.divisionId, divisionId));
    await tx.update(divisionTeams).set({ groupName: null }).where(eq(divisionTeams.divisionId, divisionId));
    await tx.update(divisions).set({ status: "draft" }).where(eq(divisions.id, divisionId));
  });
}

/** The division name and classification for a set of teams: theirs if they share one, otherwise "All teams" (open). */
export function combinedClassification(teams: { category: TeamCategory; ageGroup: AgeGroupKey }[]): { name: string; category: TeamCategory; ageGroup: AgeGroupKey } {
  const cats = new Set(teams.map((t) => t.category));
  const ages = new Set(teams.map((t) => t.ageGroup));
  if (cats.size === 1 && ages.size === 1) {
    const [category] = cats;
    const [ageGroup] = ages;
    return { name: classificationLabel(category, ageGroup), category, ageGroup };
  }
  return { name: "All teams", category: "open", ageGroup: "open" };
}

/**
 * Merge every division of a tournament into one, so all teams share one draw.
 * Allowed until a match starts; published fixtures and drawn canvases are dropped.
 */
export async function combineDivisions(tournamentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const divs = await tx.select().from(divisions).where(eq(divisions.tournamentId, tournamentId)).orderBy(asc(divisions.position)).for("update");
    assert(divs.length > 0, "Tournament not found.");
    if (divs.length === 1) return;
    for (const d of divs) assert(!(await divisionStarted(d.id, tx)), "Matches have started: the divisions can't be combined.");
    const ids = divs.map((d) => d.id);
    const dts = await tx.select().from(divisionTeams).where(inArray(divisionTeams.divisionId, ids)).orderBy(asc(divisionTeams.seed));
    const order = new Map(ids.map((id, i) => [id, i]));
    const teamIds = [...new Set(dts.sort((a, b) => order.get(a.divisionId)! - order.get(b.divisionId)! || a.seed - b.seed).map((d) => d.teamId))];
    const ts = await tx.select({ category: teams.category, ageGroup: teams.ageGroup }).from(teams).where(inArray(teams.id, teamIds));
    const keep = divs[0];
    await tx.delete(matches).where(inArray(matches.divisionId, ids));
    await tx.delete(divisionTeams).where(inArray(divisionTeams.divisionId, ids));
    await tx.delete(divisions).where(inArray(divisions.id, ids.slice(1)));
    await tx.insert(divisionTeams).values(teamIds.map((teamId, seed) => ({ divisionId: keep.id, teamId, seed })));
    await tx
      .update(divisions)
      .set({ ...combinedClassification(ts), drawCanvas: null, status: "draft", format: "knockout", groupCount: 0, qualifiersPerGroup: 0 })
      .where(eq(divisions.id, keep.id));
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
