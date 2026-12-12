import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, TestScorer, event, playQuickMatch, runs, teamWithPlayers } from "@/test/factory";
import { pointsTable } from "@/domain/stats";
import { createFriendly, addFixture } from "./fixtures";
import { getMatch, toMatchData } from "./matches";
import { applyMatchEvents, getScorerMatch } from "./scoring";
import { createTournament } from "./tournaments";
import { updatePlayer } from "./players";

setupTestDb();

async function friendly() {
  const a = await teamWithPlayers("Stars", 4);
  const b = await teamWithPlayers("Kings", 4);
  const { id } = await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
  return { id, a, b };
}

async function started() {
  const f = await friendly();
  const s = new TestScorer(f.id);
  await s.send("start", { tossWinnerId: f.a.id, tossDecision: "bat", playingXi: { [f.a.id]: f.a.players.slice(0, 3), [f.b.id]: f.b.players.slice(0, 3) } });
  await s.send("crease", { strikerId: f.a.players[0], nonStrikerId: f.a.players[1], bowlerId: f.b.players[0] });
  return { ...f, s };
}

describe("applyMatchEvents", () => {
  it("start fills player names; ScorerMatch has squads and no event ids", async () => {
    const { id, a, s } = await started();
    const m = (await getMatch(id))!;
    expect(m.status).toBe("live");
    expect(m.playerNames[a.players[0]]).toBe("Stars P1");
    expect(m.version).toBe(s.version);
    expect(m.lastScorer?.username).toBe("admin");
    const sm = (await getScorerMatch(id))!;
    expect(sm.squads[a.id].map((p) => p.name)).toEqual(["Stars P1", "Stars P2", "Stars P3", "Stars P4"]);
    expect(sm).not.toHaveProperty("appliedEventIds");
    expect(sm.version).toBe(2);
  });

  it("is idempotent: the same event id twice is applied once", async () => {
    const { id, s } = await started();
    const ev = s.build("ball", runs(4));
    const r1 = await applyMatchEvents(id, { baseVersion: s.version, events: [ev] }, ADMIN);
    expect(r1).toMatchObject({ status: 200, body: { ok: true, version: 3, applied: [ev.id] } });
    const r2 = await applyMatchEvents(id, { baseVersion: s.version, events: [ev] }, ADMIN);
    expect(r2).toMatchObject({ status: 200, body: { ok: true, version: 3, applied: [], duplicate: true } });
    const m = (await getMatch(id))!;
    expect(m.innings[0].balls).toHaveLength(1);
    expect(m.version).toBe(3);
  });

  it("a stale seq gets 409 with the server match", async () => {
    const { id, s } = await started();
    await s.send("ball", runs(1));
    const stale = event("ball", runs(2), s.version - 1);
    const r = await applyMatchEvents(id, { baseVersion: s.version - 1, events: [stale] }, ADMIN);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ ok: false, code: "conflict", version: s.version });
    expect((r.body as { match: { innings: unknown[] } }).match.innings).toHaveLength(1);
  });

  it("an invalid 2nd event gives 422 and the 1st is committed", async () => {
    const { id, s, a } = await started();
    const good = s.build("ball", runs(1));
    const bad = s.build("crease", { strikerId: a.players[0], nonStrikerId: a.players[0] }, 1);
    const r = await applyMatchEvents(id, { baseVersion: s.version, events: [good, bad] }, ADMIN);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ ok: false, code: "invalid", rejectedEventId: bad.id, applied: [good.id], version: 3 });
    expect((await getMatch(id))!.innings[0].balls).toHaveLength(1);
    // only an invalid event → 422, nothing applied
    const r2 = await applyMatchEvents(id, { baseVersion: 3, events: [event("startInnings", {}, 3)] }, ADMIN);
    expect(r2).toMatchObject({ status: 422, body: { applied: [], version: 3 } });
  });

  it("concurrent writers on the same version: one 200, one 409", async () => {
    const { id, s } = await started();
    const [r1, r2] = await Promise.all([
      applyMatchEvents(id, { baseVersion: s.version, events: [s.build("ball", runs(1))] }, ADMIN),
      applyMatchEvents(id, { baseVersion: s.version, events: [s.build("ball", runs(4))] }, ADMIN),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const m = (await getMatch(id))!;
    expect(m.innings[0].balls).toHaveLength(1);
    expect(m.version).toBe(3);
  });

  it("undo uses the slow path (whole innings) and restores the crease", async () => {
    const { id, s, a } = await started();
    await s.send("ball", runs(1));
    const m1 = (await getMatch(id))!;
    expect(m1.innings[0].strikerId).toBe(a.players[1]);
    await s.send("undo", { ballId: m1.innings[0].balls[0].id });
    const m2 = (await getMatch(id))!;
    expect(m2.innings[0].balls).toHaveLength(0);
    expect(m2.innings[0].strikerId).toBe(a.players[0]);
    expect(m2.appliedEventIds).toHaveLength(4);
  });

  it("404 for an unknown match; a rename during a live match does not cause a conflict", async () => {
    expect((await applyMatchEvents("nope", { baseVersion: 0, events: [event("swap", {}, 0)] }, ADMIN)).status).toBe(404);
    const { id, a, s } = await started();
    await updatePlayer(a.players[0], { name: "Kasun" });
    await s.send("ball", runs(2));
    expect((await getMatch(id))!.playerNames[a.players[0]]).toBe("Kasun");
  });

  it("addPlayer creates a guest player doc in that team", async () => {
    const { id, a, s } = await started();
    const guestId = "guest-player-1";
    await s.send("addPlayer", { teamId: a.id, playerId: guestId, name: "Uncle Sunil", as: "playing" });
    const sm = (await getScorerMatch(id))!;
    expect(sm.squads[a.id].some((p) => p.id === guestId && p.name === "Uncle Sunil")).toBe(true);
    expect(sm.playerNames[guestId]).toBe("Uncle Sunil");
  });
});

