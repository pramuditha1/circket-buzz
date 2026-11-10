import { describe, expect, it } from "vitest";
import { ageOn, classificationLabel, eligibilityIssues, groupByClassification } from "./classification";
import { defaultMatchRules } from "./defaults";
import { knockout, makeDraw, roundRobin, seededRng, seedOrder, shuffle, splitIntoGroups, validateDraw } from "./draw";
import {
  ballLabel,
  creaseAfterBall,
  deriveInnings,
  deriveResult,
  dismissalText,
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
    nonStrikerId: p.nonStrikerId ?? "B",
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

  it("knockout: byes for top seeds, winners feed the next round", () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    const f = knockout(["s1", "s2", "s3", "s4", "s5", "s6"].map((teamId) => ({ teamId })), { startRound: 1, newId });
    // 6 teams → 8 bracket: seeds 1 & 2 get byes → 2 first-round matches, 2 semis, 1 final
    expect(f.filter((x) => x.round === 1)).toHaveLength(2);
    const semis = f.filter((x) => x.stage === "semifinal");
    expect(semis).toHaveLength(2);
    expect(semis.map((s) => s.teamAId)).toEqual(["s1", "s2"]);
    expect(semis.every((s) => s.teamBSource?.kind === "match")).toBe(true);
    const final = f.find((x) => x.stage === "final")!;
    expect(final.label).toBe("Final");
    expect(final.teamASource).toMatchObject({ kind: "match", outcome: "winner" });
  });

  it("groups: snake seeding and cross-over semi-finals", () => {
    expect(splitIntoGroups(["1", "2", "3", "4", "5", "6"], 2)).toEqual([
      { name: "A", teamIds: ["1", "4", "5"] },
      { name: "B", teamIds: ["2", "3", "6"] },
    ]);
    const d = makeDraw(["1", "2", "3", "4", "5", "6", "7", "8"], { format: "groups", groupCount: 2, qualifiersPerGroup: 2, newId });
    expect(d.fixtures.filter((x) => x.stage === "group")).toHaveLength(12);
    const semis = d.fixtures.filter((x) => x.stage === "semifinal");
    expect(semis.map((s) => [s.teamASource, s.teamBSource])).toEqual([
      [{ kind: "group", group: "A", position: 1 }, { kind: "group", group: "B", position: 2 }],
      [{ kind: "group", group: "B", position: 1 }, { kind: "group", group: "A", position: 2 }],
    ]);
    expect(d.fixtures.map((x) => x.matchNo)).toEqual(d.fixtures.map((_, i) => i + 1));
    expect(Math.min(...semis.map((s) => s.round))).toBeGreaterThan(Math.max(...d.fixtures.filter((x) => x.stage === "group").map((x) => x.round)));
  });

  it("validates impossible setups and shuffles reproducibly", () => {
    expect(validateDraw(1, { format: "league" })).toMatch(/at least 2/);
    expect(validateDraw(5, { format: "groups", groupCount: 3 })).toMatch(/6 teams/);
    expect(shuffle([1, 2, 3, 4, 5], seededRng(42))).toEqual(shuffle([1, 2, 3, 4, 5], seededRng(42)));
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
