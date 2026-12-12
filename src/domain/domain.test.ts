import { describe, expect, it } from "vitest";
import { ageOn, classificationLabel, eligibilityIssues, groupByClassification } from "./classification";
import { bowlerOverLimit, bowlingFeasibilityIssue, defaultMatchRules, lastBatterCanBat } from "./defaults";
import { roundRobin } from "./draw";
import { H, compileDraw, connect, connectionError, matchLabels, reconcileCanvas, teamNodeId, type DrawCanvas } from "./draw-canvas";
import { addMatch, addNextRound, canAddNextRound, giveBye, pairTeams, addTeamToGroup, byeTeamIds, clearSlot, layoutBoard, normalizeBoard, placedTeamIds, removeNode, setSlot, slotChoices, stageFor } from "./draw-board";
import { sketch } from "./draw-sketch";
import {
  ballLabel,
  blockedBowlers,
  chaseText,
  creaseAfterBall,
  deriveInnings,
  deriveResult,
  dismissalText,
  suggestRevisedTarget,
  validateBall,
  type BallInput,
} from "./scoring";
import { aggregatePlayerStats, leaderboard, pointsTable, type MatchData } from "./stats";
import { NO_EXTRAS, type BallEvent, type Extras, type Wicket } from "./types";

const rules = defaultMatchRules(2, 6); // 2 overs, 6-a-side → 5 wickets

let seq = 0;
function ball(p: Partial<Omit<BallEvent, "extras">> & { extras?: Partial<Extras>; w?: Wicket } = {}): BallEvent {
  return {
    seq: ++seq,
    strikerId: p.strikerId ?? "A",
    nonStrikerId: p.nonStrikerId === undefined ? "B" : p.nonStrikerId,
    bowlerId: p.bowlerId ?? "X",
    batRuns: p.batRuns ?? 0,
    extras: { ...NO_EXTRAS, ...p.extras },
    wicket: p.w ?? p.wicket ?? null,
    freeHit: p.freeHit,
  };
}

let idn = 0;
const newId = () => `m${++idn}`;

describe("scoring: extras and totals", () => {
  it("counts wides and no-balls as extras, not legal balls", () => {
    const s = deriveInnings(
      [
        ball({ batRuns: 4 }),
        ball({ extras: { wides: 1 } }),
        ball({ extras: { wides: 3 } }), // wide + 2 run
        ball({ batRuns: 4, extras: { noBalls: 1 } }),
        ball({ extras: { legByes: 2 } }),
        ball({ extras: { byes: 1 } }),
      ],
      { rules },
    );
    expect(s.runs).toBe(4 + 1 + 3 + 5 + 2 + 1);
    expect(s.legalBalls).toBe(3);
    expect(s.overs).toBe("0.3");
    expect(s.extras.total).toBe(1 + 3 + 1 + 2 + 1);
    const a = s.batting.find((c) => c.playerId === "A")!;
    expect(a.runs).toBe(8); // 4 + 4 off the no-ball
    expect(a.balls).toBe(4); // wides aren't faced; no-ball and byes are
    expect(a.fours).toBe(2);
    const x = s.bowling[0];
    expect(x.runs).toBe(4 + 1 + 3 + 5); // byes/leg-byes not charged
    expect(x.legalBalls).toBe(3);
    expect(x.wides).toBe(2);
    expect(x.noBalls).toBe(1);
  });

  it("detects a maiden and the end of an over", () => {
    const balls = Array.from({ length: 6 }, () => ball({ extras: { legByes: 0 } }));
    const s = deriveInnings(balls, { rules });
    expect(s.bowling[0].maidens).toBe(1);
    expect(s.overs).toBe("1.0");
    expect(s.thisOver).toEqual([]);
    expect(s.lastOverBowlerId).toBe("X");
  });

  it("credits bowler wickets but not run-outs; retired hurt is not a wicket", () => {
    const s = deriveInnings(
      [
        ball({ w: { kind: "caught", playerOutId: "A", fielderId: "F" } }),
        ball({ strikerId: "C", w: { kind: "run-out", playerOutId: "B", fielderId: "G" } }),
        ball({ strikerId: "C", nonStrikerId: "D", w: { kind: "retired-hurt", playerOutId: "C" } }),
      ],
      { rules },
    );
    expect(s.wickets).toBe(2);
    expect(s.bowling[0].wickets).toBe(1);
    expect(s.fallOfWickets.map((f) => f.playerOutId)).toEqual(["A", "B"]);
    expect(s.batting.find((c) => c.playerId === "C")!.retiredHurt).toBe(true);
  });

  it("ends the innings on all out, overs, or target", () => {
    const allOut = deriveInnings(
      ["A", "B", "C", "D", "E"].map((id) => ball({ strikerId: id, w: { kind: "bowled", playerOutId: id } })),
      { rules },
    );
    expect(allOut.isAllOut).toBe(true);
    expect(allOut.completionReason).toBe("all-out");

    const smallXi = deriveInnings([ball({ w: { kind: "bowled", playerOutId: "A" } })], { rules, battingXiSize: 2 });
    expect(smallXi.isAllOut).toBe(true);

    const overs = deriveInnings(Array.from({ length: 12 }, () => ball({ batRuns: 1 })), { rules });
    expect(overs.completionReason).toBe("overs");

    const chase = deriveInnings([ball({ batRuns: 6 }), ball({ batRuns: 6 })], { rules, target: 10 });
    expect(chase.isTargetReached).toBe(true);
    expect(chase.runsNeeded).toBe(0);
  });

  it("flags the next ball as a free hit after a no-ball", () => {
    expect(deriveInnings([ball({ extras: { noBalls: 1 } })], { rules }).nextBallIsFreeHit).toBe(true);
    expect(deriveInnings([ball({ extras: { noBalls: 1 } })], { rules: { ...rules, freeHit: false } }).nextBallIsFreeHit).toBe(false);
  });
});

