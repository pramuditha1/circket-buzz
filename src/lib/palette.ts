import { hashString } from "@/lib/utils";

export interface TeamColour {
  key: string;
  name: string;
  /** Badge background. */
  bg: string;
  /** Text/icon colour on `bg` (checked for WCAG AA contrast). */
  fg: string;
}

/** Team colours. All bg/fg pairs meet at least 4.5:1 contrast. */
export const TEAM_COLOURS: TeamColour[] = [
  { key: "red", name: "Red", bg: "#dc2626", fg: "#ffffff" },
  { key: "maroon", name: "Maroon", bg: "#7f1d1d", fg: "#ffffff" },
  { key: "orange", name: "Orange", bg: "#c2410c", fg: "#ffffff" },
  { key: "amber", name: "Amber", bg: "#b45309", fg: "#ffffff" },
  { key: "yellow", name: "Yellow", bg: "#facc15", fg: "#1c1917" },
  { key: "lime", name: "Lime", bg: "#a3e635", fg: "#1a2e05" },
  { key: "green", name: "Green", bg: "#15803d", fg: "#ffffff" },
  { key: "teal", name: "Teal", bg: "#0f766e", fg: "#ffffff" },
  { key: "sky", name: "Sky", bg: "#0369a1", fg: "#ffffff" },
  { key: "blue", name: "Blue", bg: "#1d4ed8", fg: "#ffffff" },
  { key: "navy", name: "Navy", bg: "#1e3a8a", fg: "#ffffff" },
  { key: "violet", name: "Violet", bg: "#6d28d9", fg: "#ffffff" },
  { key: "pink", name: "Pink", bg: "#be185d", fg: "#ffffff" },
  { key: "steel", name: "Steel blue", bg: "#36648b", fg: "#ffffff" },
  { key: "gold", name: "Gold", bg: "#eab308", fg: "#1c1917" },
  { key: "dark-gold", name: "Dark gold", bg: "#854d0e", fg: "#fef3c7" },
  { key: "electric", name: "Electric blue", bg: "#2563eb", fg: "#ffffff" },
  { key: "ocean", name: "Ocean blue", bg: "#0e7490", fg: "#ffffff" },
  { key: "gold-red", name: "Gold red", bg: "#a63c06", fg: "#fde68a" },
  { key: "slate", name: "Slate", bg: "#334155", fg: "#ffffff" },
];

const BY_KEY = new Map(TEAM_COLOURS.map((c) => [c.key, c]));

export function teamColour(key: string | undefined): TeamColour {
  return (key && BY_KEY.get(key)) || TEAM_COLOURS[TEAM_COLOURS.length - 1];
}

/** Deterministic avatar colour for a player (from their id). */
export function avatarColour(seed: string): TeamColour {
  return TEAM_COLOURS[hashString(seed) % TEAM_COLOURS.length];
}
