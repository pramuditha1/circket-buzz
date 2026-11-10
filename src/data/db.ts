import Dexie, { type EntityTable } from "dexie";
import type {
  Ball,
  Innings,
  Match,
  MetaEntry,
  Player,
  Team,
  Tournament,
} from "@/domain/types";

/**
 * IndexedDB schema (Dexie). Only primary keys and *indexed* fields are listed;
 * other properties are stored but not indexed.
 *
 * Changing the schema? Add a new `this.version(n)` block with an `.upgrade()`
 * and bump `SCHEMA_VERSION`. Backups carry the version and are migrated on import.
 */
export const SCHEMA_VERSION = 1;

export const TABLES = [
  "players",
  "teams",
  "tournaments",
  "matches",
  "innings",
  "balls",
  "meta",
] as const;
export type TableName = (typeof TABLES)[number];

export class CreaseDB extends Dexie {
  players!: EntityTable<Player, "id">;
  teams!: EntityTable<Team, "id">;
  tournaments!: EntityTable<Tournament, "id">;
  matches!: EntityTable<Match, "id">;
  innings!: EntityTable<Innings, "id">;
  balls!: EntityTable<Ball, "id">;
  meta!: EntityTable<MetaEntry, "key">;

  constructor(name = "crease") {
    super(name);
    this.version(SCHEMA_VERSION).stores({
      players: "id, name, archived, updatedAt",
      teams: "id, name, archived, updatedAt",
      tournaments: "id, status, createdAt",
      matches: "id, tournamentId, status, [tournamentId+round], updatedAt",
      innings: "id, matchId, [matchId+number]",
      balls: "id, matchId, inningsId, [inningsId+seq]",
      meta: "key",
    });
  }
}

/** The app's single database instance. Safe to import on the server (it only opens in the browser). */
export const db = new CreaseDB();
