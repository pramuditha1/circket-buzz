import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, TestScorer, playQuickMatch, runs, teamWithPlayers } from "@/test/factory";
import { cols } from "@/db/collections";
import { addFixture, createFriendly, createGroupMatches, defaultRound, deleteFixture, deleteFriendly, updateFixture } from "./fixtures";
import { getMatch, listFixtures } from "./matches";
import { syncTournamentSlots } from "./progression";
import { applyMatchEvents } from "./scoring";
import { createTournament, deleteTournament, getTournament, setGroups, updateTournament } from "./tournaments";
import { defaultMatchRules } from "@/domain/defaults";

setupTestDb();

async function fourTeamCup() {
  const teams = await Promise.all(["Ninjas", "Panthers", "Falcons", "Sharks"].map((n) => teamWithPlayers(n, 4)));
  const { id } = await createTournament(
    { name: "SR League - Kids", rules: QUICK_RULES, teamIds: teams.map((t) => t.id), groups: [{ name: "A", teamIds: teams.map((t) => t.id) }] },
    ADMIN,
  );
  return { id, teams };
}

describe("fixtures", () => {
  it("round numbers from stage labels", () => {
    expect([defaultRound("Group A"), defaultRound("Quarter Final"), defaultRound("Semi Final"), defaultRound("Final"), defaultRound("Plate")]).toEqual([1, 2, 3, 4, 1]);
  });

  it("creates group matches idempotently with unique increasing match numbers", async () => {
    const { id } = await fourTeamCup();
    expect(await createGroupMatches(id, "A")).toEqual({ created: 6, skipped: 0 });
    expect(await createGroupMatches(id, "A")).toEqual({ created: 0, skipped: 6 });
    const fx = await listFixtures({ tournamentId: id });
    expect(fx.map((f) => f.matchNo)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(fx.every((f) => f.groupName === "A" && f.stage === "Group A" && f.round === 1)).toBe(true);
    expect((await getTournament(id))!.nextMatchNo).toBe(7);
    expect(await createGroupMatches(id, "A", { double: true })).toEqual({ created: 6, skipped: 6 });
  });

  it("adds knockout matches from earlier rounds only", async () => {
    const { id, teams } = await fourTeamCup();
    const sf1 = await addFixture(id, { stage: "Semi Final", sideA: { kind: "team", teamId: teams[0].id }, sideB: { kind: "team", teamId: teams[1].id } }, ADMIN);
    const sf2 = await addFixture(id, { stage: "Semi Final", sideA: { kind: "team", teamId: teams[2].id }, sideB: { kind: "tbd" } }, ADMIN);
    expect([sf1.matchNo, sf2.matchNo]).toEqual([1, 2]);
    await expect(
      addFixture(id, { stage: "Semi Final", sideA: { kind: "from", fromMatchNo: 1, take: "winner" }, sideB: { kind: "tbd" } }, ADMIN),
    ).rejects.toThrow(/earlier column/);
    await expect(
      addFixture(id, { stage: "Final", sideA: { kind: "from", fromMatchNo: 9, take: "winner" }, sideB: { kind: "tbd" } }, ADMIN),
    ).rejects.toThrow(/no Match 9/);
    const fin = await addFixture(
      id,
      { stage: "Final", sideA: { kind: "from", fromMatchNo: 1, take: "winner" }, sideB: { kind: "from", fromMatchNo: 2, take: "winner" } },
      ADMIN,
    );
    const finDoc = (await getMatch(fin.id))!;
    expect(finDoc.sideA).toMatchObject({ teamId: null, name: "Winner of Match 1" });
    expect(finDoc.round).toBe(4);
    // can't move a match after the ones that take a team from it
    await expect(updateFixture(sf1.id, { round: 4 }, ADMIN)).rejects.toThrow(/earlier column/);
    await updateFixture(sf2.id, { sideB: { kind: "team", teamId: teams[3].id }, venue: "Ground 2" }, ADMIN);
    expect((await getMatch(sf2.id))!.sideB).toMatchObject({ teamId: teams[3].id, name: "Sharks" });
    await expect(
      addFixture(id, { stage: "Group A", sideA: { kind: "team", teamId: teams[0].id }, sideB: { kind: "team", teamId: teams[0].id } }, ADMIN),
    ).rejects.toThrow(/itself/);
    // deleting a match the final takes a team from turns that side into "To be decided"
    await deleteFixture(sf1.id, ADMIN);
    expect((await getMatch(fin.id))!.sideA).toMatchObject({ source: { kind: "tbd" }, teamId: null });
    expect((await getMatch(fin.id))!.sideB).toMatchObject({ source: { kind: "from", fromMatchNo: 2 } });
    await deleteFixture(fin.id, ADMIN);
    expect(await getMatch(fin.id)).toBeNull();
  });

  it("groups must use tournament teams, one group per team", async () => {
    const { id, teams } = await fourTeamCup();
    await expect(setGroups(id, [{ name: "A", teamIds: [teams[0].id] }, { name: "B", teamIds: [teams[0].id] }])).rejects.toThrow(/only one group/);
    const other = await teamWithPlayers("Outsiders", 2);
    await expect(setGroups(id, [{ name: "A", teamIds: [other.id] }])).rejects.toThrow(/not in this tournament/);
  });

  it("friendlies: create, score, delete", async () => {
    const a = await teamWithPlayers("Stars", 4);
    const b = await teamWithPlayers("Kings", 4);
    const { id } = await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
    const m = (await getMatch(id))!;
    expect(m).toMatchObject({ tournamentId: null, matchNo: null, stage: "Friendly", status: "scheduled", version: 0 });
    const s = new TestScorer(id);
    await s.send("start", { tossWinnerId: a.id, tossDecision: "bowl", playingXi: { [a.id]: a.players.slice(0, 2), [b.id]: b.players.slice(0, 2) } });
    await deleteFriendly(id, ADMIN);
    expect(await getMatch(id)).toBeNull();
  });

  it("a tournament with only scheduled matches is deleted with its matches", async () => {
    const { id } = await fourTeamCup();
    await createGroupMatches(id, "A");
    const [first] = await listFixtures({ tournamentId: id });
    const m = (await getMatch(first.id))!;
    const s = new TestScorer(first.id);
    await s.send("start", {
      tossWinnerId: m.sideA.teamId!,
      tossDecision: "bat",
      playingXi: { [m.sideA.teamId!]: [], [m.sideB.teamId!]: [] },
    }).catch(() => {});
    // the start above is invalid (empty lists): still scheduled → deletable
    const { tournaments } = await cols();
    expect((await getMatch(first.id))!.status).toBe("scheduled");
    await deleteTournament(id);
    expect(await tournaments.countDocuments()).toBe(0);
    expect(await listFixtures({ tournamentId: id })).toEqual([]);
  });
});

describe("progression", () => {
  it("winner fills the final; undo clears it; a started dependent is untouched with a warning", async () => {
    const { id, teams } = await fourTeamCup();
    const [A, B, C, D] = teams;
    const sf1 = await addFixture(id, { stage: "Semi Final", sideA: { kind: "team", teamId: A.id }, sideB: { kind: "team", teamId: B.id } }, ADMIN);
    const sf2 = await addFixture(id, { stage: "Semi Final", sideA: { kind: "team", teamId: C.id }, sideB: { kind: "team", teamId: D.id } }, ADMIN);
    const fin = await addFixture(
      id,
      { stage: "Final", sideA: { kind: "from", fromMatchNo: sf1.matchNo, take: "winner" }, sideB: { kind: "from", fromMatchNo: sf2.matchNo, take: "winner" } },
      ADMIN,
    );
    const third = await addFixture(
      id,
      { stage: "Third place", round: 4, sideA: { kind: "from", fromMatchNo: sf1.matchNo, take: "loser" }, sideB: { kind: "from", fromMatchNo: sf2.matchNo, take: "loser" } },
      ADMIN,
    );

    const s1 = new TestScorer(sf1.id);
    await playQuickMatch(s1, A, B, "B");
    let f = (await getMatch(fin.id))!;
    expect(f.sideA).toMatchObject({ teamId: B.id, name: "Panthers" });
    expect((await getMatch(third.id))!.sideA.teamId).toBe(A.id);
    expect((await getTournament(id))!.status).toBe("live");

    // undo the winning six → SF1 reopens → final slot cleared
    const sf1Doc = (await getMatch(sf1.id))!;
    const last = sf1Doc.innings[1].balls.at(-1)!;
    const r = await applyMatchEvents(sf1.id, { baseVersion: s1.version, events: [s1.build("undo", { ballId: last.id })] }, ADMIN);
    expect(r.status).toBe(200);
    s1.version = (r.body as { version: number }).version;
    f = (await getMatch(fin.id))!;
    expect(f.sideA).toMatchObject({ teamId: null, name: "Winner of Match 1" });

    // finish SF1 again (B wins), SF2 (C wins), start the final, then undo SF1's last ball
    await s1.send("ball", runs(6));
    const s2 = new TestScorer(sf2.id);
    await playQuickMatch(s2, C, D, "A");
    f = (await getMatch(fin.id))!;
    expect([f.sideA.teamId, f.sideB.teamId]).toEqual([B.id, C.id]);
    const sf = new TestScorer(fin.id);
    sf.version = f.version; // slot fills bumped the final's version; the scorer loads it first
    await sf.send("start", { tossWinnerId: B.id, tossDecision: "bat", playingXi: { [B.id]: B.players.slice(0, 3), [C.id]: C.players.slice(0, 3) } });
    const lastAgain = (await getMatch(sf1.id))!.innings[1].balls.at(-1)!;
    const r2 = await applyMatchEvents(sf1.id, { baseVersion: s1.version, events: [s1.build("undo", { ballId: lastAgain.id })] }, ADMIN);
    expect(r2.status).toBe(200);
    expect((r2.body as { warnings?: string[] }).warnings?.[0]).toMatch(/Match 3 already started/);
    expect((await getMatch(fin.id))!.sideA.teamId).toBe(B.id);
    // idempotent
    const again = await syncTournamentSlots(id);
    expect(again.changed).toEqual([]);
  });
});

describe("tournament rules reach scheduled matches key by key (AC-13)", () => {
  it("keeps per-match overrides and leaves started matches alone", async () => {
    const a = await teamWithPlayers("Stars", 4);
    const b = await teamWithPlayers("Kings", 4);
    const rules = defaultMatchRules(6, 8);
    const { id } = await createTournament({ name: "Fathers", rules, teamIds: [a.id, b.id] }, ADMIN);
    const sides = { sideA: { kind: "team" as const, teamId: a.id }, sideB: { kind: "team" as const, teamId: b.id } };
    const plain = await addFixture(id, { stage: "League", ...sides }, ADMIN);
    const short = await addFixture(id, { stage: "League", ...sides, rules: { oversPerInnings: 4 } }, ADMIN);
    const started = await addFixture(id, { stage: "League", ...sides }, ADMIN);
    await new TestScorer(started.id).send("start", {
      tossWinnerId: a.id,
      tossDecision: "bat",
      playingXi: { [a.id]: a.players.slice(0, 2), [b.id]: b.players.slice(0, 2) },
    });
    expect((await getMatch(short.id))!.rules.oversPerInnings).toBe(4);

    await updateTournament(id, { rules: { ...rules, oversPerInnings: 8, wideRuns: 2 } });
    expect((await getMatch(plain.id))!.rules).toMatchObject({ oversPerInnings: 8, wideRuns: 2 });
    expect((await getMatch(short.id))!.rules).toMatchObject({ oversPerInnings: 4, wideRuns: 2 });
    expect((await getMatch(started.id))!.rules).toMatchObject({ oversPerInnings: 6, wideRuns: 1 });
    expect((await getTournament(id))!.rules).toMatchObject({ oversPerInnings: 8, wideRuns: 2 });
  });
});
