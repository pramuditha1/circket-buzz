import { describe, expect, it } from "vitest";
import { defaultMatchRules } from "./defaults";
import {
  applyEvent,
  applyEvents,
  createMatchState,
  liveView,
  matchOutcome,
  ScoringError,
  sideLabel,
  type MatchState,
  type ScoringEvent,
} from "./match-engine";
import { pointsTable, type MatchData } from "./stats";
import type { DismissalKind, Extras, MatchRules } from "./types";

type T = ScoringEvent["type"];
type Payload<K extends T> = Extract<ScoringEvent, { type: K }>["payload"];

const XI_A = ["a1", "a2", "a3", "a4"];
const XI_B = ["b1", "b2", "b3", "b4"];

/** A tiny scorer: applies events one by one, like the outbox does. */
function game(rules: Partial<MatchRules> = {}, opts: { xiA?: string[]; xiB?: string[]; start?: boolean } = {}) {
  let n = 0;
  let s: MatchState = createMatchState({
    rules: { ...defaultMatchRules(2, 4), ...rules },
    sideA: { source: { kind: "team", teamId: "A" }, teamId: "A", name: "Lions" },
    sideB: { source: { kind: "team", teamId: "B" }, teamId: "B", name: "Eagles" },
  });
  const event = <K extends T>(type: K, payload: Payload<K>, id = `e${++n}`) =>
    ({ id, seq: s.version, type, at: "2026-12-13T10:00:00.000Z", payload }) as ScoringEvent;
  const g = {
    get s() {
      return s;
    },
    set s(v: MatchState) {
      s = v;
    },
    do<K extends T>(type: K, payload: Payload<K>, id?: string) {
      s = applyEvent(s, event(type, payload, id));
      return g;
    },
    error<K extends T>(type: K, payload: Payload<K>): string {
      try {
        applyEvent(s, event(type, payload));
      } catch (e) {
        if (e instanceof ScoringError) return e.message;
        throw e;
      }
      return "(no error)";
    },
    ball(batRuns = 0, extras: Partial<Extras> = {}, wicket?: { kind: DismissalKind; playerOutId: string; fielderId?: string }) {
      return g.do("ball", { batRuns, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0, ...extras }, wicket: wicket ?? null });
    },
    balls(...runs: number[]) {
      for (const r of runs) g.ball(r);
      return g;
    },
    crease(p: Payload<"crease">) {
      return g.do("crease", p);
    },
    undo() {
      return g.do("undo", { ballId: liveView(s).lastBall!.id });
    },
    get view() {
      return liveView(s);
    },
    get inn() {
      return s.innings[s.innings.length - 1];
    },
    get sum() {
      return liveView(s).current!.summary;
    },
  };
  if (opts.start !== false) {
    g.do("start", { tossWinnerId: "A", tossDecision: "bat", playingXi: { A: opts.xiA ?? XI_A, B: opts.xiB ?? XI_B } });
  }
  return g;
}

describe("match engine: start and crease", () => {
  it("starts from the toss, validates the playing lists, and asks for batters and a bowler", () => {
    const g = game({}, { start: false });
    expect(g.view.prompts).toEqual(["start"]);
    expect(g.error("start", { tossWinnerId: "A", tossDecision: "bat", playingXi: { A: ["a1"], B: XI_B } })).toMatch(/at least 2/);
    expect(g.error("start", { tossWinnerId: "A", tossDecision: "bat", playingXi: { A: ["a1", "b1"], B: XI_B } })).toMatch(/both teams/);
    g.do("start", { tossWinnerId: "B", tossDecision: "bowl", playingXi: { A: XI_A, B: XI_B }, oversLimit: 3 });
    expect(g.s).toMatchObject({ status: "live", version: 1, toss: { winnerTeamId: "B", decision: "bowl" } });
    expect(g.inn).toMatchObject({ number: 1, battingTeamId: "A", bowlingTeamId: "B" });
    expect(g.s.rules.oversPerInnings).toBe(3);
    expect(g.view.prompts).toEqual(["pick-batter", "pick-bowler"]);
    expect(g.error("crease", { strikerId: "b1" })).toMatch(/batting side/);
    expect(g.error("crease", { bowlerId: "a1" })).toMatch(/bowling side/);
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    expect(g.view.prompts).toEqual([]);
    expect(g.view.availableBatters).toEqual(["a3", "a4"]);
  });

  it("never mutates the input state and bumps the version by one", () => {
    const g = game();
    const before = JSON.stringify(g.s);
    const next = applyEvent(g.s, { id: "x", seq: g.s.version, type: "crease", at: "t", payload: { strikerId: "a1" } });
    expect(JSON.stringify(g.s)).toBe(before);
    expect(next.version).toBe(g.s.version + 1);
  });
});

