/**
 * Guest read loaders, shared by the /api/public/* route handlers and guest Server Components
 * (never fetch our own API over HTTP). Never read cookies here. Shapes carry no raw balls,
 * no event ids and nothing secret.
 */
import type { TournamentListItem } from "@/contracts/models";
import type {
  PublicInnings,
  PublicLive,
  PublicMatch,
  PublicMatchCard,
  PublicPlayerListItem,
  PublicPlayerPage,
  PublicSide,
  PublicStats,
  PublicTeamPage,
  PublicTeamRef,
  PublicTeamSummary,
  PublicTournament,
} from "@/contracts/public";
import { cols } from "@/db/collections";
import type { MatchDoc, TournamentDoc } from "@/db/types";
import { summarizeInnings, type InningsState, type MatchSide, type MatchState } from "@/domain/match-engine";
import { ballLabel, dismissalText, oversText } from "@/domain/scoring";
import { pointsTable } from "@/domain/stats";
import { toMatchData } from "@/server/services/matches";
import { toPlayer, toTournament } from "@/server/services/mappers";
import { getLeaderboards, getPlayerProfile } from "@/server/services/stats";
import { listTournaments } from "@/server/services/tournaments";
import { getRuntimeSettings } from "@/server/services/settings";
import { fixtureOrder, tableFilter } from "@/server/services/tables";
import { shortHash } from "@/server/http";
import { getMatchDoc, getMatchDocs, getTeamsMap, microCache } from "./cache";

const MICRO_MS = 1000;

// ─── mapping helpers ────────────────────────────────────────────────────────

function toSide(side: MatchSide, teams: Map<string, PublicTeamRef>): PublicSide {
  const team = side.teamId ? (teams.get(side.teamId) ?? null) : null;
  return {
    teamId: side.teamId,
    label: team?.name ?? side.name,
    team,
    from: side.source.kind === "from" ? { matchNo: side.source.fromMatchNo, take: side.source.take } : null,
  };
}

function nameFn(doc: MatchState) {
  return (id: string | null | undefined) => (id ? (doc.playerNames[id] ?? "Player") : "");
}

function scoresOf(doc: MatchDoc): PublicMatchCard["scores"] {
  return (doc.innings ?? []).map((inn) => {
    const s = summarizeInnings(doc, inn);
    return { teamId: inn.battingTeamId, runs: s.runs, wickets: s.wickets, overs: s.overs };
  });
}

type TournamentNames = Map<string, string>;

export function toCard(doc: MatchDoc, teams: Map<string, PublicTeamRef>, tNames: TournamentNames): PublicMatchCard {
  return {
    id: doc._id,
    version: doc.version,
    matchNo: doc.matchNo,
    stage: doc.stage,
    round: doc.round,
    groupName: doc.groupName ?? null,
    sides: [toSide(doc.sideA, teams), toSide(doc.sideB, teams)],
    status: doc.status,
    result: doc.result ?? null,
    scheduledAt: doc.scheduledAt ? doc.scheduledAt.toISOString() : null,
    venue: doc.venue ?? null,
    scores: scoresOf(doc),
    tournament: doc.tournamentId ? { id: doc.tournamentId, name: tNames.get(doc.tournamentId) ?? "Tournament" } : null,
  };
}

function toInnings(doc: MatchDoc, inn: InningsState): PublicInnings {
  const s = summarizeInnings(doc, inn);
  const name = nameFn(doc);
  const live = inn.status === "live" && doc.status === "live";
  return {
    number: inn.number,
    battingTeamId: inn.battingTeamId,
    bowlingTeamId: inn.bowlingTeamId,
    status: inn.status,
    runs: s.runs,
    wickets: s.wickets,
    legalBalls: s.legalBalls,
    overs: s.overs,
    oversLimit: inn.oversLimit,
    target: s.target,
    runsNeeded: s.runsNeeded,
    ballsRemaining: s.ballsRemaining,
    runRate: s.runRate,
    requiredRate: s.requiredRate,
    extras: s.extras,
    batting: s.batting.map((c) => ({ ...c, name: name(c.playerId), howOut: dismissalText(c.out, c.retired, name) })),
    bowling: s.bowling.map((c) => ({ ...c, name: name(c.playerId), overs: oversText(c.legalBalls) })),
    fallOfWickets: s.fallOfWickets.map((f) => ({ ...f, name: name(f.playerOutId), overs: oversText(f.legalBalls) })),
    partnership: s.partnership,
    strikerId: inn.strikerId,
    nonStrikerId: inn.nonStrikerId,
    bowlerId: inn.bowlerId,
    thisOver: s.thisOver.map(ballLabel),
    recent: inn.balls.slice(-12).map(ballLabel),
    freeHitNext: live && s.nextBallIsFreeHit,
    endReason: inn.endReason,
  };
}