describe("scoring: crease", () => {
  it("swaps strike on odd runs and at the end of the over", () => {
    expect(creaseAfterBall(ball({ batRuns: 1 }), 1, rules)).toMatchObject({ strikerId: "B", nonStrikerId: "A", bowlerId: "X" });
    expect(creaseAfterBall(ball({ batRuns: 2 }), 1, rules)).toMatchObject({ strikerId: "A", nonStrikerId: "B" });
    // single off the last ball: swap twice → original striker faces the next over
    expect(creaseAfterBall(ball({ batRuns: 1 }), 6, rules)).toMatchObject({ strikerId: "A", nonStrikerId: "B", bowlerId: null, overComplete: true });
    // wide + 1 run swaps; wide alone doesn't, and doesn't end an over
    expect(creaseAfterBall(ball({ extras: { wides: 2 } }), 6, rules)).toMatchObject({ strikerId: "B", overComplete: false });
    expect(creaseAfterBall(ball({ extras: { wides: 1 } }), 6, rules)).toMatchObject({ strikerId: "A" });
  });

  it("leaves the dismissed batter's end empty", () => {
    expect(creaseAfterBall(ball({ w: { kind: "bowled", playerOutId: "A" } }), 1, rules)).toMatchObject({ strikerId: null, nonStrikerId: "B" });
    // run out going for the 2nd after completing one: crossed once, non-striker end now has A
    const c = creaseAfterBall(ball({ batRuns: 1, w: { kind: "run-out", playerOutId: "A" } }), 1, rules);
    expect(c).toMatchObject({ strikerId: "B", nonStrikerId: null });
  });

  it("validates impossible deliveries", () => {
    const crease = { strikerId: "A", nonStrikerId: "B", bowlerId: "X" };
    const ok: BallInput = { batRuns: 1, extras: NO_EXTRAS };
    expect(validateBall(ok, crease, false)).toBeNull();
    expect(validateBall(ok, { ...crease, bowlerId: null }, false)).toMatch(/bowler/);
    expect(validateBall({ batRuns: 1, extras: { ...NO_EXTRAS, wides: 1 } }, crease, false)).toMatch(/wide/);
    expect(validateBall({ batRuns: 0, extras: NO_EXTRAS, wicket: { kind: "bowled", playerOutId: "A" } }, crease, true)).toMatch(/free hit/);
    expect(validateBall({ batRuns: 0, extras: NO_EXTRAS, wicket: { kind: "caught", playerOutId: "A" } }, crease, false)).toMatch(/catch/);
    expect(validateBall({ batRuns: 0, extras: NO_EXTRAS, wicket: { kind: "bowled", playerOutId: "B" } }, crease, false)).toMatch(/non-striker/);
  });

  it("labels balls and dismissals", () => {
    expect(ballLabel(ball({ batRuns: 4 }))).toBe("4");
    expect(ballLabel(ball({ extras: { wides: 1 } }))).toBe("wd");
    expect(ballLabel(ball({ batRuns: 4, extras: { noBalls: 1 } }))).toBe("nb4");
    expect(ballLabel(ball({ w: { kind: "bowled", playerOutId: "A" } }))).toBe("W");
    const name = (id?: string | null) => (id ? id.toLowerCase() : "?");
    expect(dismissalText({ kind: "caught", bowlerId: "X", fielderId: "X" }, false, name)).toBe("c & b x");
    expect(dismissalText({ kind: "caught", bowlerId: "X", fielderId: "F" }, false, name)).toBe("c f b x");
    expect(dismissalText(null, false, name)).toBe("not out");
  });
});

describe("scoring: result", () => {
  const sum = (runs: number, wickets = 0) =>
    deriveInnings(
      [
        ...Array.from({ length: wickets }, (_, i) => ball({ strikerId: `P${i}`, w: { kind: "bowled", playerOutId: `P${i}` } })),
        ball({ batRuns: runs }),
      ],
      { rules },
    );
  it("wins by runs, by wickets, and ties", () => {
    expect(deriveResult({ teamId: "t1", teamName: "Lions", summary: sum(6) }, { teamId: "t2", teamName: "Eagles", summary: sum(4) })).toMatchObject({
      winnerTeamId: "t1",
      byRuns: 2,
      summary: "Lions won by 2 runs",
    });
    expect(deriveResult({ teamId: "t1", teamName: "Lions", summary: sum(4) }, { teamId: "t2", teamName: "Eagles", summary: sum(6, 2) })).toMatchObject({
      winnerTeamId: "t2",
      byWickets: 3,
    });
    expect(deriveResult({ teamId: "t1", teamName: "L", summary: sum(5) }, { teamId: "t2", teamName: "E", summary: sum(5) }).type).toBe("tie");
  });
});