describe("results feed the points table", () => {
  it("a win gives points and NRR; a walkover gives points but no NRR", async () => {
    const a = await teamWithPlayers("Titans", 4);
    const b = await teamWithPlayers("Lions", 4);
    const c = await teamWithPlayers("Legends", 4);
    const { id: tid } = await createTournament({ name: "Mothers", rules: QUICK_RULES, teamIds: [a.id, b.id, c.id] }, ADMIN);
    const m1 = await addFixture(tid, { stage: "League", sideA: { kind: "team", teamId: a.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    const m2 = await addFixture(tid, { stage: "League", sideA: { kind: "team", teamId: c.id }, sideB: { kind: "team", teamId: b.id } }, ADMIN);
    await playQuickMatch(new TestScorer(m1.id), a, b, "A");
    const w = new TestScorer(m2.id);
    await w.send("walkover", { winnerTeamId: c.id });
    const docs = [(await getMatch(m1.id))!, (await getMatch(m2.id))!];
    expect(docs[1].result?.method).toBe("walkover");
    const rows = pointsTable([a.id, b.id, c.id], docs.map(toMatchData), { win: 2, tie: 1, noResult: 1, loss: 0, walkoverWin: 2, walkoverLoss: 0 });
    const byId = Object.fromEntries(rows.map((r) => [r.teamId, r]));
    expect(byId[a.id]).toMatchObject({ played: 1, won: 1, points: 2 });
    expect(byId[a.id].nrr).toBeGreaterThan(0);
    expect(byId[c.id]).toMatchObject({ played: 1, won: 1, points: 2, nrr: 0, ballsFaced: 0 });
    expect(byId[b.id]).toMatchObject({ played: 2, lost: 2, points: 0 });
    expect(byId[b.id].ballsFaced).toBe(6); // only the played match counts for NRR
  });
});