export function toPublicMatch(doc: MatchDoc, teams: Map<string, PublicTeamRef>, tournament: { id: string; name: string } | null, pollMs: number): PublicMatch {
  const playingXi: PublicMatch["playingXi"] = {};
  for (const [teamId, ids] of Object.entries(doc.playingXi ?? {})) {
    playingXi[teamId] = ids.map((id) => ({ id, name: doc.playerNames[id] ?? "Player" }));
  }
  return {
    id: doc._id,
    version: doc.version,
    updatedAt: doc.updatedAt.toISOString(),
    pollMs,
    tournament,
    matchNo: doc.matchNo,
    stage: doc.stage,
    round: doc.round,
    groupName: doc.groupName ?? null,
    sides: [toSide(doc.sideA, teams), toSide(doc.sideB, teams)],
    status: doc.status,
    result: doc.result ?? null,
    toss: doc.toss ?? null,
    rules: doc.rules,
    scheduledAt: doc.scheduledAt ? doc.scheduledAt.toISOString() : null,
    venue: doc.venue ?? null,
    innings: (doc.innings ?? []).map((inn) => toInnings(doc, inn)),
    playerOfMatch: doc.playerOfMatchId ? { id: doc.playerOfMatchId, name: doc.playerNames[doc.playerOfMatchId] ?? "Player" } : null,
    playingXi,
  };
}

// ─── tournaments (cached by updatedAt) ──────────────────────────────────────

const tournamentDocs = new Map<string, TournamentDoc>();

async function getTournamentDoc(id: string): Promise<TournamentDoc | null> {
  const { tournaments } = await cols();
  const probe = await tournaments.findOne({ _id: id }, { projection: { updatedAt: 1 } });
  if (!probe) {
    tournamentDocs.delete(id);
    return null;
  }
  const hit = tournamentDocs.get(id);
  if (hit && hit.updatedAt.getTime() === probe.updatedAt.getTime()) return hit;
  const doc = await tournaments.findOne({ _id: id });
  if (doc) tournamentDocs.set(id, doc);
  return doc;
}

async function tournamentNames(): Promise<TournamentNames> {
  return microCache("tournament-names", 30_000, async () => {
    const { tournaments } = await cols();
    const all = await tournaments.find({}, { projection: { name: 1 } }).toArray();
    return new Map(all.map((t) => [t._id, t.name]));
  });
}

const versionOf = (docs: { _id: string; version: number }[]) => shortHash(docs.map((d) => `${d._id}:${d.version}`).join(","));

// ─── loaders ────────────────────────────────────────────────────────────────

const LIVE_STATUSES = ["live", "innings-break"] as const;

export async function loadPublicLive(): Promise<PublicLive> {
  return microCache("live", MICRO_MS, async () => {
    const [{ pollMs }, teams, tNames] = await Promise.all([getRuntimeSettings(), getTeamsMap(), tournamentNames()]);
    const [live, upcoming, recent] = await Promise.all([
      getMatchDocs({ status: { $in: [...LIVE_STATUSES] } }, { sort: { updatedAt: -1 }, limit: 20 }),
      // No Mongo sort/limit here: matches without a time must sort LAST (Mongo puts nulls first).
      getMatchDocs({ status: "scheduled", "sideA.teamId": { $type: "string" }, "sideB.teamId": { $type: "string" } }).then((d) =>
        d.sort(fixtureOrder).slice(0, 12),
      ),
      getMatchDocs({ status: { $in: ["completed", "abandoned"] } }, { sort: { updatedAt: -1 }, limit: 12 }),
    ]);
    const all = [...live, ...upcoming, ...recent];
    return {
      version: versionOf(all),
      pollMs,
      live: live.map((d) => toCard(d, teams, tNames)),
      upcoming: upcoming.map((d) => toCard(d, teams, tNames)),
      recent: recent.map((d) => toCard(d, teams, tNames)),
    };
  });
}