describe("draw", () => {
  it("round robin: everyone meets once, no team twice in a round, byes for odd counts", () => {
    const teams = ["a", "b", "c", "d", "e"];
    const rr = roundRobin(teams, { double: false, stage: "league", newId });
    expect(rr.fixtures).toHaveLength(10);
    const pairs = new Set(rr.fixtures.map((f) => [f.teamAId, f.teamBId].sort().join("-")));
    expect(pairs.size).toBe(10);
    for (let r = 1; r <= rr.rounds; r++) {
      const inRound = rr.fixtures.filter((f) => f.round === r).flatMap((f) => [f.teamAId, f.teamBId]);
      expect(new Set(inRound).size).toBe(inRound.length);
    }
    expect(rr.byes).toHaveLength(5);
    expect(roundRobin(teams, { double: true, stage: "league", newId }).fixtures).toHaveLength(20);
  });

});

describe("manual draw canvas", () => {
  const compile = (c: DrawCanvas, teamIds: string[]) => compileDraw(c, { teamIds, newId, teamName: (id) => id.toUpperCase() });
  const errorsOf = (c: DrawCanvas, teamIds: string[]) => compile(c, teamIds).issues.filter((i) => i.level === "error").map((i) => i.message);

  it("compiles a hand-built knockout: semis, final and a third-place match", () => {
    const teams = ["t1", "t2", "t3", "t4"];
    const s = sketch(teams, newId);
    const sf1 = s.match("semifinal", { team: "t1" }, { team: "t4" });
    const sf2 = s.match("semifinal", { team: "t2" }, { team: "t3" });
    const final = s.match("final", { winner: sf1 }, { winner: sf2 });
    const third = s.match("round", { loser: sf1 }, { loser: sf2 }, "3rd place play-off");
    const d = compile(s.canvas, teams);
    expect(d.issues).toEqual([]);
    expect(d.format).toBe("knockout");
    expect(d.fixtures).toHaveLength(4);
    const byId = new Map(d.fixtures.map((f) => [f.id, f]));
    expect([byId.get(sf1)!.label, byId.get(sf2)!.label]).toEqual(["Semi-final 1", "Semi-final 2"]);
    expect(byId.get(sf1)).toMatchObject({ round: 1, teamAId: "t1", teamBId: "t4" });
    expect(byId.get(final)).toMatchObject({ round: 2, label: "Final", teamAId: null, teamASource: { kind: "match", matchId: sf1, outcome: "winner" } });
    expect(byId.get(third)).toMatchObject({ label: "3rd place play-off", teamBSource: { kind: "match", matchId: sf2, outcome: "loser" } });
    expect(d.fixtures.map((f) => f.matchNo)).toEqual([1, 2, 3, 4]);
  });

  it("compiles groups into round robins, then group places into the knockout", () => {
    const teams = ["a1", "a2", "a3", "b1", "b2", "b3"];
    const s = sketch(teams, newId);
    const a = s.group("A", ["a1", "a2", "a3"]);
    const b = s.group("B", ["b1", "b2", "b3"]);
    const sf1 = s.match("semifinal", { group: a, position: 1 }, { group: b, position: 2 });
    const sf2 = s.match("semifinal", { group: b, position: 1 }, { group: a, position: 2 });
    s.match("final", { winner: sf1 }, { winner: sf2 });
    const d = compile(s.canvas, teams);
    expect(d.issues).toEqual([]);
    expect(d).toMatchObject({ format: "groups", groupCount: 2, qualifiersPerGroup: 2 });
    expect(d.groups).toEqual([
      { name: "A", teamIds: ["a1", "a2", "a3"] },
      { name: "B", teamIds: ["b1", "b2", "b3"] },
    ]);
    const group = d.fixtures.filter((f) => f.stage === "group");
    expect(group).toHaveLength(6);
    const semis = d.fixtures.filter((f) => f.stage === "semifinal");
    expect(semis.map((f) => f.teamASource)).toEqual([
      { kind: "group", group: "A", position: 1 },
      { kind: "group", group: "B", position: 1 },
    ]);
    // Knockout rounds come after every group round (3 teams → 3 rounds with byes).
    expect(Math.min(...semis.map((f) => f.round))).toBe(4);
    expect(d.fixtures.find((f) => f.stage === "final")!.round).toBe(5);
  });

  it("a single group with no matches is a league", () => {
    const s = sketch(["x", "y", "z"], newId, { doubleRoundRobin: true });
    s.group("League", ["x", "y", "z"]);
    const d = compile(s.canvas, ["x", "y", "z"]);
    expect(d.format).toBe("league");
    expect(d.fixtures).toHaveLength(6);
    expect(d.fixtures.every((f) => f.stage === "league" && f.groupName === undefined)).toBe(true);
  });

  it("reports empty slots, small groups, missing places, loops and unplaced teams", () => {
    const teams = ["p", "q", "r"];
    const s = sketch(teams, newId);
    const g = s.group("A", ["p"]);
    const m = s.match("final", { group: g, position: 3 }, { team: "q" });
    const errs = errorsOf(s.canvas, teams);
    expect(errs).toContain("Group A needs at least 2 teams.");
    expect(errs).toContain("Group A has no 3rd place.");
    const warnings = compile(s.canvas, teams).issues.filter((i) => i.level === "warning");
    expect(warnings.map((w) => w.message)).toEqual(["R isn't in the draw yet."]);

    // A slot left empty.
    const lone = sketch(teams, newId);
    lone.match("final", { team: "p" }, { team: "q" });
    const half = { ...lone.canvas, edges: lone.canvas.edges.filter((e) => e.targetHandle !== H.b) };
    expect(errorsOf(half, teams)).toEqual(["Final has an empty slot."]);

    // A loop can't be drawn, and a hand-edited one is still caught.
    expect(connectionError(s.canvas, { source: m, sourceHandle: H.winner, target: m, targetHandle: H.a })).toMatch(/itself/);
    const loop = sketch(["p", "q", "r", "s"], newId);
    const m1 = loop.match("round", { team: "p" }, { team: "q" });
    const m2 = loop.match("round", { winner: m1 }, { team: "r" });
    expect(connectionError(loop.canvas, { source: m2, sourceHandle: H.winner, target: m1, targetHandle: H.a })).toMatch(/loop/);
    const forced: DrawCanvas = {
      ...loop.canvas,
      edges: [...loop.canvas.edges.filter((e) => !(e.target === m1 && e.targetHandle === H.a)), { id: "x", source: m2, sourceHandle: H.winner, target: m1, targetHandle: H.a }],
    };
    expect(errorsOf(forced, ["p", "q", "r", "s"])).toContain("Matches form a loop: a match can't feed itself.");
    expect(errorsOf(reconcileCanvas(null, teams), teams)).toEqual(["Add a group or a match to start the draw."]);
  });

  it("connecting replaces what was there: slot input, used output, and a team's old group", () => {
    const s = sketch(["p", "q", "r"], newId);
    const g1 = s.group("A", ["p", "q"]);
    const g2 = s.group("B", ["r"]);
    const m = s.match("final", { team: "p" }, { team: "q" });
    let c = connect(s.canvas, { source: teamNodeId("r"), sourceHandle: H.out, target: m, targetHandle: H.a });
    expect(c.edges.filter((e) => e.target === m && e.targetHandle === H.a).map((e) => e.source)).toEqual([teamNodeId("r")]);
    c = connect(c, { source: teamNodeId("p"), sourceHandle: H.out, target: g2, targetHandle: H.in });
    expect(c.edges.filter((e) => e.source === teamNodeId("p") && (e.target === g1 || e.target === g2)).map((e) => e.target)).toEqual([g2]);
    expect(connectionError(c, { source: teamNodeId("q"), sourceHandle: H.out, target: m, targetHandle: H.a })).toMatch(/itself/);
    expect(connectionError(c, { source: g1, sourceHandle: H.pos(1), target: g2, targetHandle: H.in })).toMatch(/match slot/);
  });

  it("labels matches even while the draw is incomplete, and keeps team nodes in sync", () => {
    const s = sketch(["p", "q"], newId);
    const a = s.match("semifinal", { team: "p" }, { team: "q" });
    const b = s.match("semifinal", { team: "p" }, { team: "q" });
    const labels = matchLabels(s.canvas);
    expect([labels.get(a)!.label, labels.get(b)!.label]).toEqual(["Semi-final 1", "Semi-final 2"]);
    const synced = reconcileCanvas(s.canvas, ["q", "new"]);
    expect(synced.nodes.filter((n) => n.type === "team").map((n) => n.id)).toEqual([teamNodeId("q"), teamNodeId("new")]);
    expect(synced.edges.some((e) => e.source === teamNodeId("p"))).toBe(false);
  });
});

