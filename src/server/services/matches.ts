import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { db, type Executor, type Tx } from "@/db";
import {
  balls,
  divisions,
  innings,
  matches,
  players,
  teams,
  tournaments,
  type DivisionRow,
  type InningsRow,
  type MatchRow,
  type PlayerRow,
  type TeamRow,
  type TournamentRow,
} from "@/db/schema";
import { describeSource } from "@/domain/draw";
import {
  blockedBowlers,
  creaseAfterBall,
  deriveInnings,
  deriveResult,
  isLegal,
  validateBall,
  type BallInput,
  type Crease,
  type InningsSummary,
} from "@/domain/scoring";
import type { BallEvent, MatchRules, TossDecision } from "@/domain/types";
import { toBallEvent } from "./convert";
import { assert, UserError } from "./errors";
import { getTeamsByIds, type TeamWithSquad } from "./teams";
import { markTournamentLive, normalizeRules, progressDivision } from "./tournaments";

export type InningsWithBalls = InningsRow & { balls: BallEvent[] };

export interface MatchView {
  match: MatchRow;
  teamA: TeamWithSquad | null;
  teamB: TeamWithSquad | null;
  slotLabels: { a: string; b: string };
  players: Record<string, Pick<PlayerRow, "id" | "name" | "role" | "jerseyNo">>;
  innings: InningsWithBalls[];
  tournament: Pick<TournamentRow, "id" | "name"> | null;
  division: Pick<DivisionRow, "id" | "name"> | null;
}

export async function getMatchView(id: string): Promise<MatchView | null> {
  const [match] = await db.select().from(matches).where(eq(matches.id, id));
  if (!match) return null;
  const teamIds = [match.teamAId, match.teamBId].filter(Boolean) as string[];
  const ts = await getTeamsByIds(teamIds);
  const teamA = ts.find((t) => t.id === match.teamAId) ?? null;
  const teamB = ts.find((t) => t.id === match.teamBId) ?? null;

  const inns = await db.select().from(innings).where(eq(innings.matchId, id)).orderBy(asc(innings.number));
  const bs = await db.select().from(balls).where(eq(balls.matchId, id)).orderBy(asc(balls.seq));

  const playerIds = new Set<string>([...(teamA?.playerIds ?? []), ...(teamB?.playerIds ?? [])]);
  for (const xi of Object.values(match.playingXi ?? {})) xi.forEach((p) => playerIds.add(p));
  for (const b of bs) [b.strikerId, b.nonStrikerId, b.bowlerId, b.fielderId, b.playerOutId].forEach((p) => p && playerIds.add(p));
  const ps = playerIds.size
    ? await db
        .select({ id: players.id, name: players.name, role: players.role, jerseyNo: players.jerseyNo })
        .from(players)
        .where(inArray(players.id, [...playerIds]))
    : [];

  let tournament: MatchView["tournament"] = null;
  let division: MatchView["division"] = null;
  let siblingLabels = new Map<string, string>();
  if (match.tournamentId) {
    const [t] = await db.select({ id: tournaments.id, name: tournaments.name }).from(tournaments).where(eq(tournaments.id, match.tournamentId));
    tournament = t ?? null;
  }
  if (match.divisionId) {
    const [d] = await db.select({ id: divisions.id, name: divisions.name }).from(divisions).where(eq(divisions.id, match.divisionId));
    division = d ?? null;
    const sibs = await db.select({ id: matches.id, label: matches.label }).from(matches).where(eq(matches.divisionId, match.divisionId));
    siblingLabels = new Map(sibs.map((s) => [s.id, s.label ?? "match"]));
  }

  return {
    match,
    teamA,
    teamB,
    slotLabels: {
      a: teamA?.name ?? describeSource(match.teamASource, (mid) => siblingLabels.get(mid)),
      b: teamB?.name ?? describeSource(match.teamBSource, (mid) => siblingLabels.get(mid)),
    },
    players: Object.fromEntries(ps.map((p) => [p.id, p])),
    innings: inns.map((i) => ({ ...i, balls: bs.filter((b) => b.inningsId === i.id).map(toBallEvent) })),
    tournament,
    division,
  };
}

export type MatchListItem = MatchRow & {
  teamA: Pick<TeamRow, "id" | "name" | "shortName" | "colour" | "icon"> | null;
  teamB: Pick<TeamRow, "id" | "name" | "shortName" | "colour" | "icon"> | null;
  tournamentName: string | null;
  divisionName: string | null;
  scores: { teamId: string; runs: number; wickets: number; overs: string }[];
};

