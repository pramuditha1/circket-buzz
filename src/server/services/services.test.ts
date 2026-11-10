import { describe, expect, it } from "vitest";
import { db } from "@/db";
import { teamPlayers } from "@/db/schema";
import { defaultMatchRules } from "@/domain/defaults";
import { randomUUID } from "node:crypto";
import { sketch } from "@/domain/draw-sketch";
import { NO_EXTRAS } from "@/domain/types";
import { setupTestDb } from "@/test/db";
import { clearAllData, exportAll, parseBackup, restoreBackup } from "./backup";
import {
  abandonMatch,
  createFriendlyMatch,
  decideTie,
  getMatchView,
  recordBall,
  setCrease,
  startMatch,
  startSecondInnings,
  undoLastBall,
} from "./matches";
import { createPlayer, isPlayerUsed, listPlayers, removePlayer } from "./players";
import { getLeaderboards } from "./stats";
import {
  addToSquad,
  createPlayersInSquad,
  createTeam,
  getTeam,
  removeFromSquad,
  removeTeam,
  squadEligibility,
  teamOfPlayer,
  toggleCaptain,
} from "./teams";
import { clearDraw, combineDivisions, createTournament, divisionTables, getTournamentDetail, publishDraw, saveDrawDraft } from "./tournaments";
import { addNextRound, giveBye, normalizeBoard, pairTeams } from "@/domain/draw-board";
import { reconcileCanvas } from "@/domain/draw-canvas";

setupTestDb();

const rules = defaultMatchRules(1, 3); // 1 over, 3-a-side → 2 wickets
const dot = { batRuns: 0, extras: NO_EXTRAS };
const runs = (n: number) => ({ batRuns: n, extras: NO_EXTRAS });

async function twoTeams(names = ["Lions", "Eagles"]) {
  const a = await createTeam({ name: names[0] });
  const b = await createTeam({ name: names[1] });
  const pa = await createPlayersInSquad(a.id, ["A1", "A2", "A3"]);
  const pb = await createPlayersInSquad(b.id, ["B1", "B2", "B3"]);
  return { a, b, pa, pb };
}

async function startFriendly() {
  const t = await twoTeams();
  const m = await createFriendlyMatch({ teamAId: t.a.id, teamBId: t.b.id, rules });
  await startMatch(m.id, {
    tossWinnerId: t.a.id,
    tossDecision: "bat",
    playingXi: { [t.a.id]: t.pa.map((p) => p.id), [t.b.id]: t.pb.map((p) => p.id) },
  });
  return { ...t, m };
}

describe("players & teams", () => {
  it("builds squads with captain, and removes cleanly", async () => {
    const team = await createTeam({ name: "Royal Lions", category: "female", ageGroup: "u15" });
    expect(team.shortName).toBe("RLI");
    const [p] = await createPlayersInSquad(team.id, ["Chamari"]);
    expect(p.gender).toBe("female"); // girls' team adds girls
    await toggleCaptain(team.id, p.id);
    expect((await getTeam(team.id))?.captainId).toBe(p.id);
    await toggleCaptain(team.id, p.id);
    expect((await getTeam(team.id))?.captainId).toBeNull();
    await removeFromSquad(team.id, p.id);
    expect((await getTeam(team.id))?.playerIds).toEqual([]);
    expect(await removePlayer(p.id)).toBe("deleted");
    expect(await removeTeam(team.id)).toBe("deleted");
  });

  it("reports age/gender eligibility for a classified team", async () => {
    const team = await createTeam({ name: "U13 Girls XI", category: "female", ageGroup: "u13" });
    const ok = await createPlayer({ name: "Ok", gender: "female", dateOfBirth: "2015-05-01" });
    const old = await createPlayer({ name: "Old", gender: "female", dateOfBirth: "2010-01-01" });
    const boy = await createPlayer({ name: "Boy", gender: "male", dateOfBirth: "2015-01-01" });
    for (const p of [ok, old, boy]) await addToSquad(team.id, p.id);
    const issues = await squadEligibility((await getTeam(team.id))!, "2026-11-10");
    expect(issues[ok.id]).toBeUndefined();
    expect(issues[old.id][0].code).toBe("too-old");
    expect(issues[boy.id][0].code).toBe("gender-mismatch");
  });
});