describe("draw board", () => {
  const teams = ["t1", "t2", "t3", "t4", "t5", "t6"];
  const fresh = () => normalizeBoard(reconcileCanvas(null, teams));
  const compile = (c: DrawCanvas) => compileDraw(c, { teamIds: teams, newId, teamName: (id) => id.toUpperCase() });

  it("pairs teams, gives a bye, and feeds winners into later stages", () => {
    let c = fresh();
    c = addMatch(c, "m1");
    c = addMatch(c, "m2");
    c = setSlot(c, "m1", "a", { team: "t1" }).canvas;
    c = setSlot(c, "m1", "b", { team: "t2" }).canvas;
    c = setSlot(c, "m2", "a", { team: "t3" }).canvas;
    c = setSlot(c, "m2", "b", { team: "t4" }).canvas;
    c = addNextRound(c, () => "sf1"); // winner m1 v winner m2
    c = giveBye(c, "t5", () => "sf2").canvas;
    c = giveBye(c, "t6", () => "never").canvas; // joins t5's open slot
    c = addNextRound(c, () => "final");
    const d = compile(c);
    expect(d.issues).toEqual([]);
    const f = new Map(d.fixtures.map((x) => [x.id, x]));
    expect(f.get("m1")).toMatchObject({ stage: "quarterfinal", teamAId: "t1", teamBId: "t2", round: 1 });
    expect(f.get("sf1")).toMatchObject({ stage: "semifinal", teamAId: null, teamASource: { kind: "match", matchId: "m1", outcome: "winner" } });
    expect(f.get("sf2")).toMatchObject({ teamAId: "t5", teamBId: "t6" });
    expect(f.get("final")).toMatchObject({ stage: "final", teamASource: { kind: "match", matchId: "sf1" }, teamBSource: { kind: "match", matchId: "sf2" } });
    const col = layoutBoard(c);
    expect([col.get("m1")!.col, col.get("sf1")!.col, col.get("final")!.col]).toEqual([0, 1, 2]);
    expect(byeTeamIds(c)).toEqual(new Set(["t5", "t6"]));
    expect(canAddNextRound(c)).toBe(false);
  });

  it("winners fill the open slot next to a bye before new matches are made", () => {
    let c = fresh();
    c = pairTeams(c, "t1", "t2", "m1").canvas;
    c = pairTeams(c, "t3", "t4", "m2").canvas;
    expect(pairTeams(c, "t5", "t5", "x").error).toMatch(/itself/);
    // Two unlinked matches: neither is "the final" yet.
    expect([stageFor(c).get("m1"), stageFor(c).get("m2")]).toEqual(["round", "round"]);
    expect(pairTeams(c, "t1", "t5", "x").error).toMatch(/already in the draw/);
    c = giveBye(c, "t5", () => "r2a").canvas;
    c = addNextRound(c, () => "r2b");
    const into = (id: string) => c.edges.filter((e) => e.target === id).map((e) => e.source).sort();
    // m1's winner meets the team with the bye; m2's winner waits in a new match.
    expect(into("r2a")).toEqual(["m1", "team:t5"]);
    expect(into("r2b")).toEqual(["m2"]);
    c = setSlot(c, "r2b", "b", { team: "t6" }).canvas; // a second bye
    expect(byeTeamIds(c)).toEqual(new Set(["t5", "t6"]));
    expect(canAddNextRound(c)).toBe(true);
    c = addNextRound(c, () => "fin");
    expect(into("fin")).toEqual(["r2a", "r2b"]);
    expect(stageFor(c).get("fin")).toBe("final");
    expect(stageFor(c).get("r2a")).toBe("semifinal");
    expect(canAddNextRound(c)).toBe(false);
    expect(compileDraw(c, { teamIds: teams, newId }).issues).toEqual([]);
  });

  it("a team placed in a later round has a bye; moving a team out frees it", () => {
    let c = fresh();
    c = addMatch(c, "m1");
    c = setSlot(c, "m1", "a", { team: "t1" }).canvas;
    c = setSlot(c, "m1", "b", { team: "t2" }).canvas;
    c = addMatch(c, "fin");
    c = setSlot(c, "fin", "a", { winner: "m1" }).canvas;
    c = setSlot(c, "fin", "b", { team: "t3" }).canvas;
    expect([...byeTeamIds(c)]).toEqual(["t3"]);
    expect(compile(c).fixtures.find((x) => x.id === "fin")).toMatchObject({ stage: "final", teamBId: "t3" });
    expect(placedTeamIds(c)).toEqual(new Set(["t1", "t2", "t3"]));
    expect(slotChoices(c, "m1", "a").teams).toEqual(["t4", "t5", "t6"]);
    c = clearSlot(c, "fin", "b");
    expect(placedTeamIds(c).has("t3")).toBe(false);
    expect(slotChoices(c, "fin", "b").teams).toContain("t3");
  });

  it("refuses loops and the same team twice in one match, and removing a match frees its links", () => {
    let c = fresh();
    c = addMatch(c, "m1");
    c = addMatch(c, "m2");
    c = setSlot(c, "m1", "a", { team: "t1" }).canvas;
    c = setSlot(c, "m2", "a", { winner: "m1" }).canvas;
    expect(setSlot(c, "m1", "b", { winner: "m2" }).error).toMatch(/loop/);
    expect(setSlot(c, "m1", "b", { team: "t1" }).error).toMatch(/already in the draw/);
    expect(slotChoices(c, "m1", "b").winners).toEqual([]);
    c = removeNode(c, "m2");
    expect(c.edges.some((e) => e.source === "m1")).toBe(false);
    expect(slotChoices(c, "m1", "b").winners).toEqual([]);
  });

  it("offers group places and fills a group", () => {
    let c = fresh();
    c = { ...c, nodes: [...c.nodes, { id: "g", type: "group", position: { x: 0, y: 0 }, data: { name: "A" } }] };
    c = addTeamToGroup(c, "g", "t1").canvas;
    c = addTeamToGroup(c, "g", "t2").canvas;
    c = addMatch(c, "m1");
    expect(slotChoices(c, "m1", "a").groups).toEqual([{ id: "g", name: "A", positions: [1, 2] }]);
    expect(layoutBoard(c).get("m1")!.col).toBe(0);
    c = setSlot(c, "m1", "a", { group: "g", position: 1 }).canvas;
    expect(layoutBoard(c).get("m1")!.col).toBe(1);
  });
});

