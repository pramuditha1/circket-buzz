import { BALLS_PER_OVER, deriveInnings, type InningsSummary } from "./scoring";
import type { BallEvent, InningsEndReason, MatchResult, MatchRules, MatchStatus, PointsRules, RetirementEntry } from "./types";

/**
 * Aggregations over many matches: player career/tournament stats, leaderboards
 * and league tables. Everything is computed from ball events.
 */

export interface InningsData {
  number: number;
  battingTeamId: string;
  bowlingTeamId: string;
  target: number | null;
  oversLimit: number | null;
  balls: BallEvent[];
  /** Why it ended (NRR charges full overs for "all-out" / "no-batters"). */
  endReason?: InningsEndReason | null;
  /** Wickets that end the innings when not the playing-list default (super over: 2). */
  maxWickets?: number | null;
  /** Retirements (crease events). */
  retirements?: readonly RetirementEntry[];
}

/** Innings 1–2 are the match; 3–4 are a super over (R-RES-04). */
export function isSuperOverInnings(inn: Pick<InningsData, "number">): boolean {
  return inn.number > 2;
}

/** Matches whose balls count in player stats: started ones (live, completed, abandoned), R-STA intro. */
export function countsForStats(status: MatchStatus): boolean {
  return status !== "scheduled";
}

/** Walkover / awarded match: win/loss points, excluded from NRR (R-RES-06/08). */
export function isWalkover(result: MatchResult | null | undefined): boolean {
  return result?.method === "walkover";
}

export interface MatchData {
  id: string;
  status: MatchStatus;
  rules: MatchRules;
  teamAId: string | null;
  teamBId: string | null;
  playingXi: Record<string, string[]> | null;
  result: MatchResult | null;
  innings: InningsData[];
}

export function summarizeInnings(m: MatchData, inn: InningsData): InningsSummary {
  return deriveInnings(inn.balls, {
    rules: m.rules,
    target: inn.target,
    oversLimit: inn.oversLimit,
    battingXiSize: m.playingXi?.[inn.battingTeamId]?.length,
    maxWickets: inn.maxWickets ?? (isSuperOverInnings(inn) ? 2 : null),
    retirements: inn.retirements,
  });
}

// ─── Player stats ───────────────────────────────────────────────────────────

export interface BattingStats {
  innings: number;
  notOuts: number;
  runs: number;
  balls: number;
  highest: number;
  highestNotOut: boolean;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  ducks: number;
}

export interface BowlingStats {
  innings: number;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  best: { wickets: number; runs: number } | null;
  threeWickets: number;
  fiveWickets: number;
}

export interface FieldingStats {
  catches: number;
  runOuts: number;
  stumpings: number;
}

export interface PlayerStats {
  playerId: string;
  matches: number;
  batting: BattingStats;
  bowling: BowlingStats;
  fielding: FieldingStats;
}

function emptyStats(playerId: string): PlayerStats {
  return {
    playerId,
    matches: 0,
    batting: { innings: 0, notOuts: 0, runs: 0, balls: 0, highest: 0, highestNotOut: false, fours: 0, sixes: 0, fifties: 0, hundreds: 0, ducks: 0 },
    bowling: { innings: 0, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, best: null, threeWickets: 0, fiveWickets: 0 },
    fielding: { catches: 0, runOuts: 0, stumpings: 0 },
  };
}

function better(a: { wickets: number; runs: number }, b: { wickets: number; runs: number } | null): boolean {
  return !b || a.wickets > b.wickets || (a.wickets === b.wickets && a.runs < b.runs);
}

/**
 * Aggregate stats over matches that have started (live and completed). Only innings 1–2
 * count: super-over balls are excluded (G-07); walkovers have no stats.
 */
