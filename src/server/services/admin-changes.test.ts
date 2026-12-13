import { describe, expect, it } from "vitest";
import { cols } from "@/db/collections";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, TestScorer, playQuickMatch, teamWithPlayers } from "@/test/factory";
import { addFixture, deleteFixture } from "./fixtures";
import { getMatch, listFixtures } from "./matches";
import { createTournament, deleteTournament, getTournament, setTournamentTeams } from "./tournaments";

setupTestDb();

async function cup() {
  const teams = await Promise.all(["Stars", "Kings", "Legends"].map((n) => teamWithPlayers(n, 4)));
  const { id } = await createTournament({ name: "SR League - Fathers", rules: QUICK_RULES, teamIds: teams.map((t) => t.id) }, ADMIN);
  return { id, teams };
}

const team = (teamId: string) => ({ kind: "team" as const, teamId });

describe("admins can change a tournament any time", () => {
  it("deletes an abandoned match", async () => {
    const { id, teams } = await cup();
    const [a, , c] = teams;
    const m = await addFixture(id, { stage: "League", sideA: team(a.id), sideB: team(c.id) }, ADMIN);
    const s = new TestScorer(m.id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [c.id]: c.players.slice(0, 3) } });
    await s.send("abandon", {});
    expect((await getMatch(m.id))!.status).toBe("abandoned");
    await deleteFixture(m.id, ADMIN);
    expect(await getMatch(m.id)).toBeNull();
  });

  it("deletes a finished match; a final that took its winner keeps that team", async () => {
    const { id, teams } = await cup();
    const [a, b, c] = teams;
    const m1 = await addFixture(id, { stage: "League", sideA: team(a.id), sideB: team(b.id) }, ADMIN);
    const fin = await addFixture(id, { stage: "Final", sideA: { kind: "from", fromMatchNo: m1.matchNo, take: "winner" }, sideB: team(c.id) }, ADMIN);
    await playQuickMatch(new TestScorer(m1.id), a, b, "A");
    expect((await getMatch(fin.id))!.sideA.teamId).toBe(a.id);
    await deleteFixture(m1.id, ADMIN);
    expect(await getMatch(m1.id)).toBeNull();
    expect((await getMatch(fin.id))!.sideA).toMatchObject({ source: { kind: "team", teamId: a.id }, teamId: a.id });
  });

  it("removing a team deletes its matches, but not while it is playing; it can be added back", async () => {
    const { id, teams } = await cup();
    const [a, b, c] = teams;
    const m1 = await addFixture(id, { stage: "League", sideA: team(a.id), sideB: team(b.id) }, ADMIN);
    const m2 = await addFixture(id, { stage: "League", sideA: team(b.id), sideB: team(c.id) }, ADMIN);
    const s = new TestScorer(m1.id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [b.id]: b.players.slice(0, 3) } });
    await expect(setTournamentTeams(id, [b.id, c.id])).rejects.toThrow(/Stars is playing Match 1 right now/);
    await s.send("abandon", {});
    await setTournamentTeams(id, [b.id, c.id]);
    expect((await listFixtures({ tournamentId: id })).map((f) => f.id)).toEqual([m2.id]);
    expect((await getTournament(id))!.teamIds).toEqual([b.id, c.id]);
    await setTournamentTeams(id, [b.id, c.id, a.id]);
    expect((await getTournament(id))!.teamIds).toEqual([b.id, c.id, a.id]);
  });

  it("deletes a tournament with played matches; teams and players stay", async () => {
    const { id, teams } = await cup();
    const m1 = await addFixture(id, { stage: "League", sideA: team(teams[0].id), sideB: team(teams[1].id) }, ADMIN);
    await playQuickMatch(new TestScorer(m1.id), teams[0], teams[1], "B");
    await deleteTournament(id);
    const c = await cols();
    expect(await c.tournaments.countDocuments({ _id: id })).toBe(0);
    expect(await c.matches.countDocuments({ tournamentId: id })).toBe(0);
    expect(await c.teams.countDocuments()).toBe(3);
    expect(await c.players.countDocuments()).toBe(12);
  });
});