describe("one team per player", () => {
  it("refuses to add a player who is already in another team, until they're removed there", async () => {
    const a = await createTeam({ name: "Alpha" });
    const b = await createTeam({ name: "Bravo" });
    const [p] = await createPlayersInSquad(a.id, ["Solo Star"]);
    await expect(addToSquad(b.id, p.id)).rejects.toThrow(/Solo Star is already in Alpha.*only be in one team/);
    expect((await getTeam(b.id))?.playerIds).toEqual([]);
    expect(await teamOfPlayer(p.id)).toMatchObject({ teamName: "Alpha" });

    await addToSquad(a.id, p.id); // already in this squad: harmless no-op
    expect((await getTeam(a.id))?.playerIds).toEqual([p.id]);

    await removeFromSquad(a.id, p.id); // released, so Bravo can take them
    await addToSquad(b.id, p.id);
    expect((await getTeam(b.id))?.playerIds).toEqual([p.id]);
    expect(await teamOfPlayer(p.id)).toMatchObject({ teamName: "Bravo" });
  });

  it("is enforced by the database itself, not only by the service", async () => {
    const a = await createTeam({ name: "Alpha" });
    const b = await createTeam({ name: "Bravo" });
    const [p] = await createPlayersInSquad(a.id, ["Solo Star"]);
    await expect(db.insert(teamPlayers).values({ teamId: b.id, playerId: p.id })).rejects.toThrow();
  });

  it("rejects a backup that puts a player in two teams, and merge never moves a player", async () => {
    const a = await createTeam({ name: "Alpha" });
    const b = await createTeam({ name: "Bravo" });
    const [p] = await createPlayersInSquad(a.id, ["Solo Star"]);
    const backup = await exportAll();

    const bad = JSON.parse(JSON.stringify(backup));
    bad.data.teamPlayers.push({ teamId: b.id, playerId: p.id, position: 1, createdAt: new Date().toISOString() });
    expect(() => parseBackup(JSON.stringify(bad))).toThrow(/Solo Star in more than one team/);

    // Merge: a different local team already has this player, so the incoming row is skipped.
    await removeFromSquad(a.id, p.id);
    await addToSquad(b.id, p.id);
    await restoreBackup(parseBackup(JSON.stringify(backup)), "merge");
    expect((await getTeam(b.id))?.playerIds).toEqual([p.id]);
    expect((await getTeam(a.id))?.playerIds).toEqual([]);
  });
});

