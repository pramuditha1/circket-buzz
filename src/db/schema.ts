/**
 * PostgreSQL schema (Drizzle ORM). Column names are snake_case in the database
 * (via `casing: "snake_case"`), camelCase in TypeScript.
 *
 * Change the schema → `npm run db:generate` (writes a SQL migration to /drizzle)
 * → `npm run db:migrate`. The same migrations run unchanged on a cloud Postgres.
 */
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  AgeGroupKey,
  BattingHand,
  BowlingStyle,
  DismissalKind,
  DivisionStatus,
  Gender,
  InningsEndReason,
  MatchResult,
  MatchRules,
  MatchStage,
  MatchStatus,
  PlayerRole,
  PointsRules,
  TeamCategory,
  TeamSlotSource,
  TossDecision,
  TournamentFormat,
  TournamentStatus,
} from "../domain/types";
import type { DrawCanvas } from "../domain/draw-canvas";

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ─── Players & teams ────────────────────────────────────────────────────────

export const players = pgTable(
  "players",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    gender: text().$type<Gender>(),
    /** ISO date string `YYYY-MM-DD`. Used for age-group eligibility. */
    dateOfBirth: date({ mode: "string" }),
    role: text().$type<PlayerRole>().notNull().default("allrounder"),
    battingHand: text().$type<BattingHand>().notNull().default("right"),
    bowlingStyle: text().$type<BowlingStyle>().notNull().default("pace"),
    jerseyNo: integer(),
    archived: boolean().notNull().default(false),
    ...timestamps,
  },
  (t) => [index("players_name_idx").on(t.name)],
);

export const teams = pgTable("teams", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  shortName: text().notNull(),
  colour: text().notNull(),
  icon: text().notNull(),
  category: text().$type<TeamCategory>().notNull().default("open"),
  ageGroup: text().$type<AgeGroupKey>().notNull().default("open"),
  captainId: uuid().references(() => players.id, { onDelete: "set null" }),
  keeperId: uuid().references(() => players.id, { onDelete: "set null" }),
  archived: boolean().notNull().default(false),
  ...timestamps,
});

export const teamPlayers = pgTable(
  "team_players",
  {
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    position: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  // A player belongs to at most ONE team: enforced here so no code path can break it.
  (t) => [primaryKey({ columns: [t.teamId, t.playerId] }), uniqueIndex("team_players_player_uq").on(t.playerId)],
);

// ─── Tournaments & divisions ────────────────────────────────────────────────

export const tournaments = pgTable("tournaments", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  venue: text(),
  startDate: date({ mode: "string" }),
  /** Players' ages are measured on this date (defaults to the start date). */
  ageCutoffDate: date({ mode: "string" }),
  status: text().$type<TournamentStatus>().notNull().default("draft"),
  defaultRules: jsonb().$type<MatchRules>().notNull(),
  points: jsonb().$type<PointsRules>().notNull(),
  ...timestamps,
});

/** A division is one competition inside a tournament, e.g. "U15 Girls", with its own draw. */
export const divisions = pgTable(
  "divisions",
  {
    id: uuid().primaryKey().defaultRandom(),
    tournamentId: uuid()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    name: text().notNull(),
    category: text().$type<TeamCategory>().notNull(),
    ageGroup: text().$type<AgeGroupKey>().notNull(),
    format: text().$type<TournamentFormat>().notNull().default("league"),
    doubleRoundRobin: boolean().notNull().default(false),
    groupCount: integer().notNull().default(2),
    qualifiersPerGroup: integer().notNull().default(2),
    rules: jsonb().$type<MatchRules>().notNull(),
    /** The draw as the user drew it (boxes and links). Fixtures are compiled from it on publish. */
    drawCanvas: jsonb().$type<DrawCanvas>(),
    status: text().$type<DivisionStatus>().notNull().default("draft"),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("divisions_tournament_idx").on(t.tournamentId)],
);