export async function loadPublicMatch(id: string): Promise<PublicMatch | null> {
  return microCache(`match:${id}`, MICRO_MS, async () => {
    const doc = await getMatchDoc(id);
    if (!doc) return null;
    const [{ pollMs }, teams, tNames] = await Promise.all([getRuntimeSettings(), getTeamsMap(), tournamentNames()]);
    const tournament = doc.tournamentId ? { id: doc.tournamentId, name: tNames.get(doc.tournamentId) ?? "Tournament" } : null;
    return toPublicMatch(doc, teams, tournament, pollMs);
  });
}

export async function loadPublicTournament(id: string): Promise<PublicTournament | null> {
  return microCache(`tournament:${id}`, MICRO_MS, async () => {
    const t = await getTournamentDoc(id);
    if (!t) return null;
    const [{ pollMs }, teams, docs] = await Promise.all([
      getRuntimeSettings(),
      getTeamsMap(),
      getMatchDocs({ tournamentId: id }, { sort: { matchNo: 1 } }),
    ]);
    const tNames: TournamentNames = new Map([[t._id, t.name]]);
    const data = docs.map(toMatchData);
    const teamNames: Record<string, string> = {};
    for (const tid of t.teamIds) teamNames[tid] = teams.get(tid)?.name ?? "Team";
    const view = toTournament(t);
    // R-TBL-02 / AC-41: knockout matches never count (same rule as every other table).
    const filter = tableFilter(t, docs);
    const tables: PublicTournament["tables"] = t.groups.length
      ? t.groups.map((g) => ({
          groupName: g.name,
          rows: pointsTable(
            g.teamIds,
            data.filter((_, i) => filter.group(g.name)(docs[i])),
            view.points,
            { teamNames },
          ),
        }))
      : [{ groupName: null, rows: pointsTable(t.teamIds, data.filter((_, i) => filter.league(docs[i])), view.points, { teamNames }) }];
    return {
      id: t._id,
      version: `${t.updatedAt.getTime().toString(36)}-${versionOf(docs)}`,
      pollMs,
      name: t.name,
      status: t.status,
      venue: t.venue ?? null,
      startDate: t.startDate ?? null,
      rules: t.rules,
      points: view.points,
      teams: t.teamIds.map((tid) => teams.get(tid)).filter((x): x is PublicTeamRef => !!x),
      groups: t.groups,
      matches: docs.map((d) => toCard(d, teams, tNames)),
      tables,
    };
  });
}

export async function loadPublicStats(f: { tournamentId?: string }): Promise<PublicStats> {
  return microCache(`stats:${f.tournamentId ?? ""}`, 5_000, async () => {
    const [{ pollMs }, teams, { docs, boards }] = await Promise.all([
      getRuntimeSettings(),
      getTeamsMap(),
      getLeaderboards(f.tournamentId ? { tournamentId: f.tournamentId } : {}, 10),
    ]);
    // Player → team: the team they played for in these matches.
    const teamOfPlayer = new Map<string, string>();
    for (const d of docs) {
      for (const [teamId, ids] of Object.entries({ ...(d.substitutes ?? {}), ...(d.playingXi ?? {}) })) {
        for (const pid of ids) teamOfPlayer.set(pid, teamId);
      }
    }
    const names: Record<string, string> = {};
    for (const d of docs) Object.assign(names, d.playerNames ?? {});
    return {
      version: versionOf(docs),
      pollMs: Math.max(pollMs, 30_000),
      boards: boards.map((b) => ({
        ...b,
        entries: b.entries.map((e) => {
          const tid = teamOfPlayer.get(e.playerId);
          return { ...e, name: names[e.playerId] ?? "Player", teamName: tid ? (teams.get(tid)?.name ?? null) : null };
        }),
      })),
    };
  });
}

