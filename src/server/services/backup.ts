import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, type Tx } from "@/db";
import {
  appMeta,
  balls,
  divisionTeams,
  divisions,
  innings,
  matches,
  players,
  teamPlayers,
  teams,
  tournaments,
} from "@/db/schema";
import { UserError } from "./errors";

/**
 * Backup / restore and data migration.
 *
 * A backup is one JSON file with every table. The same file moves data from
 * local Postgres to a cloud Postgres (export locally → import in the cloud app,
 * or `npm run db:export` / `npm run db:import`).
 *
 * Version 1 files come from the earlier browser-only (IndexedDB) build and are
 * converted on import.
 */

export const BACKUP_APP_ID = "crease";
export const BACKUP_VERSION = 2;

/** Insert order respects foreign keys; delete order is the reverse. */
const TABLES = {
  players,
  teams,
  teamPlayers,
  tournaments,
  divisions,
  divisionTeams,
  matches,
  innings,
  balls,
  appMeta,
} as const;
export type BackupTable = keyof typeof TABLES;
export const BACKUP_TABLES = Object.keys(TABLES) as BackupTable[];

type Row = Record<string, unknown>;

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  counts: Record<BackupTable, number>;
  data: Record<BackupTable, Row[]>;
}

const DATE_KEYS = new Set(["createdAt", "updatedAt", "scheduledAt", "startedAt", "completedAt"]);

