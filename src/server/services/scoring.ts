/**
 * Server side of the scoring write protocol (§6.4): 1 read + 1 conditional write per batch.
 * Idempotent by event id, ordered by `seq === version`, guarded by findOneAndUpdate({_id, version}).
 */
import type { UpdateFilter } from "mongodb";
import type { EventsRequest, EventsResponse, ScorerMatch } from "@/contracts/scoring";
import { cols } from "@/db/collections";
import type { MatchDoc, PlayerDoc } from "@/db/types";
import { applyEvents, type MatchState, type ScoringEvent } from "@/domain/match-engine";
import type { AdminUser } from "@/server/auth-core";
import { forgetMatch } from "@/server/public/cache";
import { nextPosition } from "./players";
import { syncTournamentSlots } from "./progression";
import { countsForTables } from "./tables";
import { markTournamentLive } from "./tournaments";

const ENGINE_KEYS = [
  "status",
  "rules",
  "sideA",
  "sideB",
  "toss",
  "playingXi",
  "substitutes",
  "playerNames",
  "result",
  "playerOfMatchId",
  "startedAt",
  "completedAt",
  "previous",
] as const satisfies readonly (keyof MatchState)[];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function toState(doc: MatchDoc): MatchState {
  return {
    version: doc.version,
    status: doc.status,
    rules: doc.rules,
    sideA: doc.sideA,
    sideB: doc.sideB,
    toss: doc.toss ?? null,
    playingXi: doc.playingXi ?? {},
    substitutes: doc.substitutes ?? {},
    playerNames: doc.playerNames ?? {},
    innings: (doc.innings ?? []).map((i) => ({ ...i, retirements: i.retirements ?? [], balls: i.balls ?? [] })),
    result: doc.result ?? null,
    playerOfMatchId: doc.playerOfMatchId ?? null,
    startedAt: doc.startedAt ?? null,
    completedAt: doc.completedAt ?? null,
    previous: doc.previous ?? null,
  };
}

/**
 * R-RES-03 / QA B3: only knockouts (and friendlies) may settle a tie. League and group matches
 * use the same rule as the points tables (src/server/services/tables.ts).
 */
export async function tieRule(doc: Pick<MatchDoc, "tournamentId" | "groupName" | "round" | "stage" | "sideA" | "sideB">): Promise<{ isKnockout: boolean; canDecideTie: boolean }> {
  if (!doc.tournamentId) return { isKnockout: false, canDecideTie: true };
  const { tournaments, matches } = await cols();
  const [t, all] = await Promise.all([
    tournaments.findOne({ _id: doc.tournamentId }, { projection: { groups: 1 } }),
    matches.find({ tournamentId: doc.tournamentId }, { projection: { groupName: 1, round: 1, stage: 1, sideA: 1, sideB: 1 } }).toArray(),
  ]);
  const counts = countsForTables({ groups: t?.groups ?? [] }, all, doc);
  return { isKnockout: !counts, canDecideTie: !counts };
}

const TIE_STAYS = "A tie in a league or group match stays a tie: both teams get the tie points.";

async function tournamentRef(id: string | null): Promise<{ id: string; name: string } | null> {
  if (!id) return null;
  const { tournaments } = await cols();
  const t = await tournaments.findOne({ _id: id }, { projection: { name: 1 } });
  return t ? { id: t._id, name: t.name } : null;
}