describe("classification", () => {
  it("computes age on a date", () => {
    expect(ageOn("2011-09-02", "2026-09-01")).toBe(14);
    expect(ageOn("2011-09-01", "2026-09-01")).toBe(15);
  });

  it("checks eligibility for girls' age-group teams", () => {
    const u15g = { category: "female" as const, ageGroup: "u15" as const };
    expect(eligibilityIssues({ gender: "female", dateOfBirth: "2012-01-01" }, u15g, "2026-09-01")).toEqual([]);
    expect(eligibilityIssues({ gender: "male", dateOfBirth: "2012-01-01" }, u15g, "2026-09-01")[0].code).toBe("gender-mismatch");
    expect(eligibilityIssues({ gender: "female", dateOfBirth: "2010-01-01" }, u15g, "2026-09-01")[0].code).toBe("too-old");
    expect(eligibilityIssues({ gender: null, dateOfBirth: null }, u15g, "2026-09-01").map((i) => i.code)).toEqual(["gender-unknown", "age-unknown"]);
    expect(eligibilityIssues({ gender: null, dateOfBirth: null }, { category: "open", ageGroup: "open" }, "2026-09-01")).toEqual([]);
  });

  it("labels and groups teams into divisions", () => {
    expect(classificationLabel("female", "u15")).toBe("U15 Girls");
    expect(classificationLabel("female", "open")).toBe("Open Women");
    expect(classificationLabel("open", "open")).toBe("Open");
    const b = groupByClassification([
      { id: "1", category: "open", ageGroup: "open" },
      { id: "2", category: "female", ageGroup: "u15" },
      { id: "3", category: "male", ageGroup: "u15" },
      { id: "4", category: "female", ageGroup: "u15" },
    ]);
    expect(b.map((x) => [x.name, x.teamIds])).toEqual([
      ["U15 Boys", ["3"]],
      ["U15 Girls", ["2", "4"]],
      ["Open", ["1"]],
    ]);
  });
});