describe("match engine: a full 2-over chase", () => {
  it("replays two innings and derives the result", () => {
    const g = game({ maxOversPerBowler: 1 });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(1); // a2 on strike
    expect(g.inn).toMatchObject({ strikerId: "a2", nonStrikerId: "a1" });
    g.balls(0, 4, 6, 0, 1);
    // 6th ball: a2 ran 1 (→ a1 on strike), then end of over swaps ends → a2 faces over 2.
    expect(g.inn).toMatchObject({ strikerId: "a2", nonStrikerId: "a1", bowlerId: null });
    expect(g.view.prompts).toEqual(["pick-bowler"]);
    expect(g.view.blockedBowlers).toEqual({ b1: "Bowled the last over" });
    expect(g.error("crease", { bowlerId: "b1" })).toMatch(/last over/);
    g.crease({ bowlerId: "b2" });
    g.ball(0, {}, { kind: "caught", playerOutId: "a2", fielderId: "b3" });
    expect(g.inn.strikerId).toBeNull(); // new batter takes strike (R-SCO-10)
    g.crease({ strikerId: "a3" });
    g.balls(2, 2, 1, 0, 0);
    expect(g.s.status).toBe("innings-break");
    expect(g.inn.endReason).toBe("overs");
    const s1 = g.view.innings[0].summary;
    expect([s1.runs, s1.wickets, s1.overs]).toEqual([17, 1, "2.0"]);
    expect(g.view.prompts).toEqual(["innings-break"]);

    g.do("startInnings", {});
    expect(g.inn).toMatchObject({ number: 2, battingTeamId: "B", target: 18 });
    g.crease({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1" });
    g.balls(6, 6, 4);
    expect(g.view.chase).toBe("Need 2 runs off 9 balls");
    g.ball(1);
    g.ball(1);
    expect(g.s.status).toBe("completed");
    expect(g.inn.endReason).toBe("target");
    expect(g.s.result).toMatchObject({ type: "win", winnerTeamId: "B", byWickets: 3, ballsLeft: 7, method: "normal", summary: "Eagles won by 3 wickets (7 balls left)" });
    expect(matchOutcome(g.s)).toEqual({ winnerTeamId: "B", loserTeamId: "A", decided: true });
    expect(g.view.prompts).toEqual(["match-over"]);
    expect(g.error("ball", { batRuns: 1, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 } })).toMatch(/No innings/);
  });

  it("first side wins by runs; all out ends the innings without asking for a batter", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(4);
    for (const [out, next] of [["a1", "a3"], ["a3", "a4"]] as const) {
      g.ball(0, {}, { kind: "bowled", playerOutId: out });
      g.crease({ strikerId: next });
    }
    g.ball(0, {}, { kind: "lbw", playerOutId: "a4" });
    expect(g.s.status).toBe("innings-break");
    expect(g.s.innings[0].endReason).toBe("all-out");
    g.do("startInnings", {});
    g.crease({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1" });
    g.balls(1, 1, 0, 0, 0, 0);
    g.crease({ bowlerId: "a2" });
    g.balls(0, 0, 0, 0, 0, 0);
    expect(g.s.result).toMatchObject({ type: "win", winnerTeamId: "A", byRuns: 2, summary: "Lions won by 2 runs" });
  });
});

describe("match engine: undo", () => {
  it("restores the crease across an over boundary and a wicket, three times in a row", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(0, 0, 0, 0, 0);
    const before = g.s;
    g.ball(1); // over ends: crease swaps twice, bowler cleared
    g.crease({ bowlerId: "b2" });
    g.ball(0, {}, { kind: "bowled", playerOutId: "a1" });
    expect(g.inn.strikerId).toBeNull();
    g.undo(); // the wicket
    expect(g.inn).toMatchObject({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b2" });
    expect(g.sum.wickets).toBe(0);
    g.undo(); // the last ball of over 1 (crease edit of the bowler is lost too)
    expect(g.inn).toMatchObject({ strikerId: before.innings[0].strikerId, nonStrikerId: before.innings[0].nonStrikerId, bowlerId: "b1" });
    expect(g.sum.overs).toBe("0.5");
    g.undo();
    expect(g.sum.overs).toBe("0.4");
    expect(g.error("undo", { ballId: "nope" })).toMatch(/Only the last ball/);
  });

  it("restores the free-hit state", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(0, { noBalls: 1 });
    g.ball(2);
    expect(g.view.freeHitNext).toBe(false);
    g.undo();
    expect(g.view.freeHitNext).toBe(true);
  });

  it("reopens innings 1 from the break, steps back from an empty innings 2, and reopens a completed match", () => {
    const g = game({ oversPerInnings: 1 });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(1, 1, 1, 1, 1, 1);
    expect(g.s.status).toBe("innings-break");
    g.undo();
    expect(g.s.status).toBe("live");
    expect(g.inn).toMatchObject({ status: "live", endReason: null, bowlerId: "b1" });
    expect(g.sum.overs).toBe("0.5");
    g.ball(1);
    g.do("startInnings", {});
    expect(g.s.innings).toHaveLength(2);
    g.undo(); // innings 2 is empty → back to the break, innings 1 untouched
    expect(g.s.status).toBe("innings-break");
    expect(g.s.innings).toHaveLength(1);
    expect(g.view.innings[0].summary.overs).toBe("1.0");
    g.do("startInnings", {});
    g.crease({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1" });
    g.ball(6);
    g.ball(1);
    expect(g.s.status).toBe("completed");
    g.do("playerOfMatch", { playerId: "b1" });
    g.undo();
    expect(g.s).toMatchObject({ status: "live", result: null, completedAt: null, playerOfMatchId: null });
    expect(g.inn).toMatchObject({ status: "live", strikerId: "b1", target: 7 });
  });
});

describe("match engine: last batter alone (R-SCO-16)", () => {
  it("lets the last batter bat alone, always on strike, until all are out", () => {
    const g = game({ lastManStands: true }, { xiA: ["a1", "a2", "a3"] });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(0, {}, { kind: "bowled", playerOutId: "a1" });
    g.crease({ strikerId: "a3" });
    g.ball(0, {}, { kind: "run-out", playerOutId: "a2", fielderId: "b2" });
    // nobody left: a3 bats alone, on strike, with no non-striker
    expect(g.inn).toMatchObject({ strikerId: "a3", nonStrikerId: null });
    expect(g.view).toMatchObject({ canBatAlone: true, needsBatter: false });
    g.ball(1);
    expect(g.inn).toMatchObject({ strikerId: "a3", nonStrikerId: null });
    g.ball(0, { wides: 2 });
    g.balls(3, 0, 1); // over ends: still on strike
    expect(g.inn).toMatchObject({ strikerId: "a3", nonStrikerId: null, bowlerId: null });
    expect(g.error("swap", {})).toMatch(/stays on strike/);
    g.crease({ bowlerId: "b2" });
    g.ball(0, {}, { kind: "bowled", playerOutId: "a3" });
    expect(g.s.status).toBe("innings-break");
    expect(g.inn.endReason).toBe("all-out");
    expect(g.view.innings[0].summary.wickets).toBe(3);
  });

  it("without the rule, wickets = players − 1 is all out", () => {
    const g = game({ lastManStands: false }, { xiA: ["a1", "a2", "a3"] });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(0, {}, { kind: "bowled", playerOutId: "a1" });
    expect(g.error("ball", { batRuns: 0, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 } })).toMatch(/both batters/);
    g.crease({ strikerId: "a3" });
    g.ball(0, {}, { kind: "bowled", playerOutId: "a3" });
    expect(g.inn.endReason).toBe("all-out");
  });
});

describe("match engine: retirements (R-SCO-14/28/29/30)", () => {
  it("retire at N: no ball used, not a wicket, returns only when no one else is left and resumes", () => {
    const g = game({ retireAtRuns: 10, oversPerInnings: 3, maxOversPerBowler: 2 });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(6, 4);
    expect(g.view.prompts).toContain("retire-suggested");
    expect(g.view.retireSuggested).toEqual(["a1"]);
    g.do("retire", { playerId: "a1", kind: "retired" });
    expect(g.sum).toMatchObject({ legalBalls: 2, wickets: 0, runs: 10 });
    expect(g.inn.strikerId).toBeNull();
    expect(g.view.availableBatters).toEqual(["a3", "a4"]);
    g.crease({ strikerId: "a3" });
    g.ball(0);
    expect(g.error("crease", { strikerId: "a1" })).toMatch(/come back only when no other batter/);
    g.ball(0, {}, { kind: "bowled", playerOutId: "a3" });
    g.crease({ strikerId: "a4" });
    g.ball(0, {}, { kind: "bowled", playerOutId: "a4" });
    expect(g.view.availableBatters).toEqual(["a1"]);
    g.crease({ strikerId: "a1" });
    expect(g.inn.retirements[0]).toMatchObject({ playerId: "a1", kind: "retired", returned: true });
    g.ball(2);
    const a1 = g.sum.batting.find((c) => c.playerId === "a1")!;
    expect(a1).toMatchObject({ runs: 12, balls: 3, out: null, retired: null, retiredHurt: false });
    expect(g.view.retireSuggested).toEqual([]); // retires this way at most once
  });

  it("retired hurt mid-over leaves the over count alone; picking them back straight away corrects it", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(1, 0);
    g.do("retire", { playerId: "a2", kind: "retired-hurt" });
    expect(g.sum).toMatchObject({ legalBalls: 2, wickets: 0 });
    expect(g.sum.batting.find((c) => c.playerId === "a2")!.retiredHurt).toBe(true);
    g.crease({ nonStrikerId: "a2" }); // mis-tap: no ball since → retirement removed
    expect(g.inn.retirements).toEqual([]);
    expect(g.sum.batting.find((c) => c.playerId === "a2")!.retired).toBeNull();
  });

  it("retired out is a wicket; a ball can't carry a retirement", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    expect(g.error("ball", { batRuns: 0, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 }, wicket: { kind: "retired-hurt", playerOutId: "a1" } })).toMatch(/Retire/);
    g.do("retire", { playerId: "a1", kind: "retired-out" });
    expect(g.sum.wickets).toBe(1);
    expect(g.sum.batting.find((c) => c.playerId === "a1")!.out).toMatchObject({ kind: "retired-out" });
    expect(g.error("crease", { strikerId: "a1" })).toMatch(/already out/);
  });
});