export async function toScorer(doc: MatchDoc, state: MatchState = toState(doc)): Promise<ScorerMatch> {
  const { players } = await cols();
  const teamIds = [state.sideA.teamId, state.sideB.teamId].filter((t): t is string => !!t);
  const ps = teamIds.length
    ? await players.find({ teamId: { $in: teamIds }, archived: { $ne: true } }, { projection: { _id: 1, name: 1, teamId: 1, position: 1 } }).toArray()
    : [];
  ps.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const squads: ScorerMatch["squads"] = {};
  for (const t of teamIds) {
    const list = ps.filter((p) => p.teamId === t).map((p) => ({ id: p._id, name: state.playerNames[p._id] ?? p.name }));
    // Guests / borrowed players already in this match's lists.
    for (const id of [...(state.playingXi[t] ?? []), ...(state.substitutes[t] ?? [])]) {
      if (!list.some((p) => p.id === id)) list.push({ id, name: state.playerNames[id] ?? "Player" });
    }
    squads[t] = list;
  }
  return {
    ...state,
    id: doc._id,
    tournament: await tournamentRef(doc.tournamentId),
    matchNo: doc.matchNo,
    stage: doc.stage,
    groupName: doc.groupName ?? null,
    venue: doc.venue ?? null,
    scheduledAt: doc.scheduledAt ? doc.scheduledAt.toISOString() : null,
    squads,
    lastScorer: doc.lastScorer ? { username: doc.lastScorer.username, at: doc.lastScorer.at.toISOString() } : null,
    updatedAt: doc.updatedAt.toISOString(),
    ...(await tieRule(doc)),
  };
}

export async function getScorerMatch(matchId: string): Promise<ScorerMatch | null> {
  const { matches } = await cols();
  const doc = await matches.findOne({ _id: matchId }, { projection: { appliedEventIds: 0 } });
  return doc ? toScorer(doc) : null;
}

/** Fill `playerNames` for every listed player that has no name snapshot yet (after "start"). */
async function fillPlayerNames(state: MatchState): Promise<MatchState> {
  const ids = new Set<string>();
  for (const l of [...Object.values(state.playingXi), ...Object.values(state.substitutes)]) for (const id of l) ids.add(id);
  const missing = [...ids].filter((id) => !(id in state.playerNames));
  if (!missing.length) return state;
  const { players } = await cols();
  const found = await players.find({ _id: { $in: missing } }, { projection: { name: 1 } }).toArray();
  const names = { ...state.playerNames };
  for (const id of missing) names[id] = found.find((p) => p._id === id)?.name ?? "Player";
  return { ...state, playerNames: names };
}

export function buildUpdate(before: MatchState, after: MatchState, applied: string[], user: AdminUser, now = new Date()): UpdateFilter<MatchDoc> {
  const set: Record<string, unknown> = {
    updatedAt: now,
    lastScorer: { userId: user.userId, username: user.username, at: now },
  };
  const push: Record<string, unknown> = { appliedEventIds: { $each: applied, $slice: -300 } };
  for (const k of ENGINE_KEYS) if (!same(before[k], after[k])) set[k] = after[k];

  const fast =
    before.innings.length === after.innings.length &&
    before.innings.every((bi, i) => {
      const ai = after.innings[i];
      return ai.balls.length >= bi.balls.length && bi.balls.every((b, j) => ai.balls[j]?.id === b.id && ai.balls[j]?.seq === b.seq);
    });
  if (fast) {
    after.innings.forEach((ai, i) => {
      const bi = before.innings[i];
      const added = ai.balls.slice(bi.balls.length);
      if (added.length) push[`innings.${i}.balls`] = { $each: added };
      for (const key of Object.keys(ai) as (keyof typeof ai)[]) {
        if (key === "balls") continue;
        if (!same(bi[key], ai[key])) set[`innings.${i}.${key}`] = ai[key];
      }
    });
  } else {
    set.innings = after.innings;
  }
  return { $set: set, $inc: { version: applied.length }, $push: push } as UpdateFilter<MatchDoc>;
}