describe("stats", () => {
  function match(id: string, aRuns: number, bRuns: number, opts: { aAllOut?: boolean } = {}): MatchData {
    const inn1Balls: BallEvent[] = [ball({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1", batRuns: aRuns })];
    if (opts.aAllOut) {
      for (const p of ["a1", "a2", "a3", "a4", "a5"])
        inn1Balls.push(ball({ strikerId: p, nonStrikerId: "a6", bowlerId: "b1", w: { kind: "caught", playerOutId: p, fielderId: "b2" } }));
    }
    const inn2Balls = [ball({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1", batRuns: bRuns })];
    const s1 = deriveInnings(inn1Balls, { rules });
    const s2 = deriveInnings(inn2Balls, { rules, target: s1.runs + 1 });
    return {
      id,
      status: "completed",
      rules,
      teamAId: "A",
      teamBId: "B",
      playingXi: null,
      result: deriveResult({ teamId: "A", teamName: "A", summary: s1 }, { teamId: "B", teamName: "B", summary: s2 }),
      innings: [
        { number: 1, battingTeamId: "A", bowlingTeamId: "B", target: null, oversLimit: null, balls: inn1Balls },
        { number: 2, battingTeamId: "B", bowlingTeamId: "A", target: s1.runs + 1, oversLimit: null, balls: inn2Balls },
      ],
    };
  }

  it("aggregates batting, bowling and fielding; ranks leaderboards", () => {
    const stats = [...aggregatePlayerStats([match("m1", 6, 4, { aAllOut: true }), match("m2", 4, 6)]).values()];
    const a1 = stats.find((s) => s.playerId === "a1")!;
    expect(a1.batting.runs).toBe(10);
    expect(a1.batting.highest).toBe(6);
    const b2 = stats.find((s) => s.playerId === "b2")!;
    expect(b2.fielding.catches).toBe(5);
    expect(leaderboard(stats, "fielding")[0]).toMatchObject({ playerId: "b2", value: 5 });
    expect(leaderboard(stats, "wickets")[0]).toMatchObject({ playerId: "b1", value: 5 });
    expect(leaderboard(stats, "bestBowling")[0].display).toBe("5/6"); // 6 conceded off the first ball
  });

  it("builds a points table with NRR (all-out charged full overs)", () => {
    const t = pointsTable(["A", "B"], [match("m1", 6, 4, { aAllOut: true })], { win: 2, tie: 1, noResult: 1, loss: 0 });
    const a = t.find((r) => r.teamId === "A")!;
    expect(a).toMatchObject({ played: 1, won: 1, points: 2, runsFor: 6, ballsFaced: 12 });
    // A: 6 runs / 2 overs = 3.0; conceded 4 off 1 ball = 24.0 → NRR -21
    expect(a.nrr).toBeCloseTo(3 - 24);
    expect(t[0].teamId).toBe("A");
  });
});

// ─── BA gaps (docs/v2/02-BUSINESS-RULES.md §3.6) ────────────────────────────

describe("BA gaps in scoring", () => {
  it("G-01/G-02: retirements are crease events — no ball, no ball faced, not a wicket (retired out is)", () => {
    const balls = [ball({ batRuns: 4 }), ball({ strikerId: "C", batRuns: 1 })];
    const s = deriveInnings(balls, {
      rules,
      retirements: [
        { playerId: "A", kind: "retired", afterSeq: balls[0].seq },
        { playerId: "C", kind: "retired-out", afterSeq: balls[1].seq },
      ],
    });
    expect(s).toMatchObject({ legalBalls: 2, wickets: 1, runs: 5 });
    const a = s.batting.find((c) => c.playerId === "A")!;
    expect(a).toMatchObject({ runs: 4, balls: 1, out: null, retired: "retired-not-out", hasRetired: true });
    expect(dismissalText(a.out, a.retired, (x) => x ?? "")).toBe("retired not out");
    expect(s.retiredBatterIds).toEqual(["A"]);
    expect(s.fallOfWickets.map((f) => f.playerOutId)).toEqual(["C"]);
    expect(s.bowling[0]).toMatchObject({ legalBalls: 2, wickets: 0 });
  });

  it("G-09: a retired-hurt batter who returns is not shown as retired hurt", () => {
    const b1 = ball({ batRuns: 2 });
    const later = ball({ strikerId: "A", nonStrikerId: "C", batRuns: 1 });
    const s = deriveInnings([b1, later], { rules, retirements: [{ playerId: "A", kind: "retired-hurt", afterSeq: b1.seq - 0 }] });
    // A retired after ball 1 and is back at the crease for the next ball
    const a = s.batting.find((c) => c.playerId === "A")!;
    expect(a).toMatchObject({ runs: 3, retiredHurt: false, retired: null, hasRetired: true });
    expect(dismissalText(a.out, a.retiredHurt, (x) => x ?? "")).toBe("not out");
    const stillOut = deriveInnings([b1], { rules, retirements: [{ playerId: "A", kind: "retired-hurt", afterSeq: b1.seq }] });
    expect(stillOut.batting.find((c) => c.playerId === "A")!.retiredHurt).toBe(true);
    const backNow = deriveInnings([b1], { rules, retirements: [{ playerId: "A", kind: "retired-hurt", afterSeq: b1.seq }], atCrease: ["A", "B"] });
    expect(backNow.batting.find((c) => c.playerId === "A")!.retiredHurt).toBe(false);
  });

  it("G-03: a batter alone never changes ends; all out = playing-list size with the rule on", () => {
    const alone = ball({ nonStrikerId: null, batRuns: 1 });
    expect(creaseAfterBall(alone, 6, rules)).toMatchObject({ strikerId: "A", nonStrikerId: null, overComplete: true, bowlerId: null });
    expect(validateBall({ batRuns: 0, extras: NO_EXTRAS }, { strikerId: "A", nonStrikerId: null, bowlerId: "X" }, false)).toMatch(/both batters/);
    expect(validateBall({ batRuns: 0, extras: NO_EXTRAS }, { strikerId: "A", nonStrikerId: null, bowlerId: "X" }, false, { allowAlone: true })).toBeNull();
    const lms = { ...rules, lastManStands: true };
    expect(deriveInnings([], { rules: lms, battingXiSize: 6 }).maxWickets).toBe(6);
    expect(deriveInnings([], { rules, battingXiSize: 6 }).maxWickets).toBe(5);
    expect(lastBatterCanBat({ lastManStands: false, lastBatterCanBat: true })).toBe(true);
  });

  it("G-04: revised target decides the result; win by wickets shows balls left", () => {
    const first = deriveInnings(Array.from({ length: 6 }, () => ball({ batRuns: 10 })), { rules }); // 60
    const chase = (runs: number, target: number) =>
      deriveInnings([ball({ strikerId: "K", nonStrikerId: "L", batRuns: runs })], { rules, target, oversLimit: 1 });
    const lions = { teamId: "t1", teamName: "Stars", summary: first };
    expect(suggestRevisedTarget(60, 6, 4)).toBe(41);
    expect(deriveResult(lions, { teamId: "t2", teamName: "Kings", summary: chase(44, 45) })).toMatchObject({ type: "tie", revisedTarget: true });
    expect(deriveResult(lions, { teamId: "t2", teamName: "Kings", summary: chase(43, 45) })).toMatchObject({
      winnerTeamId: "t1",
      byRuns: 1,
      summary: "Stars won by 1 run (revised target)",
    });
    expect(deriveResult(lions, { teamId: "t2", teamName: "Kings", summary: chase(45, 45) })).toMatchObject({
      winnerTeamId: "t2",
      byWickets: 5,
      ballsLeft: 5,
      summary: "Kings won by 5 wickets (5 balls left)",
    });
    expect(chaseText(chase(40, 45))).toBe("Need 5 runs off 5 balls");
  });

  it("G-05: the bowler who finishes a split over is blocked; no maiden; limit counts overs bowled in", () => {
    const over = [
      ...Array.from({ length: 3 }, () => ball({ bowlerId: "X" })),
      ...Array.from({ length: 3 }, () => ball({ bowlerId: "Y" })),
    ];
    const s = deriveInnings(over, { rules });
    expect(s.lastOverBowlerId).toBe("Y");
    expect(s.bowling.map((b) => [b.playerId, b.legalBalls, b.maidens, b.overCount])).toEqual([
      ["X", 3, 0, 1],
      ["Y", 3, 0, 1],
    ]);
    const blocked = blockedBowlers(s, { maxOversPerBowler: 1 });
    expect(Object.fromEntries(blocked)).toEqual({ X: "Bowled their 1 over", Y: "Bowled the last over" });
    // mid-over in over 2: last over's finisher is still blocked for a replacement
    const mid = deriveInnings([...over, ball({ bowlerId: "Z" })], { rules });
    expect(blockedBowlers(mid, { maxOversPerBowler: 2 }).get("Y")).toBe("Bowled the last over");
    expect(blockedBowlers(mid, { maxOversPerBowler: 2 }).has("Z")).toBe(false);
  });

  it("G-10: no runs on bowled/caught/lbw/stumped/hit wicket; hit wicket possible off a wide", () => {
    const crease = { strikerId: "A", nonStrikerId: "B", bowlerId: "X" };
    expect(validateBall({ batRuns: 6, extras: NO_EXTRAS, wicket: { kind: "bowled", playerOutId: "A" } }, crease, false)).toMatch(/No runs/);
    expect(validateBall({ batRuns: 0, extras: { ...NO_EXTRAS, byes: 1 }, wicket: { kind: "stumped", playerOutId: "A", fielderId: "K" } }, crease, false)).toMatch(/No runs/);
    expect(validateBall({ batRuns: 0, extras: { ...NO_EXTRAS, wides: 1 }, wicket: { kind: "hit-wicket", playerOutId: "A" } }, crease, false)).toBeNull();
    expect(validateBall({ batRuns: 1, extras: NO_EXTRAS, wicket: { kind: "run-out", playerOutId: "B" } }, crease, false)).toBeNull();
  });

  it("G-12: family defaults; auto bowler limit follows the overs", () => {
    const d = defaultMatchRules();
    expect(d).toMatchObject({ oversPerInnings: 6, playersPerSide: 8, maxOversPerBowler: 2, lastManStands: false, retireAtRuns: null });
    expect(bowlerOverLimit({ maxOversPerBowler: 0, oversPerInnings: 6 }, 4)).toBe(1);
    expect(bowlerOverLimit({ maxOversPerBowler: 3, oversPerInnings: 6 }, 4)).toBe(3);
    expect(bowlingFeasibilityIssue({ maxOversPerBowler: 1, oversPerInnings: 6, playersPerSide: 5 })).toBe("Not enough bowlers for 6 overs");
    expect(bowlingFeasibilityIssue(d)).toBeNull();
  });
});

describe("BA gaps in stats and table", () => {
  const pts = { win: 2, tie: 1, noResult: 1, loss: 0 };
  function played(id: string, a: string, b: string, aRuns: number, bRuns: number, extra: Partial<MatchData> = {}): MatchData {
    const i1 = [ball({ strikerId: `${a}1`, nonStrikerId: `${a}2`, bowlerId: `${b}1`, batRuns: aRuns })];
    const i2 = [ball({ strikerId: `${b}1`, nonStrikerId: `${b}2`, bowlerId: `${a}1`, batRuns: bRuns })];
    const s1 = deriveInnings(i1, { rules });
    const s2 = deriveInnings(i2, { rules, target: aRuns + 1 });
    return {
      id,
      status: "completed",
      rules,
      teamAId: a,
      teamBId: b,
      playingXi: null,
      result: deriveResult({ teamId: a, teamName: a, summary: s1 }, { teamId: b, teamName: b, summary: s2 }),
      innings: [
        { number: 1, battingTeamId: a, bowlingTeamId: b, target: null, oversLimit: null, balls: i1 },
        { number: 2, battingTeamId: b, bowlingTeamId: a, target: aRuns + 1, oversLimit: null, balls: i2 },
      ],
      ...extra,
    };
  }

  it("G-07: super-over innings (3/4) are excluded from player stats and NRR", () => {
    const m = played("m1", "A", "B", 6, 4);
    const so = { number: 3, battingTeamId: "B", bowlingTeamId: "A", target: null, oversLimit: 1, balls: [ball({ strikerId: "B1", nonStrikerId: "B2", bowlerId: "A1", batRuns: 6 })] };
    const withSo = { ...m, innings: [...m.innings, so] };
    const stats = aggregatePlayerStats([withSo]);
    expect(stats.get("B1")!.batting.runs).toBe(4);
    expect(pointsTable(["A", "B"], [withSo], pts)).toEqual(pointsTable(["A", "B"], [m], pts));
  });

  it("G-11: most fours board; short-format minimums for strike rate and economy", () => {
    const balls: BallEvent[] = [
      ...Array.from({ length: 10 }, () => ball({ strikerId: "p1", nonStrikerId: "p2", bowlerId: "q1", batRuns: 4 })),
      ...Array.from({ length: 6 }, () => ball({ strikerId: "p2", nonStrikerId: "p1", bowlerId: "q2", batRuns: 1 })),
    ];
    const m: MatchData = { id: "m", status: "live", rules, teamAId: "P", teamBId: "Q", playingXi: null, result: null, innings: [{ number: 1, battingTeamId: "P", bowlingTeamId: "Q", target: null, oversLimit: null, balls }] };
    const stats = [...aggregatePlayerStats([m]).values()];
    expect(leaderboard(stats, "fours")[0]).toMatchObject({ playerId: "p1", value: 10 });
    expect(leaderboard(stats, "strikeRate").map((e) => e.playerId)).toEqual(["p1"]); // p2 faced 6 < 10
    expect(leaderboard(stats, "economy").map((e) => e.playerId)).toEqual(["q2", "q1"]); // both ≥ 6 legal balls
  });

  it("G-13: head-to-head then name breaks ties; level rows are flagged; no-batters end is charged full overs", () => {
    // A beat B, B beat C, C beat A with identical margins → points, NRR and wins all level.
    const ms = [played("m1", "A", "B", 6, 4), played("m2", "B", "C", 6, 4), played("m3", "C", "A", 6, 4)];
    const t = pointsTable(["C", "B", "A"], ms, pts, { teamNames: { A: "Alpha", B: "Bravo", C: "Charlie" } });
    expect(t.every((r) => r.level)).toBe(true);
    expect(t.map((r) => r.teamId)).toEqual(["A", "B", "C"]);
    // A and Z level on points, NRR and wins; Z beat A → Z ranks higher although "A" sorts first.
    const t2 = pointsTable(["A", "Z", "C", "D"], [played("m1", "Z", "A", 6, 4), played("m2", "A", "C", 6, 4), played("m3", "D", "Z", 6, 4)], pts);
    expect(t2.map((r) => r.teamId)).toEqual(["D", "Z", "A", "C"]);
    expect(t2.find((r) => r.teamId === "A")!.level).toBe(true);
    expect(t2.find((r) => r.teamId === "D")!.level).toBeUndefined();

    const nb = played("m4", "A", "B", 6, 4);
    nb.innings[0] = { ...nb.innings[0], endReason: "no-batters" };
    const row = pointsTable(["A", "B"], [nb], pts).find((r) => r.teamId === "A")!;
    expect(row.ballsFaced).toBe(12);
  });
});