/** Matches with team info and score lines, for lists and the dashboard. */
export async function listMatches(filter: { ids?: string[]; statuses?: MatchRow["status"][]; limit?: number; order?: "recent" | "fixture" } = {}): Promise<MatchListItem[]> {
  const conds = [];
  if (filter.ids) {
    if (filter.ids.length === 0) return [];
    conds.push(inArray(matches.id, filter.ids));
  }
  if (filter.statuses) conds.push(inArray(matches.status, filter.statuses));
  let q = db
    .select()
    .from(matches)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(
      ...(filter.order === "recent"
        ? [desc(matches.completedAt), desc(matches.updatedAt)]
        : [asc(matches.round), asc(matches.matchNo), asc(matches.createdAt)]),
    )
    .$dynamic();
  if (filter.limit) q = q.limit(filter.limit);
  const ms = await q;
  return decorateMatches(ms);
}

export async function decorateMatches(ms: MatchRow[]): Promise<MatchListItem[]> {
  if (ms.length === 0) return [];
  const teamIds = [...new Set(ms.flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean) as string[])];
  const ts = teamIds.length
    ? await db
        .select({ id: teams.id, name: teams.name, shortName: teams.shortName, colour: teams.colour, icon: teams.icon })
        .from(teams)
        .where(inArray(teams.id, teamIds))
    : [];
  const tIds = [...new Set(ms.map((m) => m.tournamentId).filter(Boolean) as string[])];
  const tNames = tIds.length ? await db.select({ id: tournaments.id, name: tournaments.name }).from(tournaments).where(inArray(tournaments.id, tIds)) : [];
  const dIds = [...new Set(ms.map((m) => m.divisionId).filter(Boolean) as string[])];
  const dNames = dIds.length ? await db.select({ id: divisions.id, name: divisions.name }).from(divisions).where(inArray(divisions.id, dIds)) : [];
  const started = ms.filter((m) => m.status !== "scheduled").map((m) => m.id);
  const inns = started.length ? await db.select().from(innings).where(inArray(innings.matchId, started)) : [];
  const bs = started.length ? await db.select().from(balls).where(inArray(balls.matchId, started)) : [];

  return ms.map((m) => ({
    ...m,
    teamA: ts.find((t) => t.id === m.teamAId) ?? null,
    teamB: ts.find((t) => t.id === m.teamBId) ?? null,
    tournamentName: tNames.find((t) => t.id === m.tournamentId)?.name ?? null,
    divisionName: dNames.find((d) => d.id === m.divisionId)?.name ?? null,
    scores: inns
      .filter((i) => i.matchId === m.id)
      .sort((a, b) => a.number - b.number)
      .map((i) => {
        const s = summarize(m, i, bs.filter((b) => b.inningsId === i.id).map(toBallEvent));
        return { teamId: i.battingTeamId, runs: s.runs, wickets: s.wickets, overs: s.overs };
      }),
  }));
}

function summarize(m: Pick<MatchRow, "rules" | "playingXi">, i: InningsRow, bs: BallEvent[]): InningsSummary {
  return deriveInnings(bs, {
    rules: m.rules,
    target: i.target,
    oversLimit: i.oversLimit,
    battingXiSize: m.playingXi?.[i.battingTeamId]?.length,
  });
}

// ─── Creating & starting ────────────────────────────────────────────────────

export async function createFriendlyMatch(input: { teamAId: string; teamBId: string; rules: MatchRules; venue?: string | null }): Promise<MatchRow> {
  assert(input.teamAId !== input.teamBId, "Pick two different teams.");
  const [m] = await db
    .insert(matches)
    .values({
      stage: "friendly",
      label: "Friendly",
      teamAId: input.teamAId,
      teamBId: input.teamBId,
      rules: normalizeRules(input.rules),
      venue: input.venue || null,
    })
    .returning();
  return m;
}

export async function deleteMatch(id: string): Promise<void> {
  const [m] = await db.select().from(matches).where(eq(matches.id, id));
  assert(m, "Match not found.");
  assert(m.stage === "friendly", "Tournament fixtures are managed by the draw.");
  await db.delete(matches).where(eq(matches.id, id));
}