/** Guest/substitute players added on the day get a player doc (isGuest) in that team, once. */
async function ensureAddedPlayers(events: ScoringEvent[], applied: string[]): Promise<void> {
  const { players } = await cols();
  for (const ev of events) {
    if (ev.type !== "addPlayer" || !applied.includes(ev.id)) continue;
    const { playerId, name, teamId } = ev.payload;
    if (await players.findOne({ _id: playerId }, { projection: { _id: 1 } })) continue;
    const now = new Date();
    const doc: PlayerDoc = {
      _id: playerId,
      name: name.trim() || "Guest",
      nameLower: (name.trim() || "Guest").toLowerCase(),
      teamId,
      position: await nextPosition(teamId),
      role: "allrounder",
      battingHand: "right",
      bowlingStyle: "none",
      jerseyNo: null,
      isGuest: true,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await players.updateOne({ _id: playerId }, { $setOnInsert: doc }, { upsert: true }).catch(() => {});
  }
}

export interface ApplyResult {
  status: 200 | 404 | 409 | 422;
  body: EventsResponse;
}

export async function applyMatchEvents(matchId: string, req: EventsRequest, by: AdminUser): Promise<ApplyResult> {
  const { matches } = await cols();
  let lastDoc: MatchDoc | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const doc = await matches.findOne({ _id: matchId });
    if (!doc) return { status: 404, body: { ok: false, code: "not-found", error: "This match was not found." } };
    lastDoc = doc;
    const seen = new Set(doc.appliedEventIds ?? []);
    const fresh = req.events.filter((e) => !seen.has(e.id));
    if (fresh.length === 0) return { status: 200, body: { ok: true, version: doc.version, applied: [], duplicate: true } };
    if (fresh[0].seq !== doc.version) {
      return {
        status: 409,
        body: { ok: false, code: "conflict", error: "This match was changed on another phone.", version: doc.version, match: await toScorer(doc) },
      };
    }
    const before = toState(doc);
    // A league/group tie can't be "decided": stop the batch at the first decideTie.
    let toApply = fresh;
    let blocked: { eventId: string; message: string } | undefined;
    const tieAt = fresh.findIndex((e) => e.type === "decideTie");
    if (tieAt >= 0 && !(await tieRule(doc)).canDecideTie) {
      toApply = fresh.slice(0, tieAt);
      blocked = { eventId: fresh[tieAt].id, message: TIE_STAYS };
    }
    const res = applyEvents(before, toApply);
    if (blocked && !res.error) res.error = blocked;
    if (res.applied.length === 0) {
      return {
        status: 422,
        body: {
          ok: false,
          code: "invalid",
          error: res.error?.message ?? "That can't be saved.",
          rejectedEventId: res.error?.eventId ?? fresh[0].id,
          applied: [],
          version: doc.version,
          match: await toScorer(doc),
        },
      };
    }
    const after = await fillPlayerNames(res.state);
    const now = new Date();
    const r = await matches.findOneAndUpdate({ _id: matchId, version: doc.version }, buildUpdate(before, after, res.applied, by, now), {
      returnDocument: "after",
      projection: { version: 1, status: 1, result: 1, tournamentId: 1 },
    });
    if (r === null) continue; // someone wrote in between: re-read once
    forgetMatch(matchId);
    await ensureAddedPlayers(fresh, res.applied);

    let warnings: string[] = [];
    if (doc.tournamentId) {
      if (doc.status !== after.status || !same(doc.result ?? null, after.result ?? null)) {
        warnings = (await syncTournamentSlots(doc.tournamentId)).warnings;
      }
      if (doc.status === "scheduled" && after.status !== "scheduled") await markTournamentLive(doc.tournamentId);
    }
    if (res.error) {
      const updated: MatchDoc = {
        ...doc,
        ...after,
        version: r.version,
        updatedAt: now,
        lastScorer: { userId: by.userId, username: by.username, at: now },
      };
      return {
        status: 422,
        body: {
          ok: false,
          code: "invalid",
          error: res.error.message,
          rejectedEventId: res.error.eventId,
          applied: res.applied,
          version: r.version,
          match: await toScorer(updated, { ...after, version: r.version }),
        },
      };
    }
    return { status: 200, body: { ok: true, version: r.version, applied: res.applied, ...(warnings.length ? { warnings } : {}) } };
  }
  const doc = (await matches.findOne({ _id: matchId })) ?? lastDoc;
  if (!doc) return { status: 404, body: { ok: false, code: "not-found", error: "This match was not found." } };
  return {
    status: 409,
    body: { ok: false, code: "conflict", error: "This match was changed on another phone.", version: doc.version, match: await toScorer(doc) },
  };
}