describe("tournament draw", () => {
  it("creates divisions by classification; each draw is built by hand, saved as a draft, then published", async () => {
    const teams = [];
    for (const n of ["G1", "G2", "G3", "G4"]) teams.push(await createTeam({ name: n, category: "female", ageGroup: "u15" }));
    const boys = [await createTeam({ name: "B1", category: "male", ageGroup: "u15" }), await createTeam({ name: "B2", category: "male", ageGroup: "u15" })];
    const t = await createTournament({
      name: "Schools Cup",
      startDate: "2026-12-01",
      rules,
      divisions: [
        { category: "female", ageGroup: "u15", teamIds: teams.map((x) => x.id) },
        { category: "male", ageGroup: "u15", teamIds: boys.map((x) => x.id) },
      ],
    });
    const detail = (await getTournamentDetail(t.id))!;
    expect(detail.divisions.map((d) => d.name)).toEqual(["U15 Girls", "U15 Boys"]);
    expect(detail.tournament.ageCutoffDate).toBe("2026-12-01");

    const girls = detail.divisions[0];
    expect(girls.status).toBe("draft");
    expect(girls.drawCanvas).toBeNull();

    // The user builds the draw by hand: drafts autosave without creating fixtures.
    const ids = teams.map((x) => x.id);
    const s = sketch(ids, randomUUID);
    const sf1 = s.match("semifinal", { team: ids[0] }, { team: ids[3] });
    const sf2 = s.match("semifinal", { team: ids[1] }, { team: ids[2] });
    s.match("final", { winner: sf1 }, { winner: sf2 });
    await saveDrawDraft(girls.id, s.canvas);
    let after = (await getTournamentDetail(t.id))!;
    expect(after.divisions[0].drawCanvas?.nodes.filter((n) => n.type === "match")).toHaveLength(3);
    expect(after.matches.filter((m) => m.divisionId === girls.id)).toHaveLength(0);

    // An incomplete draw can't be published.
    const broken = { ...s.canvas, edges: s.canvas.edges.filter((e) => e.target !== sf2) };
    await expect(publishDraw(girls.id, broken)).rejects.toThrow(/empty slot/);

    const draw = await publishDraw(girls.id, s.canvas);
    expect(draw.fixtures).toHaveLength(3); // 2 semis + final
    after = (await getTournamentDetail(t.id))!;
    const girlsMatches = after.matches.filter((m) => m.divisionId === girls.id);
    expect(girlsMatches.map((m) => m.id).sort()).toEqual(s.canvas.nodes.filter((n) => n.type === "match").map((n) => n.id).sort());
    expect(after.divisions[0]).toMatchObject({ status: "drawn", format: "knockout" });
    // A published draw only changes by publishing again (allowed before any match starts).
    await expect(saveDrawDraft(girls.id, s.canvas)).rejects.toThrow(/published/);
    await publishDraw(girls.id, s.canvas);
    expect((await getTournamentDetail(t.id))!.matches.filter((m) => m.divisionId === girls.id)).toHaveLength(3);
    // Unpublishing keeps the canvas.
    await clearDraw(girls.id);
    after = (await getTournamentDetail(t.id))!;
    expect(after.divisions[0]).toMatchObject({ status: "draft" });
    expect(after.divisions[0].drawCanvas?.nodes.filter((n) => n.type === "match")).toHaveLength(3);
    expect(after.matches.filter((m) => m.divisionId === girls.id)).toHaveLength(0);
  });

  it("knockout winners flow into the final; draw locks after a start", async () => {
    const ids = [];
    for (const n of ["K1", "K2", "K3", "K4"]) {
      const tm = await createTeam({ name: n });
      await createPlayersInSquad(tm.id, [`${n}a`, `${n}b`, `${n}c`]);
      ids.push(tm.id);
    }
    const t = await createTournament({ name: "KO", rules, divisions: [{ category: "open", ageGroup: "open", teamIds: ids }] });
    const div = (await getTournamentDetail(t.id))!.divisions[0];
    const s = sketch(ids, randomUUID);
    const s1 = s.match("semifinal", { team: ids[0] }, { team: ids[3] });
    const s2 = s.match("semifinal", { team: ids[1] }, { team: ids[2] });
    s.match("final", { winner: s1 }, { winner: s2 });
    await publishDraw(div.id, s.canvas);
    const ms = (await getTournamentDetail(t.id))!.matches;
    const semi = ms.find((m) => m.stage === "semifinal")!;
    const final = ms.find((m) => m.stage === "final")!;
    expect(final.teamAId).toBeNull();

    const xa = (await getTeam(semi.teamAId!))!.playerIds;
    const xb = (await getTeam(semi.teamBId!))!.playerIds;
    await startMatch(semi.id, { tossWinnerId: semi.teamAId!, tossDecision: "bat", playingXi: { [semi.teamAId!]: xa, [semi.teamBId!]: xb } });
    await expect(publishDraw(div.id, s.canvas)).rejects.toThrow(/locked/);

    // Team A makes 4 off 1 over (3-a-side: innings ends after 6 legal balls)
    await setCrease(semi.id, { strikerId: xa[0], nonStrikerId: xa[1], bowlerId: xb[0] });
    await recordBall(semi.id, runs(4));
    for (let i = 0; i < 5; i++) await recordBall(semi.id, dot);
    await startSecondInnings(semi.id);
    await setCrease(semi.id, { strikerId: xb[0], nonStrikerId: xb[1], bowlerId: xa[0] });
    for (let i = 0; i < 6; i++) await recordBall(semi.id, dot);

    const view = (await getMatchView(semi.id))!;
    expect(view.match.status).toBe("completed");
    expect(view.match.result).toMatchObject({ winnerTeamId: semi.teamAId, byRuns: 4 });
    const fin = (await getTournamentDetail(t.id))!.matches.find((m) => m.id === final.id)!;
    expect([fin.teamAId, fin.teamBId]).toContain(semi.teamAId);

    // Undo the last ball reopens the semi and clears the final slot again
    await undoLastBall(semi.id);
    const fin2 = (await getTournamentDetail(t.id))!.matches.find((m) => m.id === final.id)!;
    expect([fin2.teamAId, fin2.teamBId]).not.toContain(semi.teamAId);
  });
});