export function aggregatePlayerStats(matches: MatchData[]): Map<string, PlayerStats> {
  const stats = new Map<string, PlayerStats>();
  const get = (id: string) => {
    let s = stats.get(id);
    if (!s) {
      s = emptyStats(id);
      stats.set(id, s);
    }
    return s;
  };

  for (const m of matches) {
    if (!countsForStats(m.status)) continue;
    const appeared = new Set<string>(Object.values(m.playingXi ?? {}).flat());

    for (const inn of m.innings) {
      if (isSuperOverInnings(inn)) continue;
      const sum = summarizeInnings(m, inn);
      for (const c of sum.batting) {
        appeared.add(c.playerId);
        const b = get(c.playerId).batting;
        // A batter who walked in but faced nothing and wasn't out still has an innings (not out).
        b.innings++;
        b.runs += c.runs;
        b.balls += c.balls;
        b.fours += c.fours;
        b.sixes += c.sixes;
        const notOut = !c.out;
        if (notOut) b.notOuts++;
        if (c.runs > b.highest || (c.runs === b.highest && notOut && !b.highestNotOut)) {
          b.highest = c.runs;
          b.highestNotOut = notOut;
        }
        if (c.runs >= 100) b.hundreds++;
        else if (c.runs >= 50) b.fifties++;
        if (c.runs === 0 && c.out) b.ducks++;
      }
      for (const c of sum.bowling) {
        appeared.add(c.playerId);
        const w = get(c.playerId).bowling;
        w.innings++;
        w.legalBalls += c.legalBalls;
        w.runs += c.runs;
        w.wickets += c.wickets;
        w.maidens += c.maidens;
        const fig = { wickets: c.wickets, runs: c.runs };
        if (better(fig, w.best)) w.best = fig;
        if (c.wickets >= 5) w.fiveWickets++;
        else if (c.wickets >= 3) w.threeWickets++;
      }
      for (const b of inn.balls) {
        const wk = b.wicket;
        if (!wk?.fielderId) continue;
        appeared.add(wk.fielderId);
        const f = get(wk.fielderId).fielding;
        if (wk.kind === "caught") f.catches++;
        else if (wk.kind === "stumped") f.stumpings++;
        else if (wk.kind === "run-out") f.runOuts++;
      }
    }
    for (const id of appeared) get(id).matches++;
  }
  return stats;
}

export function battingAverage(b: BattingStats): number | null {
  const outs = b.innings - b.notOuts;
  return outs > 0 ? b.runs / outs : null;
}

export function bowlingAverage(w: BowlingStats): number | null {
  return w.wickets > 0 ? w.runs / w.wickets : null;
}

export function fieldingDismissals(f: FieldingStats): number {
  return f.catches + f.runOuts + f.stumpings;
}

// ─── Leaderboards ───────────────────────────────────────────────────────────

export interface LeaderboardEntry {
  playerId: string;
  value: number;
  /** Display string, e.g. "87*" or "4/12". */
  display: string;
  detail?: string;
}

export type LeaderboardKey =
  | "runs"
  | "highest"
  | "wickets"
  | "bestBowling"
  | "fielding"
  | "strikeRate"
  | "economy"
  | "sixes"
  | "fours";

export interface LeaderboardOptions {
  limit?: number;
  /** Minimum balls faced for the strike-rate board. */
  minBallsForStrikeRate?: number;
  /** Minimum legal balls bowled for the economy board. */
  minBallsForEconomy?: number;
  /** Player names: the final tie-break is name A–Z (R-STA). Falls back to player id. */
  names?: Record<string, string>;
}

/** Leaderboard minimums for short-format cricket (R-STA-18/19, G-11). */
export const MIN_BALLS_FOR_STRIKE_RATE = 10;
export const MIN_BALLS_FOR_ECONOMY = 6;

