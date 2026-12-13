import type { GroupInput, Tournament, TournamentInput, TournamentListItem, TournamentPatch } from "@/contracts/models";
import { cols } from "@/db/collections";
import { newId } from "@/db/ids";
import type { TournamentDoc } from "@/db/types";
import { DEFAULT_POINTS, bowlingFeasibilityIssue, defaultMatchRules } from "@/domain/defaults";
import type { MatchRules, PointsRules } from "@/domain/types";
import type { AdminUser } from "@/server/auth-core";
import { forgetMatch } from "@/server/public/cache";
import { UserError, assert } from "./errors";
import { removeMatches } from "./match-removal";
import { toTournament } from "./mappers";
import { cleanName } from "./players";
import { syncTournamentSlots } from "./progression";

/** Fills missing fields with the defaults (6 overs, 8 a side, ceil(overs/5) per bowler, …). */
export function normalizeRules(rules: Partial<MatchRules> | null | undefined): MatchRules {
  const base = defaultMatchRules(rules?.oversPerInnings ?? 6, rules?.playersPerSide ?? 8);
  const out: MatchRules = { ...base, ...(rules ?? {}) } as MatchRules;
  if (out.retireAtRuns === undefined) out.retireAtRuns = null;
  return out;
}

function checkRules(rules: MatchRules) {
  const issue = bowlingFeasibilityIssue(rules);
  if (issue) throw new UserError(issue);
}

function normalizePoints(p: Partial<PointsRules> | null | undefined): PointsRules {
  return { ...DEFAULT_POINTS, ...(p ?? {}) };
}

function checkGroups(groups: GroupInput[], teamIds: string[]): { name: string; teamIds: string[] }[] {
  const inTournament = new Set(teamIds);
  const seenTeam = new Set<string>();
  const seenName = new Set<string>();
  return groups.map((g) => {
    const name = cleanName(g.name);
    assert(name, "Each group needs a name.");
    assert(!seenName.has(name.toLowerCase()), `There are two groups called ${name}.`);
    seenName.add(name.toLowerCase());
    const ids = [...new Set(g.teamIds)];
    for (const t of ids) {
      assert(inTournament.has(t), `Group ${name} has a team that is not in this tournament.`);
      assert(!seenTeam.has(t), "A team can be in only one group.");
      seenTeam.add(t);
    }
    return { name, teamIds: ids };
  });
}

async function checkTeams(teamIds: string[]): Promise<string[]> {
  const ids = [...new Set(teamIds)];
  if (!ids.length) return ids;
  const { teams } = await cols();
  const found = await teams.countDocuments({ _id: { $in: ids } });
  assert(found === ids.length, "One of the teams was not found.");
  return ids;
}

export async function createTournament(input: TournamentInput, by: AdminUser): Promise<{ id: string }> {
  const name = cleanName(input.name);
  assert(name, "Tournament name is required.");
  const rules = normalizeRules(input.rules);
  checkRules(rules);
  const teamIds = await checkTeams(input.teamIds);
  const groups = checkGroups(input.groups ?? [], teamIds);
  const now = new Date();
  const doc: TournamentDoc = {
    _id: newId(),
    name,
    venue: input.venue?.trim() || null,
    startDate: input.startDate || null,
    status: "draft",
    rules,
    points: normalizePoints(input.points),
    teamIds,
    groups,
    nextMatchNo: 1,
    createdBy: by.userId,
    createdAt: now,
    updatedAt: now,
  };
  const { tournaments } = await cols();
  await tournaments.insertOne(doc);
  return { id: doc._id };
}

async function mustGet(id: string): Promise<TournamentDoc> {
  const { tournaments } = await cols();
  const t = await tournaments.findOne({ _id: id });
  assert(t, "That tournament was not found.");
  return t;
}

export async function getTournament(id: string): Promise<Tournament | null> {
  const { tournaments } = await cols();
  const t = await tournaments.findOne({ _id: id });
  return t ? toTournament(t) : null;
}

export async function listTournaments(): Promise<TournamentListItem[]> {
  const { tournaments, matches } = await cols();
  const ts = await tournaments.find({}).sort({ createdAt: -1 }).toArray();
  const ms = await matches
    .find({ tournamentId: { $in: ts.map((t) => t._id) } }, { projection: { tournamentId: 1, status: 1 } })
    .toArray();
  const counts = new Map<string, { matchCount: number; liveCount: number }>();
  for (const m of ms) {
    const c = counts.get(m.tournamentId as string) ?? { matchCount: 0, liveCount: 0 };
    c.matchCount++;
    if (m.status === "live" || m.status === "innings-break") c.liveCount++;
    counts.set(m.tournamentId as string, c);
  }
  const order = { live: 0, draft: 1, completed: 2 } as const;
  return ts
    .map((t) => ({ ...toTournament(t), teamCount: t.teamIds.length, ...(counts.get(t._id) ?? { matchCount: 0, liveCount: 0 }) }))
    .sort((a, b) => order[a.status] - order[b.status] || (b.startDate ?? "").localeCompare(a.startDate ?? "") || a.name.localeCompare(b.name));
}