export async function startMatch(
  matchId: string,
  input: { tossWinnerId: string; tossDecision: TossDecision; playingXi: Record<string, string[]>; oversLimit?: number | null },
): Promise<void> {
  await db.transaction(async (tx) => {
    const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
    assert(m, "Match not found.");
    assert(m.status === "scheduled", "This match has already started.");
    assert(m.teamAId && m.teamBId, "Both teams must be known before the match can start.");
    const teamIds = [m.teamAId, m.teamBId];
    assert(teamIds.includes(input.tossWinnerId), "The toss winner must be one of the two teams.");
    for (const t of teamIds) {
      const xi = input.playingXi[t] ?? [];
      assert(xi.length >= 2, "Each team needs at least 2 players.");
      assert(xi.length <= Math.max(11, m.rules.playersPerSide), `At most ${Math.max(11, m.rules.playersPerSide)} players per side.`);
    }
    const a = new Set(input.playingXi[m.teamAId]);
    assert(!input.playingXi[m.teamBId].some((p) => a.has(p)), "A player can't play for both teams.");

    const battingFirst = input.tossDecision === "bat" ? input.tossWinnerId : teamIds.find((t) => t !== input.tossWinnerId)!;
    const bowlingFirst = teamIds.find((t) => t !== battingFirst)!;
    let rules = m.rules;
    if (input.oversLimit) rules = normalizeRules({ ...rules, oversPerInnings: input.oversLimit, maxOversPerBowler: Math.ceil(input.oversLimit / 5) });

    await tx
      .update(matches)
      .set({
        tossWinnerId: input.tossWinnerId,
        tossDecision: input.tossDecision,
        playingXi: { [m.teamAId]: input.playingXi[m.teamAId], [m.teamBId]: input.playingXi[m.teamBId] },
        rules,
        status: "live",
        startedAt: new Date(),
      })
      .where(eq(matches.id, matchId));
    await tx.insert(innings).values({ matchId, number: 1, battingTeamId: battingFirst, bowlingTeamId: bowlingFirst });
    if (m.tournamentId) await markTournamentLive(m.tournamentId, tx);
  });
}

// ─── Live scoring ───────────────────────────────────────────────────────────

async function loadLive(tx: Executor, matchId: string) {
  const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
  assert(m, "Match not found.");
  const [inn] = await tx
    .select()
    .from(innings)
    .where(and(eq(innings.matchId, matchId), eq(innings.status, "live")))
    .orderBy(desc(innings.number))
    .limit(1);
  const bs = inn ? (await tx.select().from(balls).where(eq(balls.inningsId, inn.id)).orderBy(asc(balls.seq))).map(toBallEvent) : [];
  return { m, inn: inn ?? null, bs };
}

function xiOf(m: MatchRow, teamId: string): string[] {
  return m.playingXi?.[teamId] ?? [];
}

/** Set any of striker / non-striker / bowler for the live innings. */
export async function setCrease(matchId: string, patch: Partial<Crease>): Promise<void> {
  await db.transaction(async (tx) => {
    const { m, inn, bs } = await loadLive(tx, matchId);
    assert(inn, "No innings in progress.");
    const batXi = xiOf(m, inn.battingTeamId);
    const bowlXi = xiOf(m, inn.bowlingTeamId);
    const summary = summarize(m, inn, bs);
    const outIds = new Set(summary.batting.filter((c) => c.out).map((c) => c.playerId));
    const next = {
      strikerId: patch.strikerId !== undefined ? patch.strikerId : inn.strikerId,
      nonStrikerId: patch.nonStrikerId !== undefined ? patch.nonStrikerId : inn.nonStrikerId,
      bowlerId: patch.bowlerId !== undefined ? patch.bowlerId : inn.bowlerId,
    };
    for (const id of [patch.strikerId, patch.nonStrikerId]) {
      if (!id) continue;
      assert(batXi.includes(id), "That player isn't in the batting XI.");
      assert(!outIds.has(id), "That batter is already out.");
    }
    assert(!next.strikerId || next.strikerId !== next.nonStrikerId, "Striker and non-striker must be different.");
    if (patch.bowlerId) {
      assert(bowlXi.includes(patch.bowlerId), "That player isn't in the bowling XI.");
      // Mid-over bowler changes (injury) are allowed; at an over break the usual limits apply.
      if (summary.legalBalls % 6 === 0) {
        const why = blockedBowlers(summary, m.rules).get(patch.bowlerId);
        assert(!why, `That bowler can't bowl this over: ${why?.toLowerCase()}.`);
      }
    }
    await tx.update(innings).set(next).where(eq(innings.id, inn.id));
  });
}

export async function swapStrike(matchId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { inn } = await loadLive(tx, matchId);
    assert(inn, "No innings in progress.");
    await tx.update(innings).set({ strikerId: inn.nonStrikerId, nonStrikerId: inn.strikerId }).where(eq(innings.id, inn.id));
  });
}

export interface RecordResult {
  inningsComplete: boolean;
  matchComplete: boolean;
}