export function leaderboard(stats: PlayerStats[], key: LeaderboardKey, opts: LeaderboardOptions = {}): LeaderboardEntry[] {
  const limit = opts.limit ?? 10;
  const minSR = opts.minBallsForStrikeRate ?? MIN_BALLS_FOR_STRIKE_RATE;
  const minEco = opts.minBallsForEconomy ?? MIN_BALLS_FOR_ECONOMY;
  let rows: (LeaderboardEntry & { tie: number })[] = [];

  switch (key) {
    case "runs":
      rows = stats
        .filter((s) => s.batting.innings > 0 && s.batting.runs > 0)
        .map((s) => ({
          playerId: s.playerId,
          value: s.batting.runs,
          display: String(s.batting.runs),
          detail: `${s.batting.innings} inns · SR ${fmt(sr(s.batting.runs, s.batting.balls), 1)}`,
          tie: -s.batting.balls,
        }));
      break;
    case "highest":
      rows = stats
        .filter((s) => s.batting.innings > 0 && s.batting.highest > 0)
        .map((s) => ({
          playerId: s.playerId,
          value: s.batting.highest,
          display: `${s.batting.highest}${s.batting.highestNotOut ? "*" : ""}`,
          tie: s.batting.highestNotOut ? 1 : 0,
        }));
      break;
    case "wickets":
      rows = stats
        .filter((s) => s.bowling.wickets > 0)
        .map((s) => ({
          playerId: s.playerId,
          value: s.bowling.wickets,
          display: String(s.bowling.wickets),
          detail: `Econ ${fmt(eco(s.bowling.runs, s.bowling.legalBalls), 2)}`,
          tie: -s.bowling.runs,
        }));
      break;
    case "bestBowling":
      rows = stats
        .filter((s) => s.bowling.best && s.bowling.best.wickets > 0)
        .map((s) => ({
          playerId: s.playerId,
          value: s.bowling.best!.wickets,
          display: `${s.bowling.best!.wickets}/${s.bowling.best!.runs}`,
          tie: -s.bowling.best!.runs,
        }));
      break;
    case "fielding":
      rows = stats
        .filter((s) => fieldingDismissals(s.fielding) > 0)
        .map((s) => ({
          playerId: s.playerId,
          value: fieldingDismissals(s.fielding),
          display: String(fieldingDismissals(s.fielding)),
          detail: `${s.fielding.catches} ct · ${s.fielding.runOuts} ro · ${s.fielding.stumpings} st`,
          tie: s.fielding.catches,
        }));
      break;
    case "strikeRate":
      rows = stats
        .filter((s) => s.batting.balls >= minSR)
        .map((s) => {
          const v = sr(s.batting.runs, s.batting.balls) ?? 0;
          return { playerId: s.playerId, value: v, display: fmt(v, 1), detail: `${s.batting.runs} runs`, tie: s.batting.runs };
        });
      break;
    case "economy":
      rows = stats
        .filter((s) => s.bowling.legalBalls >= minEco)
        .map((s) => {
          const v = eco(s.bowling.runs, s.bowling.legalBalls) ?? 0;
          // Lower is better: negate for sorting, keep display positive.
          return { playerId: s.playerId, value: -v, display: fmt(v, 2), detail: `${oversFrom(s.bowling.legalBalls)} ov`, tie: s.bowling.wickets };
        });
      break;
    case "sixes":
      rows = stats
        .filter((s) => s.batting.sixes > 0)
        .map((s) => ({ playerId: s.playerId, value: s.batting.sixes, display: String(s.batting.sixes), tie: -s.batting.balls }));
      break;
    case "fours":
      rows = stats
        .filter((s) => s.batting.fours > 0)
        .map((s) => ({ playerId: s.playerId, value: s.batting.fours, display: String(s.batting.fours), tie: -s.batting.balls }));
      break;
  }
  const nameOf = (id: string) => opts.names?.[id] ?? id;
  return rows
    .sort((a, b) => b.value - a.value || b.tie - a.tie || nameOf(a.playerId).localeCompare(nameOf(b.playerId)))
    .slice(0, limit)
    .map((row) => ({ playerId: row.playerId, value: row.value, display: row.display, detail: row.detail }));
}

function sr(runs: number, balls: number) {
  return balls ? (runs / balls) * 100 : null;
}
function eco(runs: number, balls: number) {
  return balls ? (runs / balls) * BALLS_PER_OVER : null;
}
function oversFrom(balls: number) {
  return `${Math.floor(balls / BALLS_PER_OVER)}.${balls % BALLS_PER_OVER}`;
}
export function fmt(n: number | null | undefined, digits = 2): string {
  return n === null || n === undefined || !Number.isFinite(n) ? "–" : n.toFixed(digits);
}

// ─── Points table ───────────────────────────────────────────────────────────

export interface TableRow {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  nrr: number;
  /** Still level with another row after points, NRR and wins (R-TBL-06 "Level" badge). */
  level?: boolean;
}

export interface PointsTableOptions {
  /** Team names for the final A–Z tie-break (falls back to team id). */
  teamNames?: Record<string, string>;
}

/** Statuses whose result counts in a table (R-TBL-02; a walkover is "completed"). */
export function countsForTable(status: MatchStatus): boolean {
  return status === "completed" || status === "abandoned";
}

/**
 * League table (R-TBL-01..06). NRR = runs scored per over − runs conceded per
 * over over innings 1–2 only (no super overs, G-07). A side all out (or out of
 * batters, R-SCO-31d) is charged its innings' full overs limit. No result,
 * abandoned, walkover and awarded matches don't count towards NRR. With a
 * revised target the side batting first is credited with (target − 1) runs
 * from the chasing side's overs limit (R-TBL-05).
 * Sort: points, NRR, wins, head-to-head, name.
 */
