/**
 * Fixtures: matches added by hand to a tournament (the draw is decided by humans), group
 * round robins, and friendlies. Every tournament write ends with syncTournamentSlots().
 */
import type { FixtureInput, FriendlyInput, SlotSyncResult } from "@/contracts/models";
import { cols } from "@/db/collections";
import { newId } from "@/db/ids";
import type { MatchDoc, TournamentDoc } from "@/db/types";
import { createMatchState, sideLabel, type MatchSide, type SideSource } from "@/domain/match-engine";
import { roundRobin } from "@/domain/draw";
import type { AdminUser } from "@/server/auth-core";
import { forgetMatch } from "@/server/public/cache";
import { assert } from "./errors";
import { syncTournamentSlots } from "./progression";
import { normalizeRules } from "./tournaments";

/** Bracket column from a stage label: Group 1, Quarter Final 2, Semi Final 3, Final 4, else 1. */
export function defaultRound(stage: string): number {
  const s = stage.toLowerCase();
  if (s.startsWith("group") || s.includes("league")) return 1;
  if (s.includes("quarter")) return 2;
  if (s.includes("semi")) return 3;
  if (s.includes("final")) return 4;
  return 1;
}

async function mustTournament(id: string): Promise<TournamentDoc> {
  const { tournaments } = await cols();
  const t = await tournaments.findOne({ _id: id });
  assert(t, "That tournament was not found.");
  return t;
}

async function resolveSide(
  t: TournamentDoc,
  source: SideSource,
  round: number,
  selfMatchNo: number | null,
): Promise<MatchSide> {
  const { teams, matches } = await cols();
  if (source.kind === "team") {
    assert(t.teamIds.includes(source.teamId), "That team is not in this tournament.");
    const team = await teams.findOne({ _id: source.teamId }, { projection: { name: 1 } });
    assert(team, "That team was not found.");
    return { source, teamId: source.teamId, name: team.name };
  }
  if (source.kind === "from") {
    assert(source.fromMatchNo !== selfMatchNo, "A match can't take the winner of itself.");
    const src = await matches.findOne({ tournamentId: t._id, matchNo: source.fromMatchNo }, { projection: { round: 1 } });
    assert(src, `There is no Match ${source.fromMatchNo} in this tournament.`);
    assert(src.round < round, `Match ${source.fromMatchNo} must be in an earlier column (round) than this match.`);
    // syncTournamentSlots fills teamId once the source has a result.
    return { source, teamId: null, name: sideLabel(source) };
  }
  return { source: { kind: "tbd" }, teamId: null, name: sideLabel({ kind: "tbd" }) };
}

function checkSides(a: MatchSide, b: MatchSide) {
  if (a.teamId && b.teamId) assert(a.teamId !== b.teamId, "A team can't play itself.");
  if (a.source.kind === "from" && b.source.kind === "from") {
    assert(
      !(a.source.fromMatchNo === b.source.fromMatchNo && a.source.take === b.source.take),
      "Both sides can't take the same team from the same match.",
    );
  }
}

function toDate(iso: string | null | undefined): Date | null {
  return iso ? new Date(iso) : null;
}

export async function addFixture(
  tournamentId: string,
  input: FixtureInput,
  by: AdminUser,
): Promise<{ id: string; matchNo: number } & SlotSyncResult> {
  const t = await mustTournament(tournamentId);
  const stage = input.stage.trim();
  assert(stage, "Stage is required.");
  const round = input.round ?? defaultRound(stage);
  const sideA = await resolveSide(t, input.sideA, round, null);
  const sideB = await resolveSide(t, input.sideB, round, null);
  checkSides(sideA, sideB);
  const rules = normalizeRules({ ...t.rules, ...(input.rules ?? {}) });

  const { tournaments, matches } = await cols();
  const counter = await tournaments.findOneAndUpdate(
    { _id: tournamentId },
    { $inc: { nextMatchNo: 1 }, $set: { updatedAt: new Date() } },
    { returnDocument: "before", projection: { nextMatchNo: 1 } },
  );
  assert(counter, "That tournament was not found.");
  const matchNo = counter.nextMatchNo ?? 1;
  const now = new Date();
  const doc: MatchDoc = {
    ...createMatchState({ rules, sideA, sideB }),
    _id: newId(),
    tournamentId,
    matchNo,
    stage,
    round,
    groupName: input.groupName?.trim() || null,
    scheduledAt: toDate(input.scheduledAt),
    venue: input.venue?.trim() || t.venue || null,
    appliedEventIds: [],
    lastScorer: null,
    createdBy: by.userId,
    createdAt: now,
    updatedAt: now,
  };
  await matches.insertOne(doc);
  const { warnings } = await syncTournamentSlots(tournamentId);
  return { id: doc._id, matchNo, warnings };
}