export async function recordBall(matchId: string, input: BallInput): Promise<RecordResult> {
  return db.transaction(async (tx) => {
    const { m, inn, bs } = await loadLive(tx, matchId);
    assert(m.status === "live", "The match isn't live.");
    assert(inn, "No innings in progress.");
    const before = summarize(m, inn, bs);
    assert(!before.isComplete, "This innings is already over.");
    const crease: Crease = { strikerId: inn.strikerId, nonStrikerId: inn.nonStrikerId, bowlerId: inn.bowlerId };
    const err = validateBall(input, crease, before.nextBallIsFreeHit);
    if (err) throw new UserError(err);
    if (input.wicket?.fielderId) assert(xiOf(m, inn.bowlingTeamId).includes(input.wicket.fielderId), "The fielder must be in the fielding XI.");

    const seq = (bs[bs.length - 1]?.seq ?? 0) + 1;
    const ev: BallEvent = {
      seq,
      strikerId: crease.strikerId!,
      nonStrikerId: crease.nonStrikerId!,
      bowlerId: crease.bowlerId!,
      batRuns: input.batRuns,
      extras: input.extras,
      wicket: input.wicket ?? null,
      freeHit: before.nextBallIsFreeHit,
    };
    await tx.insert(balls).values({
      matchId,
      inningsId: inn.id,
      seq,
      strikerId: ev.strikerId,
      nonStrikerId: ev.nonStrikerId,
      bowlerId: ev.bowlerId,
      batRuns: ev.batRuns,
      ...ev.extras,
      wicketKind: ev.wicket?.kind ?? null,
      playerOutId: ev.wicket?.playerOutId ?? null,
      fielderId: ev.wicket?.fielderId ?? null,
      freeHit: ev.freeHit,
    });

    const after = summarize(m, inn, [...bs, ev]);
    const next = creaseAfterBall(ev, before.legalBalls + (isLegal(ev) ? 1 : 0), m.rules);
    if (after.isComplete) {
      await closeInnings(tx, m, inn, after.completionReason!);
      const fresh = await tx.select({ status: matches.status }).from(matches).where(eq(matches.id, matchId));
      return { inningsComplete: true, matchComplete: fresh[0]?.status === "completed" };
    }
    // If the only remaining batter is alone (last man stands), keep the empty end empty.
    await tx
      .update(innings)
      .set({ strikerId: next.strikerId, nonStrikerId: next.nonStrikerId, bowlerId: next.bowlerId })
      .where(eq(innings.id, inn.id));
    return { inningsComplete: false, matchComplete: false };
  });
}

async function closeInnings(tx: Tx, m: MatchRow, inn: InningsRow, reason: NonNullable<InningsRow["endReason"]>) {
  await tx
    .update(innings)
    .set({ status: "completed", endReason: reason, strikerId: null, nonStrikerId: null, bowlerId: null })
    .where(eq(innings.id, inn.id));
  if (inn.number >= 2) await finishMatch(tx, m.id);
  else await tx.update(matches).set({ status: "innings-break" }).where(eq(matches.id, m.id));
}

async function finishMatch(tx: Tx, matchId: string) {
  const [m] = await tx.select().from(matches).where(eq(matches.id, matchId));
  const inns = await tx.select().from(innings).where(eq(innings.matchId, matchId)).orderBy(asc(innings.number));
  const [i1, i2] = inns;
  const b1 = (await tx.select().from(balls).where(eq(balls.inningsId, i1.id))).map(toBallEvent);
  const b2 = (await tx.select().from(balls).where(eq(balls.inningsId, i2.id))).map(toBallEvent);
  const ts = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, [i1.battingTeamId, i2.battingTeamId]));
  const nameOf = (id: string) => ts.find((t) => t.id === id)?.name ?? "Team";
  const result = deriveResult(
    { teamId: i1.battingTeamId, teamName: nameOf(i1.battingTeamId), summary: summarize(m, i1, b1) },
    { teamId: i2.battingTeamId, teamName: nameOf(i2.battingTeamId), summary: summarize(m, i2, b2) },
  );
  await tx.update(matches).set({ status: "completed", result, completedAt: new Date() }).where(eq(matches.id, matchId));
  if (m.divisionId) await progressDivision(m.divisionId, tx);
}

export async function startSecondInnings(matchId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
    assert(m?.status === "innings-break", "The first innings isn't finished yet.");
    const [i1] = await tx.select().from(innings).where(and(eq(innings.matchId, matchId), eq(innings.number, 1)));
    const b1 = (await tx.select().from(balls).where(eq(balls.inningsId, i1.id))).map(toBallEvent);
    const s1 = summarize(m, i1, b1);
    await tx.insert(innings).values({
      matchId,
      number: 2,
      battingTeamId: i1.bowlingTeamId,
      bowlingTeamId: i1.battingTeamId,
      target: s1.runs + 1,
      oversLimit: i1.oversLimit,
    });
    await tx.update(matches).set({ status: "live" }).where(eq(matches.id, matchId));
  });
}