export async function listPublicTournaments(): Promise<TournamentListItem[]> {
  return microCache("tournaments", MICRO_MS * 5, () => listTournaments());
}

export async function listPublicMatches(f: { tournamentId?: string; teamId?: string } = {}): Promise<PublicMatchCard[]> {
  return microCache(`matches:${f.tournamentId ?? ""}:${f.teamId ?? ""}`, MICRO_MS * 2, async () => {
    const q: Record<string, unknown> = {};
    if (f.tournamentId) q.tournamentId = f.tournamentId;
    if (f.teamId) q.$or = [{ "sideA.teamId": f.teamId }, { "sideB.teamId": f.teamId }];
    const [teams, tNames, docs] = await Promise.all([getTeamsMap(), tournamentNames(), getMatchDocs(q)]);
    return docs.sort(fixtureOrder).slice(0, 200).map((d) => toCard(d, teams, tNames));
  });
}

export async function listPublicTeams(): Promise<PublicTeamSummary[]> {
  return microCache("teams", 5_000, async () => {
    const { teams, players } = await cols();
    const [ts, ps] = await Promise.all([
      teams.find({ archived: { $ne: true } }).sort({ nameLower: 1 }).toArray(),
      players.find({ archived: { $ne: true }, teamId: { $ne: null } }, { projection: { teamId: 1 } }).toArray(),
    ]);
    const count = new Map<string, number>();
    for (const p of ps) count.set(p.teamId as string, (count.get(p.teamId as string) ?? 0) + 1);
    return ts.map((t) => ({
      id: t._id,
      name: t.name,
      shortName: t.shortName,
      colour: t.colour,
      icon: t.icon,
      logoUrl: t.logoUrl ?? null,
      posterUrl: t.posterUrl ?? null,
      captainId: t.captainId ?? null,
      playerCount: count.get(t._id) ?? 0,
    }));
  });
}

export async function loadPublicTeam(id: string): Promise<PublicTeamPage | null> {
  return microCache(`team:${id}`, MICRO_MS * 2, async () => {
    const { teams, players } = await cols();
    const t = await teams.findOne({ _id: id });
    if (!t) return null;
    const ps = await players.find({ teamId: id, archived: { $ne: true } }).toArray();
    ps.sort((a, b) => a.position - b.position || a.nameLower.localeCompare(b.nameLower));
    return {
      team: {
        id: t._id,
        name: t.name,
        shortName: t.shortName,
        colour: t.colour,
        icon: t.icon,
        logoUrl: t.logoUrl ?? null,
        posterUrl: t.posterUrl ?? null,
        captainId: t.captainId ?? null,
        keeperId: t.keeperId ?? null,
      },
      players: ps.map(toPlayer),
      matches: await listPublicMatches({ teamId: id }),
    };
  });
}

export async function listPublicPlayers(): Promise<PublicPlayerListItem[]> {
  return microCache("players", 5_000, async () => {
    const { players } = await cols();
    const [ps, teams] = await Promise.all([players.find({ archived: { $ne: true } }).toArray(), getTeamsMap()]);
    return ps
      .sort((a, b) => a.nameLower.localeCompare(b.nameLower))
      .map((p) => ({ id: p._id, name: p.name, teamId: p.teamId, team: p.teamId ? (teams.get(p.teamId) ?? null) : null }));
  });
}

export async function loadPublicPlayer(id: string): Promise<PublicPlayerPage | null> {
  return microCache(`player:${id}`, MICRO_MS * 2, async () => {
    const { players } = await cols();
    const p = await players.findOne({ _id: id });
    if (!p) return null;
    const [teams, tNames, profile] = await Promise.all([getTeamsMap(), tournamentNames(), getPlayerProfile(id)]);
    const matches = [...profile.docs]
      .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""))
      .map((d) => toCard(d, teams, tNames));
    return { player: toPlayer(p), team: p.teamId ? (teams.get(p.teamId) ?? null) : null, stats: profile.stats, matches };
  });
}