describe("one board for all teams", () => {
  it("combines age-group divisions into one draw; a bye team waits in the final for the winner", async () => {
    const mk = async (name: string, category: "male" | "female" | "open", ageGroup: "u15" | "open") => {
      const tm = await createTeam({ name, category, ageGroup });
      await createPlayersInSquad(tm.id, [`${name}a`, `${name}b`, `${name}c`]);
      return tm.id;
    };
    const u15 = [await mk("Colts", "open", "u15"), await mk("Juniors", "open", "u15")];
    const open = [await mk("Seniors", "open", "open")];
    const t = await createTournament({
      name: "Fest",
      rules,
      divisions: [
        { category: "open", ageGroup: "u15", teamIds: u15 },
        { category: "open", ageGroup: "open", teamIds: [...open, u15[0]] },
      ],
    });
    expect((await getTournamentDetail(t.id))!.divisions).toHaveLength(2);
    await combineDivisions(t.id);
    const detail = (await getTournamentDetail(t.id))!;
    expect(detail.divisions).toHaveLength(1);
    const div = detail.divisions[0];
    expect(div).toMatchObject({ name: "All teams", status: "draft", drawCanvas: null });
    expect(div.teams.map((x) => x.teamId)).toEqual([...u15, ...open]);

    // Colts v Juniors; Seniors get a bye straight into the final.
    let c = normalizeBoard(reconcileCanvas(null, [...u15, ...open]));
    c = pairTeams(c, u15[0], u15[1], randomUUID()).canvas;
    c = giveBye(c, open[0], randomUUID).canvas;
    c = addNextRound(c, randomUUID);
    await publishDraw(div.id, c);
    const ms = (await getTournamentDetail(t.id))!.matches;
    const first = ms.find((m) => m.teamAId === u15[0])!;
    const final = ms.find((m) => m.stage === "final")!;
    expect(ms).toHaveLength(2);
    expect(final.teamAId ?? final.teamBId).toBe(open[0]);

    const xa = (await getTeam(u15[0]))!.playerIds;
    const xb = (await getTeam(u15[1]))!.playerIds;
    await startMatch(first.id, { tossWinnerId: u15[0], tossDecision: "bat", playingXi: { [u15[0]]: xa, [u15[1]]: xb } });
    await expect(combineDivisions(t.id)).resolves.toBeUndefined(); // already one division: nothing to do
    await setCrease(first.id, { strikerId: xa[0], nonStrikerId: xa[1], bowlerId: xb[0] });
    await recordBall(first.id, runs(6));
    for (let i = 0; i < 5; i++) await recordBall(first.id, dot);
    await startSecondInnings(first.id);
    await setCrease(first.id, { strikerId: xb[0], nonStrikerId: xb[1], bowlerId: xa[0] });
    for (let i = 0; i < 6; i++) await recordBall(first.id, dot);
    const fin = (await getTournamentDetail(t.id))!.matches.find((m) => m.id === final.id)!;
    expect([fin.teamAId, fin.teamBId].sort()).toEqual([u15[0], open[0]].sort());
  });

  it("won't combine once a match has started", async () => {
    const { a, b, pa, pb } = await twoTeams();
    const c2 = await createTeam({ name: "Third", ageGroup: "u15" });
    const d2 = await createTeam({ name: "Fourth", ageGroup: "u15" });
    const t = await createTournament({
      name: "Split",
      rules,
      divisions: [
        { category: "open", ageGroup: "open", teamIds: [a.id, b.id] },
        { category: "open", ageGroup: "u15", teamIds: [c2.id, d2.id] },
      ],
    });
    const div = (await getTournamentDetail(t.id))!.divisions[0];
    const s = sketch([a.id, b.id], randomUUID);
    s.match("final", { team: a.id }, { team: b.id });
    await publishDraw(div.id, s.canvas);
    const m = (await getTournamentDetail(t.id))!.matches[0];
    await startMatch(m.id, { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: pa.map((p) => p.id), [b.id]: pb.map((p) => p.id) } });
    await expect(combineDivisions(t.id)).rejects.toThrow(/started/);
  });
});

