import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, TestScorer, playQuickMatch, teamWithPlayers } from "@/test/factory";
import { loadPublicLive, listPublicMatches, loadPublicTournament } from "@/server/public/loaders";
import { addFixture, createFriendly } from "./fixtures";
import { getMatch, listFixtures } from "./matches";
import { isKnockoutStage, tableFilter } from "./tables";
import { createTournament } from "./tournaments";

setupTestDb();

describe("points tables count league/group matches only (AC-41, R-TBL-02)", () => {
  it("no groups: a knockout between table teams is not counted", async () => {
    const a = await teamWithPlayers("Titans", 4);
    const b = await teamWithPlayers("Lions", 4);
    const { id } = await createTournament({ name: "Mothers", rules: QUICK_RULES, teamIds: [a.id, b.id] }, ADMIN);
    const league = await addFixture(id, { stage: "League", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    // A Semi Final / Final picked by hand (team sides, no "Winner of"): still a knockout.
    const fin = await addFixture(id, { stage: "Final", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    await playQuickMatch(new TestScorer(league.id), a, b, "A");
    const f = new TestScorer(fin.id);
    f.version = (await getMatch(fin.id))!.version;
    await playQuickMatch(f, a, b, "B");
    const t = (await loadPublicTournament(id))!;
    expect(t.tables).toHaveLength(1);
    const rows = Object.fromEntries(t.tables[0].rows.map((r) => [r.teamId, r]));
    expect(rows[a.id]).toMatchObject({ played: 1, won: 1, points: 2 });
    expect(rows[b.id]).toMatchObject({ played: 1, lost: 1, points: 0 });
  });

  it("groups: only that group's matches count; knockouts never do", async () => {
    const [a, b] = await Promise.all([teamWithPlayers("Ninjas", 4), teamWithPlayers("Sharks", 4)]);
    const { id } = await createTournament(
      { name: "Kids", rules: QUICK_RULES, teamIds: [a.id, b.id], groups: [{ name: "A", teamIds: [a.id, b.id] }] },
      ADMIN,
    );
    const g = await addFixture(id, { stage: "Group A", groupName: "A", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    const sf = await addFixture(id, { stage: "Semi Final", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    await playQuickMatch(new TestScorer(g.id), a, b, "B");
    const s = new TestScorer(sf.id);
    s.version = (await getMatch(sf.id))!.version;
    await playQuickMatch(s, a, b, "B");
    const t = (await loadPublicTournament(id))!;
    expect(t.tables[0].groupName).toBe("A");
    expect(t.tables[0].rows.find((r) => r.teamId === b.id)).toMatchObject({ played: 1, won: 1, points: 2 });
  });

  it("the rule itself", () => {
    expect(["Final", "Semi Final", "Quarter Final", "Third place", "Eliminator"].every(isKnockoutStage)).toBe(true);
    expect(["League", "Group A", "Round 1", "Friendly"].some(isKnockoutStage)).toBe(false);
    const side = (teamId: string) => ({ source: { kind: "team" as const, teamId }, teamId, name: teamId });
    const from = { source: { kind: "from" as const, fromMatchNo: 1, take: "winner" as const }, teamId: "x", name: "x" };
    const ms = [
      { groupName: null, round: 1, stage: "League", sideA: side("a"), sideB: side("b") },
      { groupName: null, round: 2, stage: "Round 2", sideA: side("a"), sideB: side("b") },
      { groupName: null, round: 2, stage: "Playoff match", sideA: from, sideB: side("b") },
    ];
    const f = tableFilter({ groups: [] }, ms);
    expect(ms.map(f.league)).toEqual([true, false, false]);
  });
});

describe("fixture order: live first, then by time with no-time last, then round, then match no", () => {
  it("applies to the live list, public match lists and admin fixtures", async () => {
    const a = await teamWithPlayers("Stars", 4);
    const b = await teamWithPlayers("Kings", 4);
    const { id } = await createTournament({ name: "Fathers", rules: QUICK_RULES, teamIds: [a.id, b.id] }, ADMIN);
    const sides = { sideA: { kind: "team" as const, teamId: a.id }, sideB: { kind: "team" as const, teamId: b.id } };
    const base = Date.parse("2026-12-13T08:00:00Z");
    const noTime = await addFixture(id, { stage: "League", ...sides }, ADMIN); // #1
    const late = await addFixture(id, { stage: "League", ...sides, scheduledAt: new Date(base + 2 * 3600e3).toISOString() }, ADMIN); // #2
    const early = await addFixture(id, { stage: "League", ...sides, scheduledAt: new Date(base + 3600e3).toISOString() }, ADMIN); // #3
    const noTime2 = await addFixture(id, { stage: "League", ...sides }, ADMIN); // #4
    const live = await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
    await new TestScorer(live.id).send("start", {
      tossWinnerId: a.id,
      tossDecision: "bat",
      playingXi: { [a.id]: a.players.slice(0, 2), [b.id]: b.players.slice(0, 2) },
    });

    const want = [early.id, late.id, noTime.id, noTime2.id];
    const l = await loadPublicLive();
    expect(l.live.map((c) => c.id)).toEqual([live.id]);
    expect(l.upcoming.map((c) => c.id)).toEqual(want);
    expect((await listPublicMatches()).map((c) => c.id)).toEqual([live.id, ...want]);
    expect((await listFixtures({ tournamentId: id })).map((f) => f.id)).toEqual(want);
    expect((await listFixtures({})).map((f) => f.id)).toEqual([live.id, ...want]);
  });
});
