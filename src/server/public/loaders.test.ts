import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, TestScorer, playQuickMatch, runs, teamWithPlayers } from "@/test/factory";
import { ensureSuperAdmin } from "@/server/services/users";
import { addFixture } from "@/server/services/fixtures";
import { createTournament } from "@/server/services/tournaments";
import { getMatchDocs, matchCacheStats, resetPublicCaches } from "./cache";
import {
  listPublicPlayers,
  listPublicTeams,
  listPublicTournaments,
  loadPublicLive,
  loadPublicMatch,
  loadPublicPlayer,
  loadPublicStats,
  loadPublicTeam,
  loadPublicTournament,
} from "./loaders";

setupTestDb();

async function cup() {
  await ensureSuperAdmin({ username: "admin", password: "first-password" });
  const a = await teamWithPlayers("Stars", 4);
  const b = await teamWithPlayers("Kings", 4);
  const { id } = await createTournament({ name: "Fathers", rules: QUICK_RULES, teamIds: [a.id, b.id], groups: [{ name: "A", teamIds: [a.id, b.id] }] }, ADMIN);
  const m = await addFixture(id, { stage: "Group A", groupName: "A", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
  const fin = await addFixture(id, { stage: "Final", sideA: { kind: "from", fromMatchNo: 1, take: "winner" }, sideB: { kind: "tbd" } }, ADMIN);
  return { id, a, b, m, fin };
}

const SECRET_KEYS = /appliedEventIds|passwordHash|tokenHash|sessionVersion|lastScorer|"seq"/; // "seq" = raw ball records

describe("public loaders", () => {
  it("serve compact, secret-free shapes", async () => {
    const { id, a, b, m } = await cup();
    const s = new TestScorer(m.id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [b.id]: b.players.slice(0, 3) } });
    await s.send("crease", { strikerId: a.players[0], nonStrikerId: a.players[1], bowlerId: b.players[0] });
    await s.send("ball", runs(4));
    await s.send("ball", runs(1));

    const pm = (await loadPublicMatch(m.id))!;
    expect(JSON.stringify(pm)).not.toMatch(SECRET_KEYS);
    expect(pm).toMatchObject({ id: m.id, version: s.version, status: "live", pollMs: 3000, tournament: { id, name: "Fathers" }, matchNo: 1 });
    expect(pm.sides[0]).toMatchObject({ teamId: a.id, label: "Stars", team: { name: "Stars" } });
    const inn = pm.innings[0];
    expect(inn).toMatchObject({ runs: 5, wickets: 0, overs: "0.2", thisOver: ["4", "1"], strikerId: a.players[1], nonStrikerId: a.players[0] });
    expect(inn.batting[0]).toMatchObject({ name: "Stars P1", runs: 5, fours: 1, howOut: "not out" });
    expect(inn.bowling[0]).toMatchObject({ name: "Kings P1", overs: "0.2" });
    expect(pm.playingXi[a.id].map((p) => p.name)).toEqual(["Stars P1", "Stars P2", "Stars P3"]);

    const live = await loadPublicLive();
    expect(live.live.map((c) => c.id)).toEqual([m.id]);
    expect(live.live[0].scores[0]).toMatchObject({ runs: 5, overs: "0.2" });
    expect(JSON.stringify(live)).not.toMatch(SECRET_KEYS);

    const t = (await loadPublicTournament(id))!;
    expect(t.matches.map((c) => c.matchNo)).toEqual([1, 2]);
    expect(t.matches[1].sides[0]).toMatchObject({ teamId: null, label: "Winner of Match 1", from: { matchNo: 1, take: "winner" } });
    expect(t.tables).toHaveLength(1);
    expect(t.tables[0].groupName).toBe("A");
    expect(JSON.stringify(t)).not.toMatch(SECRET_KEYS);
    expect(await loadPublicMatch("missing")).toBeNull();
    expect(await loadPublicTournament("missing")).toBeNull();
  });

  it("tables, stats, teams, players after a finished match", async () => {
    const { id, a, b, m, fin } = await cup();
    await playQuickMatch(new TestScorer(m.id), a, b, "B");
    resetPublicCaches();
    const t = (await loadPublicTournament(id))!;
    expect(t.tables[0].rows[0]).toMatchObject({ teamId: b.id, won: 1, points: 2 });
    expect(t.matches.find((c) => c.id === fin.id)!.sides[0]).toMatchObject({ teamId: b.id, label: "Kings" });

    const stats = await loadPublicStats({ tournamentId: id });
    const sixes = stats.boards.find((x) => x.key === "sixes")!;
    expect(sixes.entries[0]).toMatchObject({ name: "Kings P1", value: 2, teamName: "Kings" });
    expect((await loadPublicStats({})).boards.length).toBeGreaterThan(5);

    const teams = await listPublicTeams();
    expect(teams.map((x) => [x.name, x.playerCount])).toEqual([["Kings", 4], ["Stars", 4]]);
    const team = (await loadPublicTeam(b.id))!;
    expect(team.players).toHaveLength(4);
    expect(team.matches.map((c) => c.id)).toContain(m.id);
    const players = await listPublicPlayers();
    expect(players).toHaveLength(8);
    const p = (await loadPublicPlayer(b.players[0]))!;
    expect(p.stats.batting).toMatchObject({ runs: 12, sixes: 2 });
    expect(p.matches.map((c) => c.id)).toEqual([m.id]);
    const list = await listPublicTournaments();
    expect(list[0]).toMatchObject({ id, teamCount: 2, matchCount: 2 });
  });

  it("the version cache re-reads only changed docs", async () => {
    const { a, b, m } = await cup();
    resetPublicCaches();
    await getMatchDocs({});
    expect(matchCacheStats.fullReads).toBe(2);
    await getMatchDocs({});
    expect(matchCacheStats.fullReads).toBe(2);
    const s = new TestScorer(m.id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 2), [b.id]: b.players.slice(0, 2) } });
    await getMatchDocs({});
    expect(matchCacheStats.fullReads).toBe(3);
    expect(matchCacheStats.probes).toBe(3);
  });
});