export function pointsTable(teamIds: string[], matches: MatchData[], points: PointsRules, opts: PointsTableOptions = {}): TableRow[] {
  const rows = new Map<string, TableRow>(
    teamIds.map((id) => [
      id,
      { teamId: id, played: 0, won: 0, lost: 0, tied: 0, noResult: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0 },
    ]),
  );
  /** head-to-head wins: "winner|loser" → count */
  const h2h = new Map<string, number>();

  for (const m of matches) {
    if (!countsForTable(m.status)) continue;
    if (!m.teamAId || !m.teamBId) continue;
    const a = rows.get(m.teamAId);
    const b = rows.get(m.teamBId);
    if (!a || !b) continue;
    a.played++;
    b.played++;
    const res = m.result;
    if (res && isWalkover(res) && res.winnerTeamId) {
      const [w, l] = res.winnerTeamId === a.teamId ? [a, b] : [b, a];
      w.won++;
      l.lost++;
      w.points += points.walkoverWin ?? points.win;
      l.points += points.walkoverLoss ?? points.loss;
      h2h.set(`${w.teamId}|${l.teamId}`, (h2h.get(`${w.teamId}|${l.teamId}`) ?? 0) + 1);
      continue; // excluded from NRR
    }
    if (!res || res.type === "no-result" || m.status === "abandoned") {
      a.noResult++;
      b.noResult++;
      a.points += points.noResult;
      b.points += points.noResult;
      continue;
    }
    if (res.type === "tie") {
      // A tie stays a tie in a table, even if a super over / admin picked a winner (R-RES-03).
      a.tied++;
      b.tied++;
      a.points += points.tie;
      b.points += points.tie;
    } else {
      const [w, l] = res.winnerTeamId === a.teamId ? [a, b] : [b, a];
      w.won++;
      l.lost++;
      w.points += points.win;
      l.points += points.loss;
      h2h.set(`${w.teamId}|${l.teamId}`, (h2h.get(`${w.teamId}|${l.teamId}`) ?? 0) + 1);
    }
    for (const f of nrrFigures(m)) {
      const bat = rows.get(f.battingTeamId);
      const bowl = rows.get(f.bowlingTeamId);
      if (bat) {
        bat.runsFor += f.runs;
        bat.ballsFaced += f.balls;
      }
      if (bowl) {
        bowl.runsAgainst += f.runs;
        bowl.ballsBowled += f.balls;
      }
    }
  }

  for (const r of rows.values()) {
    const forRate = r.ballsFaced ? (r.runsFor / r.ballsFaced) * BALLS_PER_OVER : 0;
    const againstRate = r.ballsBowled ? (r.runsAgainst / r.ballsBowled) * BALLS_PER_OVER : 0;
    r.nrr = r.ballsFaced || r.ballsBowled ? forRate - againstRate : 0;
  }

  const name = (id: string) => opts.teamNames?.[id] ?? id;
  const nrrKey = (r: TableRow) => r.nrr.toFixed(3);
  const sameStanding = (x: TableRow, y: TableRow) => x.points === y.points && nrrKey(x) === nrrKey(y) && x.won === y.won;
  const sorted = [...rows.values()].sort(
    (x, y) =>
      y.points - x.points ||
      Number(nrrKey(y)) - Number(nrrKey(x)) ||
      y.won - x.won ||
      (h2h.get(`${y.teamId}|${x.teamId}`) ?? 0) - (h2h.get(`${x.teamId}|${y.teamId}`) ?? 0) ||
      name(x.teamId).localeCompare(name(y.teamId)),
  );
  for (const r of sorted) {
    if (sorted.some((o) => o !== r && sameStanding(o, r))) r.level = true;
  }
  return sorted;
}

/** Per-innings NRR figures of a completed match (innings 1–2), R-TBL-04/05. */
export function nrrFigures(m: MatchData): { battingTeamId: string; bowlingTeamId: string; runs: number; balls: number }[] {
  const inns = m.innings.filter((i) => !isSuperOverInnings(i)).sort((a, b) => a.number - b.number);
  const sums = inns.map((inn) => summarizeInnings(m, inn));
  const out = inns.map((inn, i) => {
    const s = sums[i];
    const allOut = s.isAllOut || inn.endReason === "all-out" || inn.endReason === "no-batters";
    return { battingTeamId: inn.battingTeamId, bowlingTeamId: inn.bowlingTeamId, runs: s.runs, balls: allOut ? s.ballsLimit : s.legalBalls };
  });
  // Revised target (R-TBL-05): side batting first credited with (target − 1) from the chase's overs limit.
  if (inns.length === 2 && inns[1].target !== null && inns[1].target !== sums[0].runs + 1) {
    out[0] = { ...out[0], runs: inns[1].target - 1, balls: sums[1].ballsLimit };
  }
  return out;
}

export function formatNrr(nrr: number): string {
  const s = nrr.toFixed(3);
  return nrr > 0 ? `+${s}` : s;
}
