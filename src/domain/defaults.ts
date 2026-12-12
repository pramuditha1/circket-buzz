import type { MatchRules, PointsRules } from "./types";

/** Family short-format defaults (R-CFG-01..08): 6 overs, 8 players, ceil(overs ÷ 5) overs per bowler. */
export function defaultMatchRules(overs = 6, playersPerSide = 8): MatchRules {
  return {
    oversPerInnings: overs,
    playersPerSide,
    maxOversPerBowler: defaultMaxOversPerBowler(overs),
    wideRuns: 1,
    noBallRuns: 1,
    freeHit: true,
    lastManStands: false,
    retireAtRuns: null,
  };
}

/** Standard limited-overs convention: each bowler may bowl a fifth of the overs (rounded up). */
export function defaultMaxOversPerBowler(overs: number): number {
  return Math.max(1, Math.ceil(overs / 5));
}

/**
 * Effective per-bowler over limit for an innings (R-CFG-03/10): the configured number, or
 * auto (`maxOversPerBowler` 0/missing) = ceil(overs ÷ 5) of that innings' overs limit.
 */
export function bowlerOverLimit(rules: Pick<MatchRules, "maxOversPerBowler" | "oversPerInnings">, oversLimit?: number | null): number {
  if (rules.maxOversPerBowler && rules.maxOversPerBowler > 0) return rules.maxOversPerBowler;
  return defaultMaxOversPerBowler(oversLimit ?? rules.oversPerInnings);
}

/** R-CFG-07: may the last batter bat alone? (`lastBatterCanBat` alias wins over `lastManStands`.) */
export function lastBatterCanBat(rules: Pick<MatchRules, "lastManStands" | "lastBatterCanBat">): boolean {
  return rules.lastBatterCanBat ?? !!rules.lastManStands;
}

/** R-CFG-08: retire-at-N threshold, or null when off. */
export function retireAtRuns(rules: Pick<MatchRules, "retireAtRuns">): number | null {
  return rules.retireAtRuns && rules.retireAtRuns > 0 ? rules.retireAtRuns : null;
}

/** R-CFG-11 feasibility: enough bowlers for the overs? Returns a message, or null when fine. */
export function bowlingFeasibilityIssue(rules: Pick<MatchRules, "maxOversPerBowler" | "oversPerInnings" | "playersPerSide">): string | null {
  const limit = bowlerOverLimit(rules);
  return limit * rules.playersPerSide >= rules.oversPerInnings ? null : `Not enough bowlers for ${rules.oversPerInnings} overs`;
}

export const DEFAULT_POINTS: PointsRules = { win: 2, tie: 1, noResult: 1, loss: 0, walkoverWin: 2, walkoverLoss: 0 };

/** Suggest a 3-letter team code from a team name: "Royal Lions" → "RLI", "Tigers" → "TIG". */
export function suggestShortName(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  if (words.length === 2) return (words[0][0] + words[1].slice(0, 2)).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/** Initials for avatars: "Kumar Sangakkara" → "KS", "Murali" → "MU". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

const ROLE_CYCLE = ["batter", "bowler", "allrounder", "keeper"] as const;

/** Tap-to-cycle order for player roles. */
export function nextRole(role: (typeof ROLE_CYCLE)[number]): (typeof ROLE_CYCLE)[number] {
  return ROLE_CYCLE[(ROLE_CYCLE.indexOf(role) + 1) % ROLE_CYCLE.length];
}