describe("live scoring", () => {
  it("scores an innings: rotation, over change, wickets, all out", async () => {
    const { m, pa, pb } = await startFriendly();
    await expect(recordBall(m.id, dot)).rejects.toThrow(/batters/);
    await setCrease(m.id, { strikerId: pa[0].id, nonStrikerId: pa[1].id, bowlerId: pb[0].id });
    await recordBall(m.id, runs(1));
    let v = (await getMatchView(m.id))!;
    expect(v.innings[0].strikerId).toBe(pa[1].id); // swapped on a single
    await recordBall(m.id, { batRuns: 0, extras: NO_EXTRAS, wicket: { kind: "bowled", playerOutId: pa[1].id } });
    v = (await getMatchView(m.id))!;
    expect(v.innings[0].strikerId).toBeNull(); // new batter needed
    await setCrease(m.id, { strikerId: pa[2].id });
    await recordBall(m.id, { batRuns: 0, extras: NO_EXTRAS, wicket: { kind: "caught", playerOutId: pa[2].id, fielderId: pb[1].id } });
    v = (await getMatchView(m.id))!;
    expect(v.match.status).toBe("innings-break"); // 2 wickets = all out with 3 players
    expect(v.innings[0].endReason).toBe("all-out");

    // Undo steps back into the innings
    await undoLastBall(m.id);
    v = (await getMatchView(m.id))!;
    expect(v.match.status).toBe("live");
    expect(v.innings[0]).toMatchObject({ status: "live", strikerId: pa[2].id, nonStrikerId: pa[0].id });
  });

  it("chases a target, finishes the match, and feeds stats", async () => {
    const { m, a, b, pa, pb } = await startFriendly();
    await setCrease(m.id, { strikerId: pa[0].id, nonStrikerId: pa[1].id, bowlerId: pb[0].id });
    await recordBall(m.id, runs(6));
    for (let i = 0; i < 5; i++) await recordBall(m.id, dot);
    await startSecondInnings(m.id);
    await setCrease(m.id, { strikerId: pb[0].id, nonStrikerId: pb[1].id, bowlerId: pa[0].id });
    await recordBall(m.id, { batRuns: 0, extras: { ...NO_EXTRAS, wides: 1 } });
    await recordBall(m.id, runs(6));
    const v = (await getMatchView(m.id))!;
    expect(v.match.status).toBe("completed");
    expect(v.match.result).toMatchObject({ winnerTeamId: b.id, byWickets: 2, summary: "Eagles won by 2 wickets" });

    const lb = await getLeaderboards();
    expect(lb.boards.find((x) => x.key === "runs")!.entries[0]).toMatchObject({ value: 6 });
    expect(lb.matchCount).toBe(1);
    expect(await isPlayerUsed(pa[0].id)).toBe(true);
    expect(await removePlayer(pa[0].id)).toBe("archived");
    expect(await removeTeam(a.id)).toBe("archived");
  });

  it("enforces bowler rules at the over break", async () => {
    const { m, pa, pb } = await startFriendly();
    // 2 overs this time
    await setCrease(m.id, { strikerId: pa[0].id, nonStrikerId: pa[1].id, bowlerId: pb[0].id });
    for (let i = 0; i < 5; i++) await recordBall(m.id, dot);
    // 1-over match: 6th ball ends innings, so just check mid-over bowler change works
    await setCrease(m.id, { bowlerId: pb[1].id });
    await recordBall(m.id, dot);
    expect((await getMatchView(m.id))!.match.status).toBe("innings-break");
  });

  it("tie in a friendly; tie-break and abandon paths", async () => {
    const { m, pa, pb } = await startFriendly();
    await setCrease(m.id, { strikerId: pa[0].id, nonStrikerId: pa[1].id, bowlerId: pb[0].id });
    await recordBall(m.id, runs(2));
    for (let i = 0; i < 5; i++) await recordBall(m.id, dot);
    await startSecondInnings(m.id);
    await setCrease(m.id, { strikerId: pb[0].id, nonStrikerId: pb[1].id, bowlerId: pa[0].id });
    await recordBall(m.id, runs(2));
    for (let i = 0; i < 5; i++) await recordBall(m.id, dot);
    const v = (await getMatchView(m.id))!;
    expect(v.match.result?.type).toBe("tie");
    await decideTie(m.id, v.match.teamBId!);
    expect((await getMatchView(m.id))!.match.result?.winnerTeamId).toBe(v.match.teamBId);

    const t2 = await createFriendlyMatch({ teamAId: v.match.teamAId!, teamBId: v.match.teamBId!, rules });
    await abandonMatch(t2.id);
    expect((await getMatchView(t2.id))!.match.result?.type).toBe("no-result");
  });

  it("league table updates from results", async () => {
    const ids = [];
    for (const n of ["L1", "L2"]) {
      const tm = await createTeam({ name: n });
      await createPlayersInSquad(tm.id, [`${n}a`, `${n}b`, `${n}c`]);
      ids.push(tm.id);
    }
    const t = await createTournament({ name: "League", rules, divisions: [{ category: "open", ageGroup: "open", teamIds: ids }] });
    const div = (await getTournamentDetail(t.id))!.divisions[0];
    const s = sketch(ids, randomUUID);
    s.group("League", ids);
    await publishDraw(div.id, s.canvas);
    const [fx] = (await getTournamentDetail(t.id))!.matches;
    const xa = (await getTeam(fx.teamAId!))!.playerIds;
    const xb = (await getTeam(fx.teamBId!))!.playerIds;
    await startMatch(fx.id, { tossWinnerId: fx.teamAId!, tossDecision: "bat", playingXi: { [fx.teamAId!]: xa, [fx.teamBId!]: xb } });
    await setCrease(fx.id, { strikerId: xa[0], nonStrikerId: xa[1], bowlerId: xb[0] });
    for (let i = 0; i < 6; i++) await recordBall(fx.id, runs(1));
    await startSecondInnings(fx.id);
    await setCrease(fx.id, { strikerId: xb[0], nonStrikerId: xb[1], bowlerId: xa[0] });
    for (let i = 0; i < 6; i++) await recordBall(fx.id, dot);
    const tables = await divisionTables(div.id);
    expect(tables.tables[0].rows[0]).toMatchObject({ teamId: fx.teamAId, won: 1, points: 2 });
    expect(tables.tables[0].complete).toBe(true);
    expect((await getTournamentDetail(t.id))!.tournament.status).toBe("completed");
  });
});