async function mustScheduled(matchId: string): Promise<MatchDoc> {
  const { matches } = await cols();
  const m = await matches.findOne({ _id: matchId }, { projection: { innings: 0, appliedEventIds: 0 } });
  assert(m, "That match was not found.");
  assert(m.status === "scheduled", "This match has started, so it can't be changed here.");
  return m;
}

/** Scheduled matches only. */
export async function updateFixture(matchId: string, patch: Partial<FixtureInput>, by: AdminUser): Promise<SlotSyncResult> {
  void by;
  const m = await mustScheduled(matchId);
  const { matches } = await cols();
  const set: Record<string, unknown> = { updatedAt: new Date() };
  let round = m.round;
  if (patch.stage !== undefined) {
    const stage = patch.stage.trim();
    assert(stage, "Stage is required.");
    set.stage = stage;
  }
  if (patch.round !== undefined) round = patch.round;
  else if (patch.stage !== undefined && m.tournamentId) round = defaultRound(String(set.stage));
  set.round = round;
  if (patch.groupName !== undefined) set.groupName = patch.groupName?.trim() || null;
  if (patch.scheduledAt !== undefined) set.scheduledAt = toDate(patch.scheduledAt);
  if (patch.venue !== undefined) set.venue = patch.venue?.trim() || null;
  if (patch.rules !== undefined) set.rules = normalizeRules({ ...m.rules, ...patch.rules });

  if (m.tournamentId) {
    const t = await mustTournament(m.tournamentId);
    const sideA = patch.sideA ? await resolveSide(t, patch.sideA, round, m.matchNo) : m.sideA;
    const sideB = patch.sideB ? await resolveSide(t, patch.sideB, round, m.matchNo) : m.sideB;
    if (round !== m.round && !patch.sideA && sideA.source.kind === "from") await resolveSide(t, sideA.source, round, m.matchNo);
    if (round !== m.round && !patch.sideB && sideB.source.kind === "from") await resolveSide(t, sideB.source, round, m.matchNo);
    checkSides(sideA, sideB);
    set.sideA = sideA;
    set.sideB = sideB;
    if (round !== m.round && m.matchNo !== null) {
      const dependents = await matches
        .find(
          { tournamentId: m.tournamentId, $or: [{ "sideA.source.fromMatchNo": m.matchNo }, { "sideB.source.fromMatchNo": m.matchNo }] },
          { projection: { matchNo: 1, round: 1 } },
        )
        .toArray();
      const bad = dependents.find((d) => d.round <= round);
      assert(!bad, `Match ${bad?.matchNo} takes a team from this match, so this match must stay in an earlier column.`);
    }
  } else {
    assert(!patch.sideA && !patch.sideB, "Change a friendly's teams by deleting it and adding a new one.");
  }

  const r = await matches.updateOne({ _id: matchId, version: m.version, status: "scheduled" }, { $set: set, $inc: { version: 1 } });
  assert(r.matchedCount === 1, "This match was just changed by someone else. Please try again.");
  forgetMatch(matchId);
  if (!m.tournamentId) return { warnings: [] };
  return { warnings: (await syncTournamentSlots(m.tournamentId)).warnings };
}

/** Scheduled matches only; refused while another match takes "Winner/Loser of" it. */
export async function deleteFixture(matchId: string, by: AdminUser): Promise<SlotSyncResult> {
  void by;
  const m = await mustScheduled(matchId);
  const { matches } = await cols();
  if (m.tournamentId && m.matchNo !== null) {
    const dep = await matches.findOne(
      { tournamentId: m.tournamentId, $or: [{ "sideA.source.fromMatchNo": m.matchNo }, { "sideB.source.fromMatchNo": m.matchNo }] },
      { projection: { matchNo: 1 } },
    );
    assert(!dep, `Match ${dep?.matchNo} takes a team from this match. Change that match first.`);
  }
  const r = await matches.deleteOne({ _id: matchId, status: "scheduled" });
  assert(r.deletedCount === 1, "This match has started, so it can't be deleted.");
  forgetMatch(matchId);
  if (!m.tournamentId) return { warnings: [] };
  return { warnings: (await syncTournamentSlots(m.tournamentId)).warnings };
}