describe("match engine: extras, free hit, bowlers", () => {
  it("wide + run out: runs count, the batters crossed, not the bowler's wicket", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(0, { wides: 2 }, { kind: "run-out", playerOutId: "a1", fielderId: "b3" });
    // ran 1 → crossed; a1 run out at the non-striker's end: that end is empty
    expect(g.inn).toMatchObject({ strikerId: "a2", nonStrikerId: null });
    expect(g.sum).toMatchObject({ runs: 2, wickets: 1, legalBalls: 0 });
    expect(g.sum.bowling[0]).toMatchObject({ wickets: 0, wides: 1, runs: 2 });
    g.crease({ nonStrikerId: "a3" });
    g.do("swap", {});
    expect(g.inn).toMatchObject({ strikerId: "a3", nonStrikerId: "a2" });
  });

  it("no-ball → free hit: only run out; a wide on the free hit keeps it", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(4, { noBalls: 1 });
    expect(g.sum).toMatchObject({ runs: 5, legalBalls: 0 });
    expect(g.view.freeHitNext).toBe(true);
    expect(g.error("ball", { batRuns: 0, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 }, wicket: { kind: "bowled", playerOutId: "a1" } })).toMatch(/free hit/);
    g.ball(0, { wides: 1 });
    expect(g.view.freeHitNext).toBe(true);
    g.ball(0, {}, { kind: "run-out", playerOutId: "a1" });
    expect(g.sum.wickets).toBe(1);
    expect(g.view.freeHitNext).toBe(false);
  });

  it("mid-over bowler change: split figures, no maiden, the finisher is blocked next over", () => {
    const g = game({ maxOversPerBowler: 2, oversPerInnings: 4 });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(0, 0, 0);
    g.crease({ bowlerId: "b2" }); // injury
    g.balls(0, 0, 0);
    const [b1, b2] = g.sum.bowling;
    expect([b1.legalBalls, b2.legalBalls, b1.maidens, b2.maidens]).toEqual([3, 3, 0, 0]);
    expect(g.view.blockedBowlers).toEqual({ b2: "Bowled the last over" });
    g.crease({ bowlerId: "b1" }); // the injured starter isn't blocked by "consecutive"
    g.ball(0);
    expect(g.error("crease", { bowlerId: "b2" })).toMatch(/last over/); // replacement can't be last over's finisher
    g.crease({ bowlerId: "b3" });
  });

  it("max overs counts overs bowled in (a part over counts); extra over needs a confirm; consecutive never", () => {
    const g = game({ maxOversPerBowler: 1, oversPerInnings: 4 }, { xiB: ["b1", "b2"] });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(0, 0);
    g.crease({ bowlerId: "b2" });
    g.balls(1, 1, 1, 1);
    expect(g.view.blockedBowlers).toEqual({ b1: "Bowled their 1 over", b2: "Bowled the last over" });
    expect(g.view).toMatchObject({ eligibleBowlers: [], extraOverNeeded: true });
    expect(g.error("crease", { bowlerId: "b1" })).toMatch(/their 1 over/);
    expect(g.error("crease", { bowlerId: "b2", allowExtraOver: true })).toMatch(/last over/);
    g.crease({ bowlerId: "b1", allowExtraOver: true });
    expect(g.inn.bowlerId).toBe("b1");
  });

  it("validates the fielder against the fielding side and substitutes", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    const caught = (fielderId: string) => ({ batRuns: 0, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 }, wicket: { kind: "caught" as const, playerOutId: "a1", fielderId } });
    expect(g.error("ball", caught("a3"))).toMatch(/fielding side/);
    g.do("addPlayer", { teamId: "B", playerId: "sub1", name: "Sub", as: "substitute" });
    g.do("ball", caught("sub1"));
    expect(g.sum.wickets).toBe(1);
  });
});

