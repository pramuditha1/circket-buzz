import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { balls, matches, players, teamPlayers, type PlayerRow } from "@/db/schema";
import type { BattingHand, BowlingStyle, Gender, PlayerRole } from "@/domain/types";
import { assert } from "./errors";

export interface NewPlayer {
  name: string;
  role?: PlayerRole;
  gender?: Gender | null;
  dateOfBirth?: string | null;
  battingHand?: BattingHand;
  bowlingStyle?: BowlingStyle;
  jerseyNo?: number | null;
}

export type PlayerPatch = Partial<NewPlayer & { archived: boolean }>;

export function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** Split pasted text (one per line, or comma separated) into unique, non-empty names. */
export function parseNameList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const name = cleanName(raw.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, ""));
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

function toInsert(p: NewPlayer) {
  const name = cleanName(p.name);
  assert(name, "Player name is required.");
  const role = p.role ?? "allrounder";
  return {
    name,
    role,
    gender: p.gender ?? null,
    dateOfBirth: p.dateOfBirth || null,
    battingHand: p.battingHand ?? "right",
    bowlingStyle: p.bowlingStyle ?? (role === "batter" || role === "keeper" ? "none" : "pace"),
    jerseyNo: p.jerseyNo ?? null,
  } satisfies typeof players.$inferInsert;
}

export async function listPlayers(opts: { includeArchived?: boolean } = {}): Promise<PlayerRow[]> {
  return db
    .select()
    .from(players)
    .where(opts.includeArchived ? undefined : eq(players.archived, false))
    .orderBy(asc(players.name));
}

export async function getPlayer(id: string): Promise<PlayerRow | null> {
  const [p] = await db.select().from(players).where(eq(players.id, id));
  return p ?? null;
}

export async function getPlayersByIds(ids: string[], ex: Executor = db): Promise<PlayerRow[]> {
  if (ids.length === 0) return [];
  return ex.select().from(players).where(inArray(players.id, ids));
}

export async function createPlayer(input: NewPlayer, ex: Executor = db): Promise<PlayerRow> {
  const [p] = await ex.insert(players).values(toInsert(input)).returning();
  return p;
}

export async function createPlayers(inputs: NewPlayer[], ex: Executor = db): Promise<PlayerRow[]> {
  const rows = inputs.filter((i) => cleanName(i.name)).map(toInsert);
  if (rows.length === 0) return [];
  return ex.insert(players).values(rows).returning();
}

export async function updatePlayer(id: string, patch: PlayerPatch): Promise<void> {
  const next: Partial<typeof players.$inferInsert> = { ...patch };
  if (patch.name !== undefined) {
    next.name = cleanName(patch.name);
    assert(next.name, "Player name is required.");
  }
  if (patch.dateOfBirth !== undefined) next.dateOfBirth = patch.dateOfBirth || null;
  await db.update(players).set(next).where(eq(players.id, id));
}

/** Has the player appeared in a match (playing XI or any delivery)? */
export async function isPlayerUsed(id: string, ex: Executor = db): Promise<boolean> {
  const [inBalls] = await ex
    .select({ one: sql<number>`1` })
    .from(balls)
    .where(or(eq(balls.strikerId, id), eq(balls.nonStrikerId, id), eq(balls.bowlerId, id), eq(balls.fielderId, id)))
    .limit(1);
  if (inBalls) return true;
  const [inXi] = await ex
    .select({ one: sql<number>`1` })
    .from(matches)
    .where(sql`${matches.playingXi}::text like ${"%" + id + "%"}`)
    .limit(1);
  return !!inXi;
}

/**
 * Players who have played are archived (hidden, stats kept); unused players are
 * deleted, which also removes them from squads.
 */
export async function removePlayer(id: string): Promise<"deleted" | "archived"> {
  return db.transaction(async (tx) => {
    if (await isPlayerUsed(id, tx)) {
      await tx.update(players).set({ archived: true }).where(eq(players.id, id));
      return "archived" as const;
    }
    await tx.delete(players).where(eq(players.id, id));
    return "deleted" as const;
  });
}

/** playerId → team ids the player belongs to. */
export async function playerTeamIndex(): Promise<Record<string, string[]>> {
  const rows = await db.select({ teamId: teamPlayers.teamId, playerId: teamPlayers.playerId }).from(teamPlayers);
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.playerId] ??= []).push(r.teamId);
  return out;
}

export async function unarchivePlayers(ids: string[]): Promise<void> {
  if (ids.length) await db.update(players).set({ archived: false }).where(and(inArray(players.id, ids), eq(players.archived, true)));
}
