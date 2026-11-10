import { z } from "zod";
import { db, SCHEMA_VERSION, TABLES, type TableName } from "@/data/db";
import { META_KEYS } from "@/domain/types";
import { nowIso } from "@/lib/utils";

/**
 * Backup / restore: the durability and portability layer that replaces a server DB.
 *
 * A backup is a single, human-readable JSON file holding every table.
 * Restore validates the file, migrates it to the current schema, then either
 * replaces everything or merges by id (newer `updatedAt` wins).
 */

export const BACKUP_APP_ID = "crease";

export type BackupCounts = Record<TableName, number>;

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  counts: BackupCounts;
  data: Record<TableName, Record<string, unknown>[]>;
}

// ─── Validation ─────────────────────────────────────────────────────────────

const iso = z.string().min(1);
const entity = { id: z.string().min(1), createdAt: iso, updatedAt: iso };

const recordSchemas = {
  players: z.looseObject({ ...entity, name: z.string().min(1), role: z.string() }),
  teams: z.looseObject({ ...entity, name: z.string().min(1), playerIds: z.array(z.string()) }),
  tournaments: z.looseObject({ ...entity, name: z.string().min(1), format: z.string(), teamIds: z.array(z.string()) }),
  matches: z.looseObject({ ...entity, status: z.string(), rules: z.looseObject({}) }),
  innings: z.looseObject({ ...entity, matchId: z.string(), number: z.number().int() }),
  balls: z.looseObject({ ...entity, matchId: z.string(), inningsId: z.string(), seq: z.number().int() }),
  meta: z.looseObject({ key: z.string().min(1) }),
} satisfies Record<TableName, z.ZodType>;

const backupSchema = z.object({
  app: z.literal(BACKUP_APP_ID),
  schemaVersion: z.number().int().positive(),
  exportedAt: iso,
  data: z.object(
    Object.fromEntries(
      TABLES.map((t) => [t, z.array(recordSchemas[t]).default([])]),
    ) as { [K in TableName]: z.ZodDefault<z.ZodArray<(typeof recordSchemas)[K]>> },
  ),
});

export class BackupError extends Error {}

/** Parse and validate a backup file's text. Throws `BackupError` with a friendly message. */
export function parseBackup(text: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BackupError("This file isn't valid JSON. Is it a Crease backup?");
  }
  if (!json || typeof json !== "object" || (json as { app?: unknown }).app !== BACKUP_APP_ID) {
    throw new BackupError("This file isn't a Crease backup.");
  }
  const result = backupSchema.safeParse(json);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new BackupError(
      `The backup file is damaged (${first?.path.join(".") || "root"}: ${first?.message}).`,
    );
  }
  const parsed = result.data;
  if (parsed.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError(
      "This backup was made by a newer version of Crease. Please update the app first.",
    );
  }
  const data = migrate(parsed.schemaVersion, parsed.data as BackupFile["data"]);
  return {
    app: BACKUP_APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: parsed.exportedAt,
    counts: countsOf(data),
    data,
  };
}

/**
 * Upgrade older backup data to the current schema. Add a step here whenever
 * a new Dexie version is introduced (mirroring its `.upgrade()` function).
 */
function migrate(fromVersion: number, data: BackupFile["data"]): BackupFile["data"] {
  // Example for the future:
  // if (fromVersion < 2) data.players = data.players.map(p => ({ ...p, newField: default }));
  void fromVersion;
  return data;
}

function countsOf(data: BackupFile["data"]): BackupCounts {
  return Object.fromEntries(TABLES.map((t) => [t, data[t].length])) as BackupCounts;
}

// ─── Export ─────────────────────────────────────────────────────────────────

export async function createBackup(): Promise<BackupFile> {
  const data = await db.transaction("r", db.tables, async () => {
    const entries = await Promise.all(
      TABLES.map(async (t) => [t, await db.table(t).toArray()] as const),
    );
    return Object.fromEntries(entries) as BackupFile["data"];
  });
  return {
    app: BACKUP_APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(),
    counts: countsOf(data),
    data,
  };
}

export function backupFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `crease-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;
}

/** Record that a backup was taken (drives the "back up your data" reminder). */
export async function markBackedUp(): Promise<void> {
  await db.meta.bulkPut([
    { key: META_KEYS.lastBackupAt, value: nowIso() },
    { key: META_KEYS.matchesSinceBackup, value: 0 },
  ]);
}

// ─── Restore ────────────────────────────────────────────────────────────────

export type RestoreMode = "replace" | "merge";

export interface RestoreSummary {
  mode: RestoreMode;
  /** Records written per table. */
  written: BackupCounts;
  /** Records skipped because the local copy was newer (merge only). */
  skipped: BackupCounts;
}

export async function restoreBackup(backup: BackupFile, mode: RestoreMode): Promise<RestoreSummary> {
  const written = Object.fromEntries(TABLES.map((t) => [t, 0])) as BackupCounts;
  const skipped = Object.fromEntries(TABLES.map((t) => [t, 0])) as BackupCounts;

  await db.transaction("rw", db.tables, async () => {
    if (mode === "replace") {
      for (const t of TABLES) {
        await db.table(t).clear();
        await db.table(t).bulkAdd(backup.data[t]);
        written[t] = backup.data[t].length;
      }
      // The device now matches the backup file exactly, so it counts as backed up at that time.
      await db.meta.bulkPut([
        { key: META_KEYS.lastBackupAt, value: backup.exportedAt },
        { key: META_KEYS.matchesSinceBackup, value: 0 },
      ]);
      return;
    }

    for (const t of TABLES) {
      const incoming = backup.data[t];
      if (t === "meta") {
        // Keep this device's own settings and backup bookkeeping.
        const existingKeys = new Set((await db.meta.toArray()).map((m) => m.key));
        const fresh = incoming.filter((m) => !existingKeys.has(String(m.key)));
        await db.meta.bulkPut(fresh as never[]);
        written.meta = fresh.length;
        skipped.meta = incoming.length - fresh.length;
        continue;
      }
      const table = db.table(t);
      const ids = incoming.map((r) => String(r.id));
      const existing = await table.bulkGet(ids);
      const toWrite = incoming.filter((rec, i) => {
        const local = existing[i] as { updatedAt?: string } | undefined;
        return !local || String(rec.updatedAt) >= String(local.updatedAt ?? "");
      });
      await table.bulkPut(toWrite);
      written[t] = toWrite.length;
      skipped[t] = incoming.length - toWrite.length;
    }
  });

  return { mode, written, skipped };
}

/** Wipe every table (Settings → Reset). */
export async function clearAllData(): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    for (const t of db.tables) await t.clear();
  });
}