describe("match engine: chase end, ties, walkover, abandon", () => {
  function toChase(rules: Partial<MatchRules> = {}) {
    const g = game({ oversPerInnings: 1, ...rules });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(1, 1, 1, 1, 1, 1); // 6
    g.do("startInnings", {});
    g.crease({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1" });
    return g;
  }

  it("target reached mid-over on a wide ends the match at once", () => {
    const g = toChase();
    g.balls(4);
    expect(g.inn.target).toBe(7);
    g.ball(0, { wides: 3 }); // wide + 2 run
    expect(g.s.status).toBe("completed");
    expect(g.inn.endReason).toBe("target");
    expect(g.s.result).toMatchObject({ winnerTeamId: "B", byWickets: 3, ballsLeft: 5 });
  });

  it("tie → decided by a super over; matchOutcome follows", () => {
    const g = toChase();
    g.balls(1, 1, 1, 1, 1, 1);
    expect(g.s.result).toMatchObject({ type: "tie", summary: "Match tied" });
    expect(g.view.prompts).toEqual(["decide-tie", "match-over"]);
    expect(matchOutcome(g.s).decided).toBe(false);
    expect(g.error("decideTie", { winnerTeamId: "X", method: "super-over" })).toMatch(/two teams/);
    g.do("decideTie", { winnerTeamId: "A", method: "super-over" });
    expect(g.s.result).toMatchObject({ type: "tie", winnerTeamId: "A", method: "super-over", summary: "Match tied · Lions won the super over" });
    expect(matchOutcome(g.s)).toEqual({ winnerTeamId: "A", loserTeamId: "B", decided: true });
    g.do("decideTie", { winnerTeamId: "B", method: "decision", reason: "Bowl-out" });
    expect(g.s.result!.summary).toBe("Match tied · Eagles won (Bowl-out)");
  });

  it("revised target with reduced overs (R-RES-07, AC-34)", () => {
    const h = game({ oversPerInnings: 2 });
    h.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    h.balls(2, 2, 2, 2, 2, 2);
    h.crease({ bowlerId: "b2" });
    h.balls(0, 0, 0, 0, 0, 0); // 12 in 2 overs
    h.do("startInnings", {});
    expect(h.error("adjust", { inningsNumber: 1, target: 5 })).toMatch(/chasing side/);
    h.do("adjust", { inningsNumber: 2, oversLimit: 1, target: 7 });
    h.crease({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1" });
    h.balls(1, 1, 1, 1, 1, 1);
    expect(h.s.result).toMatchObject({ type: "tie", revisedTarget: true });
    h.undo();
    h.ball(0);
    expect(h.s.result).toMatchObject({ winnerTeamId: "A", byRuns: 1, summary: "Lions won by 1 run (revised target)" });
  });

  it("can't reduce overs below the overs already started", () => {
    const g = game({ oversPerInnings: 4 });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(0, 0, 0, 0, 0, 0);
    g.crease({ bowlerId: "b2" });
    g.ball(1);
    expect(g.error("adjust", { inningsNumber: 1, oversLimit: 1 })).toMatch(/2 overs already started/);
    g.do("adjust", { inningsNumber: 1, oversLimit: 2 });
    expect(g.sum.ballsLimit).toBe(12);
  });

  it("walkover from scheduled: win/loss points, no NRR; refused once started without a reason", () => {
    const g = game({}, { start: false });
    g.do("walkover", { winnerTeamId: "B" });
    expect(g.s).toMatchObject({ status: "completed", result: { type: "win", method: "walkover", winnerTeamId: "B", summary: "Eagles won (walkover)" } });
    expect(matchOutcome(g.s)).toEqual({ winnerTeamId: "B", loserTeamId: "A", decided: true });
    const md: MatchData = { id: "m", status: g.s.status, rules: g.s.rules, teamAId: "A", teamBId: "B", playingXi: g.s.playingXi, result: g.s.result, innings: g.s.innings };
    const t = pointsTable(["A", "B"], [md], { win: 2, tie: 1, noResult: 1, loss: 0 });
    expect(t.find((r) => r.teamId === "B")).toMatchObject({ played: 1, won: 1, points: 2, nrr: 0, ballsFaced: 0 });
    expect(t.find((r) => r.teamId === "A")).toMatchObject({ played: 1, lost: 1, points: 0, nrr: 0 });

    const live = game();
    expect(live.error("walkover", { winnerTeamId: "A" })).toMatch(/before the match starts/);
    live.do("walkover", { winnerTeamId: "A", reason: "Eagles left the ground" });
    expect(live.s.result!.summary).toBe("Lions awarded the match (Eagles left the ground)");
  });

  it("abandon: no result, innings closed; undo is refused", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(4);
    g.do("abandon", { reason: "Rain" });
    expect(g.s).toMatchObject({ status: "abandoned", result: { type: "no-result", method: "abandoned", summary: "No result (Rain)" } });
    expect(g.inn.status).toBe("completed");
    expect(g.error("undo", { ballId: g.view.lastBall!.id })).toMatch(/Nothing to undo/);
  });
});

describe("match engine: reopen (R-MST-04, QA B1)", () => {
  /** State without the version / snapshot, to compare "exactly as before". */
  const core = (st: MatchState) => {
    const { version, previous, ...rest } = st;
    void version;
    void previous;
    return rest;
  };

  it("reopens an abandoned live match exactly; scoring continues", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(4, 1);
    const before = g.s;
    expect(g.view.canReopen).toBe(false);
    expect(g.error("reopen", {})).toMatch(/no result to undo/);
    g.do("abandon", { reason: "Rain" });
    expect(g.view.canReopen).toBe(true);
    g.do("reopen", {});
    expect(core(g.s)).toEqual(core(before));
    expect(g.s.previous).toBeNull();
    expect(g.view.canReopen).toBe(false);
    g.ball(6);
    expect(g.sum.runs).toBe(11);
  });

  it("reopens an abandon during the innings break and a walkover before the start", () => {
    const g = game({ oversPerInnings: 1 });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.balls(1, 1, 1, 1, 1, 1);
    expect(g.s.status).toBe("innings-break");
    const brk = g.s;
    g.do("abandon", {});
    g.do("reopen", {});
    expect(core(g.s)).toEqual(core(brk));

    const w = game({}, { start: false });
    const sched = w.s;
    w.do("walkover", { winnerTeamId: "B" });
    expect(matchOutcome(w.s).decided).toBe(true);
    w.do("reopen", {});
    expect(core(w.s)).toEqual(core(sched));
    expect(w.s.status).toBe("scheduled");
    expect(matchOutcome(w.s).decided).toBe(false);
  });

  it("reopens an awarded live match and a tie decision; an undone ball drops the snapshot", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.ball(2);
    const before = g.s;
    g.do("walkover", { winnerTeamId: "A", reason: "Eagles left" });
    g.do("playerOfMatch", { playerId: "a1" }); // keeps the snapshot
    g.do("reopen", {});
    expect(core(g.s)).toEqual(core(before));

    const t = game({ oversPerInnings: 1 });
    t.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    t.balls(1, 1, 1, 1, 1, 1);
    t.do("startInnings", {});
    t.crease({ strikerId: "b1", nonStrikerId: "b2", bowlerId: "a1" });
    t.balls(1, 1, 1, 1, 1, 1);
    const tie = t.s;
    t.do("decideTie", { winnerTeamId: "A", method: "decision", reason: "Coin toss" });
    expect(matchOutcome(t.s).decided).toBe(true);
    t.do("reopen", {});
    expect(core(t.s)).toEqual(core(tie));
    expect(matchOutcome(t.s).decided).toBe(false);
    t.do("decideTie", { winnerTeamId: "B", method: "super-over" });
    t.undo();
    expect(t.s.previous).toBeNull();
    expect(t.error("reopen", {})).toMatch(/no result to undo/);
  });
});

describe("match engine: events, ids and helpers", () => {
  it("rejects a duplicate ball id; applyEvents stops at the first error and keeps what was applied", () => {
    const g = game();
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.do("ball", { batRuns: 1, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 } }, "ball-1");
    const ev = (id: string, batRuns: number): ScoringEvent => ({ id, seq: 0, type: "ball", at: "t", payload: { batRuns, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 } } });
    const r = applyEvents(g.s, [ev("ball-2", 2), ev("ball-1", 4), ev("ball-3", 6)]);
    expect(r.applied).toEqual(["ball-2"]);
    expect(r.error).toMatchObject({ eventId: "ball-1", message: expect.stringMatching(/already recorded/) });
    expect(r.state.version).toBe(g.s.version + 1);
    expect(liveView(r.state).current!.summary.runs).toBe(3);
  });

  it("adding a guest to the playing list raises the all-out mark", () => {
    const g = game({}, { xiA: ["a1", "a2"] });
    g.crease({ strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" });
    g.do("addPlayer", { teamId: "A", playerId: "g1", name: "Guest", as: "playing" });
    expect(g.s.playerNames.g1).toBe("Guest");
    g.ball(0, {}, { kind: "bowled", playerOutId: "a1" });
    expect(g.s.status).toBe("live");
    expect(g.view.availableBatters).toEqual(["g1"]);
    expect(g.error("addPlayer", { teamId: "A", playerId: "g1", name: "Guest", as: "playing" })).toMatch(/already in this match/);
  });

  it("player of the match only when completed and from the match", () => {
    const g = game({}, { start: false });
    expect(g.error("playerOfMatch", { playerId: "a1" })).toMatch(/completed/);
  });

  it("labels sides", () => {
    expect(sideLabel({ kind: "from", fromMatchNo: 3, take: "winner" })).toBe("Winner of Match 3");
    expect(sideLabel({ kind: "from", fromMatchNo: 2, take: "loser" })).toBe("Loser of Match 2");
    expect(sideLabel({ kind: "tbd" })).toBe("TBD");
    expect(sideLabel({ kind: "team", teamId: "A" }, "Lions")).toBe("Lions");
  });
});