/** Round robin inside a group (circle method). Pairs that already have a match are skipped. */
export async function createGroupMatches(
  tournamentId: string,
  groupName: string,
  opts: { double?: boolean } = {},
  by?: AdminUser,
): Promise<{ created: number; skipped: number }> {
  const t = await mustTournament(tournamentId);
  const group = t.groups.find((g) => g.name.toLowerCase() === groupName.trim().toLowerCase());
  assert(group, `There is no Group ${groupName}.`);
  assert(group.teamIds.length >= 2, `Group ${group.name} needs at least 2 teams.`);
  const { matches } = await cols();
  const existing = await matches
    .find({ tournamentId, "sideA.teamId": { $in: group.teamIds }, "sideB.teamId": { $in: group.teamIds } }, { projection: { sideA: 1, sideB: 1 } })
    .toArray();
  const have = new Map<string, number>();
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");
  for (const m of existing) {
    if (!m.sideA.teamId || !m.sideB.teamId) continue;
    const k = pairKey(m.sideA.teamId, m.sideB.teamId);
    have.set(k, (have.get(k) ?? 0) + 1);
  }
  const { fixtures } = roundRobin(group.teamIds, { double: opts.double === true, stage: `Group ${group.name}`, groupName: group.name, newId });
  const wanted = new Map<string, number>();
  let created = 0;
  let skipped = 0;
  const actor = by ?? ({ userId: "system", username: "system", isSuper: false, sv: 0, mustChangePassword: false } as AdminUser);
  for (const f of fixtures) {
    if (!f.teamAId || !f.teamBId) continue;
    const k = pairKey(f.teamAId, f.teamBId);
    const n = (wanted.get(k) ?? 0) + 1;
    wanted.set(k, n);
    if ((have.get(k) ?? 0) >= n) {
      skipped++;
      continue;
    }
    await addFixture(
      tournamentId,
      { stage: `Group ${group.name}`, round: 1, groupName: group.name, sideA: { kind: "team", teamId: f.teamAId }, sideB: { kind: "team", teamId: f.teamBId } },
      actor,
    );
    created++;
  }
  return { created, skipped };
}

export async function createFriendly(input: FriendlyInput, by: AdminUser): Promise<{ id: string }> {
  assert(input.teamAId !== input.teamBId, "A team can't play itself.");
  const { teams, matches } = await cols();
  const [a, b] = await Promise.all([
    teams.findOne({ _id: input.teamAId }, { projection: { name: 1 } }),
    teams.findOne({ _id: input.teamBId }, { projection: { name: 1 } }),
  ]);
  assert(a && b, "Pick two teams.");
  const now = new Date();
  const doc: MatchDoc = {
    ...createMatchState({
      rules: normalizeRules(input.rules),
      sideA: { source: { kind: "team", teamId: a._id }, teamId: a._id, name: a.name },
      sideB: { source: { kind: "team", teamId: b._id }, teamId: b._id, name: b.name },
    }),
    _id: newId(),
    tournamentId: null,
    matchNo: null,
    stage: "Friendly",
    round: 1,
    groupName: null,
    scheduledAt: toDate(input.scheduledAt),
    venue: input.venue?.trim() || null,
    appliedEventIds: [],
    lastScorer: null,
    createdBy: by.userId,
    createdAt: now,
    updatedAt: now,
  };
  await matches.insertOne(doc);
  return { id: doc._id };
}

/** Friendlies only, in any state (e.g. a test match scored before the tournament). */
export async function deleteFriendly(matchId: string, by: AdminUser): Promise<void> {
  void by;
  const { matches } = await cols();
  const m = await matches.findOne({ _id: matchId }, { projection: { tournamentId: 1 } });
  assert(m, "That match was not found.");
  assert(!m.tournamentId, "This match belongs to a tournament. Delete it from the tournament's fixtures.");
  await matches.deleteOne({ _id: matchId, tournamentId: null });
  forgetMatch(matchId);
}
