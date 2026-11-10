import { db } from "@/data/db";
import {
  PLAYER_ROLES,
  type BattingHand,
  type BowlingStyle,
  type ID,
  type Player,
  type PlayerRole,
} from "@/domain/types";
import { newId, nowIso } from "@/lib/utils";

export interface NewPlayerInput {
  name: string;
  role?: PlayerRole;
  battingHand?: BattingHand;
  bowlingStyle?: BowlingStyle;
  jerseyNo?: number;
}

export type PlayerPatch = Partial<
  Pick<Player, "name" | "role" | "battingHand" | "bowlingStyle" | "jerseyNo" | "archived">
>;

export function buildPlayer(input: NewPlayerInput): Player {
  const ts = nowIso();
  const role = input.role ?? "allrounder";
  return {
    id: newId(),
    name: cleanName(input.name),
    role,
    battingHand: input.battingHand ?? "right",
    bowlingStyle: input.bowlingStyle ?? (role === "batter" || role === "keeper" ? "none" : "pace"),
    jerseyNo: input.jerseyNo,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** Split pasted text (one per line, or comma separated) into unique, non-empty names. */
export function parseNameList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    // Strip list bullets / numbering like "1.", "-", "•".
    const name = cleanName(raw.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, ""));
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

export async function createPlayer(input: NewPlayerInput): Promise<Player> {
  if (!cleanName(input.name)) throw new Error("Player name is required");
  const player = buildPlayer(input);
  await db.players.add(player);
  return player;
}

export async function createPlayers(names: string[], role?: PlayerRole): Promise<Player[]> {
  const players = names.filter((n) => cleanName(n)).map((name) => buildPlayer({ name, role }));
  await db.players.bulkAdd(players);
  return players;
}

export async function updatePlayer(id: ID, patch: PlayerPatch): Promise<void> {
  const next = { ...patch, updatedAt: nowIso() };
  if (next.name !== undefined) {
    next.name = cleanName(next.name);
    if (!next.name) throw new Error("Player name is required");
  }
  await db.players.update(id, next);
}

export function nextRole(role: PlayerRole): PlayerRole {
  return PLAYER_ROLES[(PLAYER_ROLES.indexOf(role) + 1) % PLAYER_ROLES.length];
}

/** Has this player appeared in any match? (Then we archive instead of deleting, to keep stats intact.) */
export async function isPlayerUsedInMatches(id: ID): Promise<boolean> {
  const matches = await db.matches.toArray();
  return matches.some((m) =>
    Object.values(m.playingXI ?? {}).some((xi) => xi.includes(id)),
  );
}

/**
 * Remove a player. Players who have played a match are archived (hidden but
 * kept for stats); unused players are deleted and removed from all squads.
 */
export async function removePlayer(id: ID): Promise<"deleted" | "archived"> {
  return db.transaction("rw", db.players, db.teams, db.matches, async () => {
    if (await isPlayerUsedInMatches(id)) {
      await db.players.update(id, { archived: true, updatedAt: nowIso() });
      return "archived" as const;
    }
    const teams = await db.teams.toArray();
    for (const t of teams) {
      if (t.playerIds.includes(id) || t.captainId === id || t.keeperId === id) {
        await db.teams.update(t.id, {
          playerIds: t.playerIds.filter((p) => p !== id),
          captainId: t.captainId === id ? undefined : t.captainId,
          keeperId: t.keeperId === id ? undefined : t.keeperId,
          updatedAt: nowIso(),
        });
      }
    }
    await db.players.delete(id);
    return "deleted" as const;
  });
}
