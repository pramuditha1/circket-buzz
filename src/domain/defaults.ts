import type { MatchRules, PointsRules } from "./types";

/** Sensible defaults for a typical short-format club game. */
export function defaultMatchRules(overs = 10, playersPerSide = 11): MatchRules {
  return {
    oversPerInnings: overs,
    playersPerSide,
    maxOversPerBowler: defaultMaxOversPerBowler(overs),
    wideRuns: 1,
    noBallRuns: 1,
    freeHit: true,
    lastManStands: false,
  };
}

/** Standard limited-overs convention: each bowler may bowl a fifth of the overs (rounded up). */
export function defaultMaxOversPerBowler(overs: number): number {
  return Math.max(1, Math.ceil(overs / 5));
}

export const DEFAULT_POINTS: PointsRules = { win: 2, tie: 1, noResult: 1, loss: 0 };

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