export const divisionTeams = pgTable(
  "division_teams",
  {
    divisionId: uuid()
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: "restrict" }),
    seed: integer().notNull().default(0),
    groupName: text(),
  },
  (t) => [primaryKey({ columns: [t.divisionId, t.teamId] })],
);

// ─── Matches & scoring ──────────────────────────────────────────────────────

export const matches = pgTable(
  "matches",
  {
    id: uuid().primaryKey().defaultRandom(),
    tournamentId: uuid().references(() => tournaments.id, { onDelete: "cascade" }),
    divisionId: uuid().references(() => divisions.id, { onDelete: "cascade" }),
    stage: text().$type<MatchStage>().notNull(),
    round: integer().notNull().default(1),
    matchNo: integer().notNull().default(1),
    label: text(),
    groupName: text(),
    teamAId: uuid().references(() => teams.id, { onDelete: "restrict" }),
    teamBId: uuid().references(() => teams.id, { onDelete: "restrict" }),
    teamASource: jsonb().$type<TeamSlotSource>(),
    teamBSource: jsonb().$type<TeamSlotSource>(),
    venue: text(),
    scheduledAt: timestamp({ withTimezone: true }),
    /** Snapshot of rules when the match was created. */
    rules: jsonb().$type<MatchRules>().notNull(),
    tossWinnerId: uuid(),
    tossDecision: text().$type<TossDecision>(),
    /** teamId → player ids picked for this match. */
    playingXi: jsonb().$type<Record<string, string[]>>(),
    status: text().$type<MatchStatus>().notNull().default("scheduled"),
    result: jsonb().$type<MatchResult>(),
    startedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("matches_division_idx").on(t.divisionId), index("matches_status_idx").on(t.status)],
);

export const innings = pgTable(
  "innings",
  {
    id: uuid().primaryKey().defaultRandom(),
    matchId: uuid()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    battingTeamId: uuid().notNull(),
    bowlingTeamId: uuid().notNull(),
    target: integer(),
    oversLimit: integer(),
    status: text().$type<"live" | "completed">().notNull().default("live"),
    endReason: text().$type<InningsEndReason>(),
    /** Crease state: who is in right now. null = the scorer must pick. */
    strikerId: uuid(),
    nonStrikerId: uuid(),
    bowlerId: uuid(),
    ...timestamps,
  },
  (t) => [uniqueIndex("innings_match_number_uq").on(t.matchId, t.number)],
);

export const balls = pgTable(
  "balls",
  {
    id: uuid().primaryKey().defaultRandom(),
    matchId: uuid()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    inningsId: uuid()
      .notNull()
      .references(() => innings.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    strikerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    nonStrikerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    bowlerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    batRuns: integer().notNull().default(0),
    wides: integer().notNull().default(0),
    noBalls: integer().notNull().default(0),
    byes: integer().notNull().default(0),
    legByes: integer().notNull().default(0),
    penalty: integer().notNull().default(0),
    wicketKind: text().$type<DismissalKind>(),
    playerOutId: uuid(),
    fielderId: uuid(),
    freeHit: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("balls_innings_seq_uq").on(t.inningsId, t.seq), index("balls_match_idx").on(t.matchId)],
);

export const appMeta = pgTable("app_meta", {
  key: text().primaryKey(),
  value: jsonb().$type<unknown>(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// ─── Row types ──────────────────────────────────────────────────────────────

export type PlayerRow = typeof players.$inferSelect;
export type TeamRow = typeof teams.$inferSelect;
export type TeamPlayerRow = typeof teamPlayers.$inferSelect;
export type TournamentRow = typeof tournaments.$inferSelect;
export type DivisionRow = typeof divisions.$inferSelect;
export type DivisionTeamRow = typeof divisionTeams.$inferSelect;
export type MatchRow = typeof matches.$inferSelect;
export type InningsRow = typeof innings.$inferSelect;
export type BallRow = typeof balls.$inferSelect;
