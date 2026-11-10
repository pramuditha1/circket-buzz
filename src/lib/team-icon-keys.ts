/**
 * Team badge icon keys. Kept free of React so the data layer can use them;
 * `components/team-icons.tsx` maps each key to an icon component.
 */
export const TEAM_ICON_KEYS = [
  "shield",
  "flame",
  "zap",
  "crown",
  "star",
  "swords",
  "rocket",
  "mountain",
  "waves",
  "sun",
  "moon",
  "bird",
  "cat",
  "squirrel",
  "rabbit",
  "turtle",
  "feather",
  "anchor",
  "trophy",
  "target",
  "leaf",
  "tree",
  "tornado",
  "snowflake",
  "gem",
  "ghost",
  "castle",
  "axe",
  "fish",
  "panda",
  "sparkles",
  "medal",
] as const;

export type TeamIconKey = (typeof TEAM_ICON_KEYS)[number];
