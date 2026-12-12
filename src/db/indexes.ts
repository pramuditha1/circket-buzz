import type { CreateIndexesOptions, Db, IndexSpecification } from "mongodb";
import type { Cols } from "./collections";

const seedKeyPartial = { partialFilterExpression: { seedKey: { $type: "string" } } };

/** Every index of §2. `ensureIndexes` only creates; it never drops. */
export const INDEXES: { coll: keyof Cols; key: IndexSpecification; options: CreateIndexesOptions }[] = [
  { coll: "users", key: { usernameLower: 1 }, options: { name: "usernameLower_unique", unique: true } },
  { coll: "users", key: { isSuper: 1 }, options: { name: "one_super", unique: true, partialFilterExpression: { isSuper: true } } },
  { coll: "invites", key: { tokenHash: 1 }, options: { name: "tokenHash_unique", unique: true } },
  { coll: "invites", key: { expiresAt: 1 }, options: { name: "invites_ttl", expireAfterSeconds: 2592000 } },
  { coll: "loginAttempts", key: { expiresAt: 1 }, options: { name: "loginAttempts_ttl", expireAfterSeconds: 0 } },
  { coll: "teams", key: { nameLower: 1 }, options: { name: "team_nameLower_unique", unique: true } },
  { coll: "teams", key: { seedKey: 1 }, options: { name: "team_seedKey", unique: true, ...seedKeyPartial } },
  { coll: "players", key: { teamId: 1, position: 1 }, options: { name: "player_team_position" } },
  { coll: "players", key: { seedKey: 1 }, options: { name: "player_seedKey", unique: true, ...seedKeyPartial } },
  { coll: "tournaments", key: { seedKey: 1 }, options: { name: "tournament_seedKey", unique: true, ...seedKeyPartial } },
  { coll: "tournaments", key: { status: 1, startDate: -1 }, options: { name: "tournament_status_date" } },
  {
    coll: "matches",
    key: { tournamentId: 1, matchNo: 1 },
    options: { name: "match_tournament_no", unique: true, partialFilterExpression: { tournamentId: { $type: "string" } } },
  },
  { coll: "matches", key: { status: 1, updatedAt: -1 }, options: { name: "match_status_updated" } },
  { coll: "matches", key: { "sideA.teamId": 1 }, options: { name: "match_sideA_team" } },
  { coll: "matches", key: { "sideB.teamId": 1 }, options: { name: "match_sideB_team" } },
];

const COLL_NAMES: Record<keyof Cols, string> = {
  users: "users",
  invites: "invites",
  loginAttempts: "loginAttempts",
  teams: "teams",
  players: "players",
  tournaments: "tournaments",
  matches: "matches",
  settings: "settings",
};

/** Idempotent: createIndex with the same spec is a no-op. Never drops anything. */
export async function ensureIndexes(db: Db): Promise<{ created: string[] }> {
  const created: string[] = [];
  for (const ix of INDEXES) {
    const coll = db.collection(COLL_NAMES[ix.coll]);
    const existing = await coll.indexes().catch(() => [] as { name?: string }[]);
    const name = ix.options.name as string;
    if (existing.some((e) => e.name === name)) continue;
    await coll.createIndex(ix.key, ix.options);
    created.push(`${ix.coll}.${name}`);
  }
  return { created };
}
