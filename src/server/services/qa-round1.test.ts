/** Regression tests for QA round 1 bugs B1–B4 (docs/v2/04-TEST-REPORT.md). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, TestScorer, playQuickMatch, runs, teamWithPlayers } from "@/test/factory";
import { cols } from "@/db/collections";
import { getTeamsMap, teamsStats } from "@/server/public/cache";
import { EventsRequestSchema } from "@/server/validation";
import { addFixture, createFriendly } from "./fixtures";
import { getMatch } from "./matches";
import { removePlayer } from "./players";
import { applyMatchEvents, getScorerMatch } from "./scoring";
import { addPlayerToTeam, createTeam, removePlayerFromTeam } from "./teams";
import { createTournament } from "./tournaments";

setupTestDb();
afterEach(() => vi.restoreAllMocks());

async function opened(s: TestScorer) {
  s.version = (await getMatch(s.matchId))!.version;
  return s;
}

describe("B1: reopen undoes abandon / walkover / tie decision", () => {
  it("abandon → reopen restores the live match and its balls; the route schema accepts reopen", async () => {
    const a = await teamWithPlayers("Stars", 4);
    const b = await teamWithPlayers("Kings", 4);
    const { id } = await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
    const s = new TestScorer(id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [b.id]: b.players.slice(0, 3) } });
    await s.send("crease", { strikerId: a.players[0], nonStrikerId: a.players[1], bowlerId: b.players[0] });
    await s.send("ball", runs(4));
    await s.send("ball", runs(1));
    await s.send("abandon", { reason: "Rain" });
    let m = (await getMatch(id))!;
    expect(m).toMatchObject({ status: "abandoned", previous: { cause: "abandon", status: "live" } });
    expect(EventsRequestSchema.safeParse({ baseVersion: s.version, events: [s.build("reopen", {})] }).success).toBe(true);
    await s.send("reopen", {});
    m = (await getMatch(id))!;
    expect(m).toMatchObject({ status: "live", result: null, completedAt: null, previous: null });
    expect(m.innings[0]).toMatchObject({ status: "live", endReason: null });
    expect(m.innings[0].balls).toHaveLength(2);
    await s.send("ball", runs(2));
    expect((await getMatch(id))!.innings[0].balls).toHaveLength(3);
  });

  it("walkover → reopen clears the 'Winner of' slot it filled", async () => {
    const a = await teamWithPlayers("Titans", 4);
    const b = await teamWithPlayers("Lions", 4);
    const { id: tid } = await createTournament({ name: "Mothers", rules: QUICK_RULES, teamIds: [a.id, b.id] }, ADMIN);
    const sf = await addFixture(tid, { stage: "Semi Final", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    const fin = await addFixture(tid, { stage: "Final", sideA: { kind: "from", fromMatchNo: 1, take: "winner" }, sideB: { kind: "tbd" } }, ADMIN);
    const s = await opened(new TestScorer(sf.id));
    await s.send("walkover", { winnerTeamId: b.id });
    expect((await getMatch(fin.id))!.sideA).toMatchObject({ teamId: b.id, name: "Lions" });
    await s.send("reopen", {});
    expect((await getMatch(sf.id))!).toMatchObject({ status: "scheduled", result: null });
    expect((await getMatch(fin.id))!.sideA).toMatchObject({ teamId: null, name: "Winner of Match 1" });
  });

  it("a decided knockout tie → reopen goes back to the tie and clears the slot", async () => {
    const a = await teamWithPlayers("Ninjas", 4);
    const b = await teamWithPlayers("Sharks", 4);
    const { id: tid } = await createTournament({ name: "Kids", rules: QUICK_RULES, teamIds: [a.id, b.id] }, ADMIN);
    const sf = await addFixture(tid, { stage: "Semi Final", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    const fin = await addFixture(tid, { stage: "Final", sideA: { kind: "from", fromMatchNo: 1, take: "winner" }, sideB: { kind: "tbd" } }, ADMIN);
    const s = await opened(new TestScorer(sf.id));
    await playQuickMatch(s, a, b, "tie");
    const sm = (await getScorerMatch(sf.id))!;
    expect(sm).toMatchObject({ isKnockout: true, canDecideTie: true });
    await s.send("decideTie", { winnerTeamId: a.id, method: "super-over" });
    expect((await getMatch(fin.id))!.sideA.teamId).toBe(a.id);
    await s.send("reopen", {});
    expect((await getMatch(sf.id))!.result).toMatchObject({ type: "tie" });
    expect((await getMatch(sf.id))!.result?.winnerTeamId).toBeUndefined();
    expect((await getMatch(fin.id))!.sideA.teamId).toBeNull();
  });
});

describe("B2: a player in a live match can't change team or be removed", () => {
  it("refuses move, remove-from-team and remove while the match is live; allows them after", async () => {
    const a = await teamWithPlayers("Stars", 4);
    const b = await teamWithPlayers("Kings", 4);
    const other = await createTeam({ name: "Legends" });
    const { id } = await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
    const s = new TestScorer(id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [b.id]: b.players.slice(0, 3) } });
    const p = a.players[0];
    await expect(addPlayerToTeam(other.id, p, { move: true })).rejects.toThrow("Stars P1 is playing in a live friendly right now");
    await expect(removePlayerFromTeam(a.id, p)).rejects.toThrow(/playing in a live friendly/);
    await expect(removePlayer(p)).rejects.toThrow(/playing in a live friendly/);
    // a squad player who is NOT in the playing list can still move
    await expect(addPlayerToTeam(other.id, a.players[3], { move: true })).resolves.toEqual({ movedFrom: a.id });
    await s.send("abandon", {});
    await expect(addPlayerToTeam(other.id, p, { move: true })).resolves.toEqual({ movedFrom: a.id });
  });

  it("names the tournament match number", async () => {
    const a = await teamWithPlayers("Titans", 4);
    const b = await teamWithPlayers("Lions", 4);
    const { id: tid } = await createTournament({ name: "Mothers", rules: QUICK_RULES, teamIds: [a.id, b.id] }, ADMIN);
    const m = await addFixture(tid, { stage: "League", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    const s = await opened(new TestScorer(m.id));
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [b.id]: b.players.slice(0, 3) } });
    await expect(removePlayerFromTeam(b.id, b.players[1])).rejects.toThrow("Lions P2 is playing in Match 1 right now");
  });
});

describe("B3: a league/group tie stays a tie", () => {
  it("refuses decideTie on a league match (422, earlier events kept); friendlies may decide", async () => {
    const a = await teamWithPlayers("Stars", 4);
    const b = await teamWithPlayers("Kings", 4);
    const { id: tid } = await createTournament(
      { name: "Fathers", rules: QUICK_RULES, teamIds: [a.id, b.id], groups: [{ name: "A", teamIds: [a.id, b.id] }] },
      ADMIN,
    );
    const g = await addFixture(tid, { stage: "Group A", groupName: "A", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    const s = await opened(new TestScorer(g.id));
    await playQuickMatch(s, a, b, "tie");
    expect(await getScorerMatch(g.id)).toMatchObject({ isKnockout: false, canDecideTie: false });
    const pom = s.build("playerOfMatch", { playerId: a.players[0] });
    const dt = s.build("decideTie", { winnerTeamId: a.id, method: "decision", reason: "Coin toss" }, 1);
    const r = await applyMatchEvents(g.id, { baseVersion: s.version, events: [pom, dt] }, ADMIN);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: "invalid", rejectedEventId: dt.id, applied: [pom.id], error: expect.stringMatching(/stays a tie/) });
    const m = (await getMatch(g.id))!;
    expect(m.result).toMatchObject({ type: "tie" });
    expect(m.result?.winnerTeamId).toBeUndefined();
    expect(m.playerOfMatchId).toBe(a.players[0]);

    const { id: fid } = await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
    const f = new TestScorer(fid);
    await playQuickMatch(f, a, b, "tie");
    expect(await getScorerMatch(fid)).toMatchObject({ isKnockout: false, canDecideTie: true });
    await f.send("decideTie", { winnerTeamId: b.id, method: "decision" });
    expect((await getMatch(fid))!.result?.winnerTeamId).toBe(b.id);
  });
});

describe("B4: team changes reach the public team map on the next probe", () => {
  it("picks up a rename made by another instance within ~2 s, and re-reads only on change", async () => {
    const t = await createTeam({ name: "Falcons" });
    expect((await getTeamsMap()).get(t.id)?.name).toBe("Falcons");
    const reads = teamsStats.fullReads;
    // Another instance renames the team (no forgetTeams() here).
    const { teams } = await cols();
    await teams.updateOne({ _id: t.id }, { $set: { name: "SR Falcons", logoUrl: "/teams/logos/falcons.webp", updatedAt: new Date(Date.now() + 1) } });
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 2_500);
    const map = await getTeamsMap();
    expect(map.get(t.id)).toMatchObject({ name: "SR Falcons", logoUrl: "/teams/logos/falcons.webp" });
    expect(teamsStats.fullReads).toBe(reads + 1);
    vi.spyOn(Date, "now").mockReturnValue(now + 5_000);
    await getTeamsMap(); // probe only: nothing changed
    expect(teamsStats.fullReads).toBe(reads + 1);
    // a new team appears too
    const n = await createTeam({ name: "Eagles" });
    vi.spyOn(Date, "now").mockReturnValue(now + 7_500);
    expect((await getTeamsMap()).get(n.id)?.name).toBe("Eagles");
  });
});