/** Scorer ends the innings early (declaration, rain, retire). */
export async function endInnings(matchId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { m, inn } = await loadLive(tx, matchId);
    assert(inn, "No innings in progress.");
    await closeInnings(tx, m, inn, "manual");
  });
}

/**
 * Undo the last delivery exactly. If the second innings has no balls yet, it
 * steps back into the first innings (removing the empty second innings).
 * Undoing the ball that finished a match reopens the match.
 */
export async function undoLastBall(matchId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
    assert(m, "Match not found.");
    assert(m.status !== "scheduled", "Nothing to undo.");
    const inns = await tx.select().from(innings).where(eq(innings.matchId, matchId)).orderBy(desc(innings.number));
    let target = inns[0];
    assert(target, "Nothing to undo.");
    let [last] = await tx.select().from(balls).where(eq(balls.inningsId, target.id)).orderBy(desc(balls.seq)).limit(1);
    if (!last && inns[1]) {
      await tx.delete(innings).where(eq(innings.id, target.id));
      target = inns[1];
      [last] = await tx.select().from(balls).where(eq(balls.inningsId, target.id)).orderBy(desc(balls.seq)).limit(1);
    }
    assert(last, "Nothing to undo.");
    await tx.delete(balls).where(eq(balls.id, last.id));
    await tx
      .update(innings)
      .set({ status: "live", endReason: null, strikerId: last.strikerId, nonStrikerId: last.nonStrikerId, bowlerId: last.bowlerId })
      .where(eq(innings.id, target.id));
    await tx.update(matches).set({ status: "live", result: null, completedAt: null }).where(eq(matches.id, matchId));
    if (m.status === "completed" && m.divisionId) await reopenDependents(tx, m);
  });
}

/** When a finished knockout match is reopened, clear slots it had filled (only if those matches haven't started). */
async function reopenDependents(tx: Tx, m: MatchRow) {
  const ms = await tx.select().from(matches).where(and(eq(matches.divisionId, m.divisionId!), eq(matches.status, "scheduled")));
  for (const x of ms) {
    const patch: Partial<MatchRow> = {};
    if (x.teamASource?.kind === "match" && x.teamASource.matchId === m.id) patch.teamAId = null;
    if (x.teamBSource?.kind === "match" && x.teamBSource.matchId === m.id) patch.teamBId = null;
    if (Object.keys(patch).length) await tx.update(matches).set(patch).where(eq(matches.id, x.id));
  }
  await tx.update(divisions).set({ status: "drawn" }).where(and(eq(divisions.id, m.divisionId!), eq(divisions.status, "completed")));
}

/** A tied knockout match needs a winner (super over / bowl-out) to progress. */
export async function decideTie(matchId: string, winnerTeamId: string, method = "super over"): Promise<void> {
  await db.transaction(async (tx) => {
    const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
    assert(m?.status === "completed" && m.result?.type === "tie", "Only a tied match needs a tie-break.");
    assert(winnerTeamId === m.teamAId || winnerTeamId === m.teamBId, "Pick one of the two teams.");
    const [t] = await tx.select({ name: teams.name }).from(teams).where(eq(teams.id, winnerTeamId));
    await tx
      .update(matches)
      .set({ result: { ...m.result, winnerTeamId, summary: `Match tied · ${t?.name ?? "Winner"} won the ${method}` } })
      .where(eq(matches.id, matchId));
    if (m.divisionId) await progressDivision(m.divisionId, tx);
  });
}

export async function abandonMatch(matchId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
    assert(m, "Match not found.");
    assert(m.status !== "completed", "A completed match can't be abandoned.");
    await tx
      .update(matches)
      .set({ status: "abandoned", result: { type: "no-result", summary: "No result (abandoned)" }, completedAt: new Date() })
      .where(eq(matches.id, matchId));
    await tx.update(innings).set({ status: "completed", endReason: "manual" }).where(eq(innings.matchId, matchId));
    if (m.divisionId) await progressDivision(m.divisionId, tx);
  });
}

export async function matchesForTeam(teamId: string, limit = 10) {
  const ms = await db
    .select()
    .from(matches)
    .where(or(eq(matches.teamAId, teamId), eq(matches.teamBId, teamId)))
    .orderBy(desc(matches.updatedAt))
    .limit(limit);
  return decorateMatches(ms);
}