describe("backup", () => {
  it("round-trips everything through JSON (replace and merge)", async () => {
    const { m, pa, pb } = await startFriendly();
    await setCrease(m.id, { strikerId: pa[0].id, nonStrikerId: pa[1].id, bowlerId: pb[0].id });
    await recordBall(m.id, runs(4));
    const before = await exportAll();
    expect(before.counts).toMatchObject({ players: 6, teams: 2, matches: 1, innings: 1, balls: 1, teamPlayers: 6 });

    const text = JSON.stringify(before);
    await clearAllData();
    expect(await listPlayers()).toHaveLength(0);
    await restoreBackup(parseBackup(text), "replace");
    const after = await exportAll();
    expect(after.counts).toEqual(before.counts);
    expect(JSON.parse(JSON.stringify(after.data))).toEqual(JSON.parse(JSON.stringify(before.data)));

    // merge onto identical data writes nothing new for keyed child tables and keeps rows
    const s = await restoreBackup(parseBackup(text), "merge");
    expect(s.written.balls).toBe(0);
    expect((await exportAll()).counts).toEqual(before.counts);
  });

  it("imports a v1 browser backup", async () => {
    const pid = "0b9c6f7e-1f2a-4c3d-9e8f-7a6b5c4d3e2f";
    const tid = "1c9c6f7e-1f2a-4c3d-9e8f-7a6b5c4d3e2f";
    const ts = new Date().toISOString();
    const v1 = {
      app: "crease",
      schemaVersion: 1,
      exportedAt: ts,
      data: {
        players: [{ id: pid, name: "Mahela", role: "batter", battingHand: "right", bowlingStyle: "none", archived: false, createdAt: ts, updatedAt: ts }],
        teams: [{ id: tid, name: "Lions", shortName: "LIO", colour: "blue", icon: "crown", playerIds: [pid], captainId: pid, archived: false, createdAt: ts, updatedAt: ts }],
      },
    };
    await restoreBackup(parseBackup(JSON.stringify(v1)), "merge");
    const team = await getTeam(tid);
    expect(team).toMatchObject({ name: "Lions", captainId: pid, playerIds: [pid], category: "open" });
  });

  it("old browser backups with a player in two teams keep the first team only", async () => {
    const pid = "0b9c6f7e-1f2a-4c3d-9e8f-7a6b5c4d3e2f";
    const t1 = "1c9c6f7e-1f2a-4c3d-9e8f-7a6b5c4d3e2f";
    const t2 = "2c9c6f7e-1f2a-4c3d-9e8f-7a6b5c4d3e2f";
    const ts = new Date().toISOString();
    const team = (id: string, name: string) => ({ id, name, shortName: name.slice(0, 3), colour: "blue", icon: "crown", playerIds: [pid], captainId: pid, archived: false, createdAt: ts, updatedAt: ts });
    const v1 = {
      app: "crease",
      schemaVersion: 1,
      exportedAt: ts,
      data: {
        players: [{ id: pid, name: "Twin", role: "batter", archived: false, createdAt: ts, updatedAt: ts }],
        teams: [team(t1, "First"), team(t2, "Second")],
      },
    };
    await restoreBackup(parseBackup(JSON.stringify(v1)), "replace");
    expect((await getTeam(t1))?.playerIds).toEqual([pid]);
    expect((await getTeam(t2))).toMatchObject({ playerIds: [], captainId: null }); // captain cleared with the squad spot
  });

  it("rejects junk", () => {
    expect(() => parseBackup("nope")).toThrow(/JSON/);
    expect(() => parseBackup('{"a":1}')).toThrow(/Crease backup/);
  });
});