export async function exportAll(): Promise<BackupFile> {
  const data = {} as BackupFile["data"];
  await db.transaction(
    async (tx) => {
      for (const name of BACKUP_TABLES) data[name] = (await tx.select().from(TABLES[name] as PgTable)) as Row[];
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return {
    app: BACKUP_APP_ID,
    schemaVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    counts: countsOf(data),
    data,
  };
}

function countsOf(data: BackupFile["data"]): BackupFile["counts"] {
  return Object.fromEntries(BACKUP_TABLES.map((t) => [t, data[t]?.length ?? 0])) as BackupFile["counts"];
}

// ─── Parsing & conversion ───────────────────────────────────────────────────

const envelope = z.looseObject({
  app: z.literal(BACKUP_APP_ID),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  data: z.record(z.string(), z.array(z.looseObject({}))),
});

const v1Player = z.looseObject({
  id: z.string(),
  name: z.string().min(1),
  role: z.string().optional(),
  battingHand: z.string().optional(),
  bowlingStyle: z.string().optional(),
  jerseyNo: z.number().optional(),
  archived: z.boolean().optional(),
});
const v1Team = z.looseObject({
  id: z.string(),
  name: z.string().min(1),
  shortName: z.string(),
  colour: z.string(),
  icon: z.string(),
  playerIds: z.array(z.string()),
  captainId: z.string().optional(),
  keeperId: z.string().optional(),
  archived: z.boolean().optional(),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parse a backup (v1 browser or v2 database). Throws `UserError` with a friendly message. */
export function parseBackup(text: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new UserError("This file isn't valid JSON. Is it a Crease backup?");
  }
  const env = envelope.safeParse(json);
  if (!env.success) throw new UserError("This file isn't a Crease backup.");
  const { schemaVersion, data, exportedAt } = env.data;
  if (schemaVersion > BACKUP_VERSION) throw new UserError("This backup was made by a newer version of Crease.");

  if (schemaVersion === 1) return convertV1(data, exportedAt);

  const out = {} as BackupFile["data"];
  for (const t of BACKUP_TABLES) out[t] = (data[t] ?? []) as Row[];
  for (const p of out.players) if (!p.id || !p.name) throw new UserError("The backup file is damaged (players).");
  for (const t of out.teams) if (!t.id || !t.name) throw new UserError("The backup file is damaged (teams).");
  const seen = new Map<string, string>();
  for (const tp of out.teamPlayers) {
    const pid = String(tp.playerId);
    if (seen.has(pid) && seen.get(pid) !== String(tp.teamId)) {
      const name = out.players.find((p) => p.id === pid)?.name ?? pid;
      throw new UserError(`The backup puts ${name} in more than one team. A player can only be in one team.`);
    }
    seen.set(pid, String(tp.teamId));
  }
  return { app: BACKUP_APP_ID, schemaVersion: BACKUP_VERSION, exportedAt, counts: countsOf(out), data: out };
}

/** v1 = browser (IndexedDB) build: players + teams with `playerIds` arrays. */
function convertV1(data: Record<string, unknown[]>, exportedAt: string): BackupFile {
  const ps = z.array(v1Player).safeParse(data.players ?? []);
  const ts = z.array(v1Team).safeParse(data.teams ?? []);
  if (!ps.success || !ts.success) throw new UserError("The backup file is damaged.");
  const ok = (id: string) => UUID.test(id);
  const playerRows: Row[] = ps.data.filter((p) => ok(p.id)).map((p) => ({
    id: p.id,
    name: p.name,
    gender: null,
    dateOfBirth: null,
    role: p.role ?? "allrounder",
    battingHand: p.battingHand ?? "right",
    bowlingStyle: p.bowlingStyle ?? "pace",
    jerseyNo: p.jerseyNo ?? null,
    archived: !!p.archived,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }));
  const ids = new Set(playerRows.map((p) => p.id as string));
  const teamRows: Row[] = [];
  const squad: Row[] = [];
  const assigned = new Set<string>(); // the old browser version let a player be in several teams; keep the first
  for (const t of ts.data.filter((t) => ok(t.id))) {
    teamRows.push({
      id: t.id,
      name: t.name,
      shortName: t.shortName,
      colour: t.colour,
      icon: t.icon,
      category: "open",
      ageGroup: "open",
      captainId: t.captainId && ids.has(t.captainId) ? t.captainId : null,
      keeperId: t.keeperId && ids.has(t.keeperId) ? t.keeperId : null,
      archived: !!t.archived,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    });
    t.playerIds
      .filter((p) => ids.has(p) && !assigned.has(p))
      .forEach((playerId, i) => {
        assigned.add(playerId);
        squad.push({ teamId: t.id, playerId, position: i + 1 });
      });
  }
  for (const t of teamRows) {
    for (const k of ["captainId", "keeperId"] as const) {
      if (t[k] && !squad.some((x) => x.teamId === t.id && x.playerId === t[k])) t[k] = null;
    }
  }
  const out = Object.fromEntries(BACKUP_TABLES.map((t) => [t, []])) as unknown as BackupFile["data"];
  out.players = playerRows;
  out.teams = teamRows;
  out.teamPlayers = squad;
  return { app: BACKUP_APP_ID, schemaVersion: BACKUP_VERSION, exportedAt, counts: countsOf(out), data: out };
}

function revive(row: Row): Row {
  const r: Row = {};
  for (const [k, v] of Object.entries(row)) r[k] = DATE_KEYS.has(k) && typeof v === "string" ? new Date(v) : v;
  return r;
}

// ─── Restore ────────────────────────────────────────────────────────────────

export type RestoreMode = "replace" | "merge";

export interface RestoreSummary {
  mode: RestoreMode;
  written: Record<BackupTable, number>;
}

const PRIMARY: Record<BackupTable, string[]> = {
  players: ["id"],
  teams: ["id"],
  teamPlayers: ["teamId", "playerId"],
  tournaments: ["id"],
  divisions: ["id"],
  divisionTeams: ["divisionId", "teamId"],
  matches: ["id"],
  innings: ["id"],
  balls: ["id"],
  appMeta: ["key"],
};

async function insertChunks(tx: Tx, name: BackupTable, rows: Row[], mode: RestoreMode): Promise<number> {
  const table = TABLES[name] as PgTable;
  let written = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map(revive);
    if (mode === "replace") {
      await tx.insert(table).values(chunk as never);
      written += chunk.length;
      continue;
    }
    // Merge: insert new rows; for existing ones keep whichever copy is newer.
    const cols = (table as unknown as Record<string, unknown>);
    const target = PRIMARY[name].map((k) => cols[k]) as never;
    const hasUpdated = "updatedAt" in cols && name !== "appMeta";
    if (hasUpdated) {
      const set = Object.fromEntries(
        Object.keys(chunk[0]).filter((k) => !PRIMARY[name].includes(k) && k in cols).map((k) => [k, sql.raw(`excluded."${snake(k)}"`)]),
      );
      const res = await tx
        .insert(table)
        .values(chunk as never)
        .onConflictDoUpdate({ target, set, setWhere: sql`excluded.updated_at >= ${sql.raw(`"${tableName(name)}"."updated_at"`)}` })
        .returning();
      written += res.length;
    } else {
      // Squad rows: a player already on another local team stays there (one team per player).
      const res = await tx
        .insert(table)
        .values(chunk as never)
        .onConflictDoNothing(name === "teamPlayers" ? undefined : { target })
        .returning();
      written += res.length;
    }
  }
  return written;
}

function snake(k: string) {
  return k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}
function tableName(name: BackupTable) {
  return snake(name);
}

export async function restoreBackup(backup: BackupFile, mode: RestoreMode): Promise<RestoreSummary> {
  const written = Object.fromEntries(BACKUP_TABLES.map((t) => [t, 0])) as RestoreSummary["written"];
  await db.transaction(async (tx) => {
    if (mode === "replace") await truncateAll(tx);
    for (const name of BACKUP_TABLES) {
      const rows = backup.data[name] ?? [];
      if (name === "appMeta" && mode === "merge") continue; // keep this install's settings
      if (rows.length) written[name] = await insertChunks(tx, name, rows, mode);
    }
  });
  return { mode, written };
}

async function truncateAll(tx: Tx) {
  await tx.execute(
    sql.raw(`truncate table ${BACKUP_TABLES.map((t) => `"${tableName(t)}"`).join(", ")} restart identity cascade`),
  );
}

export async function clearAllData(): Promise<void> {
  await db.transaction(truncateAll);
}

export async function databaseInfo() {
  const url = process.env.DATABASE_URL ?? "";
  let host = "unknown";
  let database = "";
  try {
    const u = new URL(url);
    host = u.hostname + (u.port ? `:${u.port}` : "");
    database = u.pathname.replace(/^\//, "");
  } catch {
    /* ignore */
  }
  const [{ version }] = (await db.execute(sql`select current_setting('server_version') as version`)).rows as { version: string }[];
  let migrations = 0;
  try {
    const r = await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    migrations = (r.rows[0] as { n: number }).n;
  } catch {
    /* table missing when migrations were applied by push */
  }
  const sizes = await Promise.all(
    BACKUP_TABLES.map(async (t) => {
      const r = await db.execute(sql.raw(`select count(*)::int as n from "${tableName(t)}"`));
      return [t, (r.rows[0] as { n: number }).n] as const;
    }),
  );
  return {
    host,
    database,
    local: /^(localhost|127\.0\.0\.1|::1)/.test(host),
    version,
    migrations,
    counts: Object.fromEntries(sizes) as Record<BackupTable, number>,
  };
}