export async function updateTournament(id: string, patch: TournamentPatch): Promise<Tournament> {
  const cur = await mustGet(id);
  const set: Partial<TournamentDoc> = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    assert(name, "Tournament name is required.");
    set.name = name;
  }
  if (patch.venue !== undefined) set.venue = patch.venue?.trim() || null;
  if (patch.startDate !== undefined) set.startDate = patch.startDate || null;
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.points !== undefined) set.points = normalizePoints(patch.points);
  if (patch.rules !== undefined) {
    set.rules = normalizeRules(patch.rules);
    checkRules(set.rules);
  }
  const { tournaments } = await cols();
  await tournaments.updateOne({ _id: id }, { $set: set });
  if (set.rules) await propagateRules(id, cur.rules, set.rules);
  return toTournament({ ...cur, ...set } as TournamentDoc);
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * AC-13: a tournament rules change reaches its SCHEDULED matches key by key. Only the keys that
 * changed are written, and a match that overrode a key itself (its value differs from the old
 * tournament value) keeps its own value.
 */
async function propagateRules(tournamentId: string, oldRules: MatchRules, newRules: MatchRules): Promise<string[]> {
  const keys = (Object.keys({ ...oldRules, ...newRules }) as (keyof MatchRules)[]).filter((k) => !sameValue(oldRules[k], newRules[k]));
  if (!keys.length) return [];
  const { matches } = await cols();
  const sched = await matches.find({ tournamentId, status: "scheduled" }, { projection: { _id: 1, version: 1, rules: 1 } }).toArray();
  const changed: string[] = [];
  const now = new Date();
  for (const m of sched) {
    const set: Record<string, unknown> = {};
    for (const k of keys) if (sameValue(m.rules?.[k], oldRules[k])) set[`rules.${k}`] = newRules[k] ?? null;
    if (!Object.keys(set).length) continue;
    const r = await matches.updateOne({ _id: m._id, version: m.version, status: "scheduled" }, { $set: { ...set, updatedAt: now }, $inc: { version: 1 } });
    if (r.modifiedCount) {
      changed.push(m._id);
      forgetMatch(m._id);
    }
  }
  return changed;
}

/** Any time (the admin confirms first): the tournament and all its matches go. Teams and players stay. */
export async function deleteTournament(id: string): Promise<void> {
  await mustGet(id);
  const { tournaments, matches } = await cols();
  const ids = (await matches.find({ tournamentId: id }, { projection: { _id: 1 } }).toArray()).map((m) => m._id);
  await matches.deleteMany({ tournamentId: id });
  for (const m of ids) forgetMatch(m);
  await tournaments.deleteOne({ _id: id });
}

/**
 * Add or remove teams any time. A removed team's matches in this tournament are deleted too
 * (the admin confirms first). Refused only while that team is playing a match right now.
 */
export async function setTournamentTeams(id: string, teamIds: string[]): Promise<Tournament> {
  const cur = await mustGet(id);
  const ids = await checkTeams(teamIds);
  const removed = cur.teamIds.filter((t) => !ids.includes(t));
  const { tournaments, matches, teams } = await cols();
  if (removed.length) {
    const theirs = { tournamentId: id, $or: [{ "sideA.teamId": { $in: removed } }, { "sideB.teamId": { $in: removed } }] };
    const playing = await matches.findOne(
      { ...theirs, status: { $in: ["live", "innings-break"] } },
      { projection: { matchNo: 1, sideA: 1, sideB: 1 } },
    );
    if (playing) {
      const teamId = removed.includes(playing.sideA.teamId ?? "") ? playing.sideA.teamId : playing.sideB.teamId;
      const team = await teams.findOne({ _id: teamId ?? "" }, { projection: { name: 1 } });
      assert(false, `${team?.name ?? "That team"} is playing Match ${playing.matchNo} right now. Finish or delete that match first.`);
    }
    const ids2 = (await matches.find(theirs, { projection: { _id: 1 } }).toArray()).map((m) => m._id);
    await removeMatches(id, ids2);
  }
  const groups = cur.groups.map((g) => ({ ...g, teamIds: g.teamIds.filter((t) => ids.includes(t)) }));
  const set = { teamIds: ids, groups, updatedAt: new Date() };
  await tournaments.updateOne({ _id: id }, { $set: set });
  if (removed.length) await syncTournamentSlots(id);
  return toTournament({ ...cur, ...set });
}

export async function setGroups(id: string, groups: GroupInput[]): Promise<Tournament> {
  const cur = await mustGet(id);
  const clean = checkGroups(groups, cur.teamIds);
  const set = { groups: clean, updatedAt: new Date() };
  const { tournaments } = await cols();
  await tournaments.updateOne({ _id: id }, { $set: set });
  return toTournament({ ...cur, ...set });
}

/** draft → live when its first match starts (internal). */
export async function markTournamentLive(id: string): Promise<void> {
  const { tournaments } = await cols();
  await tournaments.updateOne({ _id: id, status: "draft" }, { $set: { status: "live", updatedAt: new Date() } });
}
