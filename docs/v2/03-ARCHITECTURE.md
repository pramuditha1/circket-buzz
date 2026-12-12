# SR Cricket v2: Architecture

**Author:** Software Architect. **Date:** 2026-12-12. **Status:** ready to build from.
**Inputs:** `docs/v2/00-BRIEF.md` (the fixed decisions are not reopened here), the current code, the Next.js 16.4 docs in `node_modules/next/dist/docs/`, and the vendor docs cited in §11.

Developers implement from this document. When it conflicts with the PM or BA docs on **behaviour**, their docs win. When it conflicts on **structure** (files, collections, contracts, protocols), this document wins. If you must change a contract in §3 or §6, tell the orchestrator first, because two other developers depend on it.

---

## 0. Decisions in one screen

| # | Decision |
|---|---|
| D1 | One MongoDB database (`MONGODB_DB`) with 8 collections: `users`, `invites`, `loginAttempts`, `teams`, `players`, `tournaments`, `matches`, `settings`. All `_id`s are **strings** (`crypto.randomUUID()`), so `ID = string` in `src/domain` and the existing `z.uuid()` validators keep working. |
| D2 | A match is **one document**: innings and balls are embedded. Every scoring change runs **1 read + 1 conditional write** (`findOneAndUpdate({_id, version})`). Multi-document transactions are not used anywhere. |
| D3 | A new **pure match engine**, `src/domain/match-engine.ts`, holds `applyEvent(state, event)`. It runs **in the browser** (optimistic UI) and **on the server** (validation), so both sides always compute the same result. |
| D4 | Scoring writes go to a **route handler**, `POST /api/admin/match/[id]/events`, not a Server Action, because the outbox needs plain `fetch`, status codes, retries and idempotency. All other admin writes are **Server Actions**. |
| D5 | Guests **poll** compact, **server-derived** JSON (scores and cards, not raw balls) from `/api/public/*` with `Cache-Control: public, s-maxage=2, stale-while-revalidate=10, stale-if-error=60`. In each function instance, a **version-probe cache** re-reads a match only when its `version` changes. This is what keeps M0 **data transfer** (not ops/sec) safe. See §1.3. |
| D6 | Auth: `bcryptjs` + `jose` HS256 JWT in the httpOnly cookie `sr_session` (30 days). `requireAdmin()` is called inside **every** admin Server Action, route handler and page. `src/proxy.ts` (Next 16's new name for middleware) only does a convenience redirect. |
| D7 | Removed: Postgres/Drizzle, divisions, team `category`/`ageGroup`, eligibility, the drag-and-drop draw canvas, backup **restore** and "clear all data". Backup **export** stays (admin only). |
| D8 | The bracket is derived from matches. Nothing extra is stored. `syncTournamentSlots()` recomputes every "Winner/Loser of Match N" slot after any result change, so it also clears slots when a result is undone. |

---

## 1. Atlas M0 limits and capacity for tomorrow

### 1.1 M0 (Free) limits

| Limit | Value | What it means for us | Source |
|---|---|---|---|
| Throughput | **100 operations/second**, reads and writes combined | Our main constraint on reads. The design target is **< 25 ops/s at peak**. | [Free cluster limits][m0] |
| Behaviour when over a limit | Atlas **throttles network speed** and applies a **1-second cooldown per connection**. Queued operations wait, and can wait more than 1 s. | Throttling shows up as **slowness, not errors**. The outbox and polling absorb it. | [Free cluster limits][m0] |
| Data transfer | **10 GB in and 10 GB out per rolling 7 days** | **This is the limit we could actually hit.** If guests poll naive full-match reads, it is gone in a day (§1.3), so D5 exists to prevent that. Going over it throttles the cluster for the rest of the window. | [Free cluster limits][m0] |
| Connections | **500 max** | We expect about 80 (§1.3). | [Free cluster limits][m0] |
| Storage | **0.5 GB** (uncompressed BSON plus indexes), no auto-expand | We expect about 2 MB. | [Free cluster limits][m0] |
| Databases / collections | 100 / 500 | We use 1 / 8. | [Free cluster limits][m0] |
| In-memory sort | 32 MB, and `allowDiskUse` is ignored | All sorts are tiny. | [Free cluster limits][m0] |
| Aggregation | At most 50 stages. `$currentOp`, `$listSessions` and similar stages are unsupported. | We use `find` and `findOneAndUpdate` only. No aggregation is needed. | [Free cluster limits][m0] |
| Server-side JS | `$where` and map-reduce are unsupported | Not used. | [Free cluster limits][m0] |
| `findAndModify` | Supported. The only listed limitation is the `$$USER_ROLES` variable. | `findOneAndUpdate` with a version guard is fine. | [Unsupported commands][m0cmd] |
| Cursors | The `noTimeout` option is unsupported | Not used. | [Free cluster limits][m0] |
| Backups | **Private preview**: daily snapshot, 4 retained | **Treat the cluster as having no backups.** Use the admin JSON export (§9.6) before and after the tournament day. | [Free cluster limits][m0] |
| Monitoring | Only Connections, Logical Size, Network and Opscounter. No Performance Advisor, no Real-Time Panel, no log download. | Watch **Opscounter** and **Network** in the Atlas UI on match day. Alerts are available on those 4 metrics. | [Free cluster limits][m0] |
| Version | MongoDB 8.0, not upgradable by us | Our driver is `mongodb@7.10`, which is fine. | [Free cluster limits][m0] |
| Idle pause | Paused after 30 days with zero connections | Not relevant for tomorrow. | [Free cluster limits][m0] |
| Not listed as limited | TTL indexes, partial unique indexes, single-document atomic updates | We rely on all three. They are standard server features and do not appear in the M0 limitation lists. | [m0], [m0cmd] |

### 1.2 Assumptions

- Peak load: **300 viewers** on phones, with tabs visible, polling every **3 s**. That is **100 requests/s to the CDN**.
- About 15–20 matches in the day. At most **4 matches live at once**. About 1 scoring event per 15 s per live match.
- Hot public URLs: `/api/public/live`, 4 × `/api/public/match/[id]`, and 3 × `/api/public/tournament/[id]`, so **U ≈ 8**. The stats URLs refresh every 30 s.
- Vercel's CDN cache is **segmented by region** ([CDN cache][vcdn]). Most viewers are in one country, so we assume **R = 1–2 cache regions**.
- With `s-maxage=2` plus `stale-while-revalidate`, each (URL, region) pair triggers at most about one function call every 2 s.

### 1.3 Estimate

| Flow | Calculation | Result |
|---|---|---|
| Viewer requests to CDN | 300 viewers ÷ 3 s | 100 req/s. **No database cost** on a cache HIT or STALE. |
| Function calls (origin) | U 8 × R 2 × 0.5/s, plus stats 3 × 2 ÷ 30 s | **≈ 8.2/s** |
| DB ops from guests | 1 version probe per call, plus re-fetching changed match docs (≤ 0.3/s), plus the teams cache refill every 30 s | **≈ 9 ops/s** |
| DB ops from scorers | 4 matches × (1/15 s) × (1 read + 1 write), plus the session user check (cached 30 s) | **≈ 0.6 ops/s** |
| DB ops from admin pages | Bursts while editing fixtures | **≤ 5 ops/s** |
| **Total peak** | | **≈ 15 ops/s = 15% of 100** |
| **Worst case: CDN not caching** (headers wrong) | 100 req/s reach functions. The 1 s micro-cache per instance per URL leaves ~3 instances × 8 URLs × 1 probe/s. | ≈ 25–30 ops/s. **Still under the limit.** |
| Worst-worst: CDN and micro-cache both broken | 100 req/s × 1–2 ops | 100–200 ops/s → **throttled**. This is why both layers exist. |
| Connections | Per warm instance: pool ≤ 10 (typically 1–3 in use) plus driver monitoring sockets (~2 per replica-set member × 3), about 8–16 in total. About 5 instances → ≤ 80. Local dev adds ~20. | **≈ 100 of 500** |
| Storage | 1 ball ≈ 300 B BSON. 10-over match ≈ 130 deliveries ≈ 40 KB. 20 matches ≈ 0.8 MB, plus teams/players/indexes < 1 MB. | **< 2 MB of 512 MB** |
| Transfer out, **naive** (full match reads per call) | ~8 calls/s × 20–160 KB (a tournament page loads all its matches) ≈ 0.5–1 MB/s | **18–36 GB/day. Exceeds 10 GB/week.** |
| Transfer out, **with the version-probe cache** (D5) | Each match doc is fetched about once per version per warm instance: ~4,000 versions/day × 3 instances × 25 KB ≈ 300 MB. Probes: 8/s × 300 B × 36,000 s ≈ 90 MB. | **< 0.5 GB/day** |
| Transfer in (writes) | ~4,000 events × ~1 KB | ~4 MB |

**Verdict: M0 is enough for tomorrow,** with these margins:

- About **6× headroom on ops/s** (15 of 100).
- About **5× on connections**.
- About **20× on weekly data transfer**, *provided* the version-probe cache (§5.3) ships.
- Storage is negligible.

Dev and prod share the cluster, so **no load tests against Atlas**. Tests use the in-memory server (§8).

### 1.4 If Atlas throttles on the day

What it looks like: guest pages show "Reconnecting…", the scorer shows "Saving…" for more than 2 s, and in the Atlas UI **Opscounter** sits near 100 or **Network** approaches the cap.

1. **Slow guests down without redeploying.** An admin switches **Settings → Live updates: "Saver"**. That writes the `settings` doc `public` = `{pollMs: 10000, sMaxAge: 5, swr: 30}`. Every public response carries `pollMs`, so clients slow down within one poll. Servers pick the change up within 30 s.
2. Scoring is not lost. The outbox keeps retrying (§6), and balls are idempotent.
3. Turn off the stats auto-refresh. It is already 30 s and only runs while the Stats tab is visible.
4. Last resort: upgrade the cluster tier in Atlas (Edit Configuration). This is paid. Check that `MONGODB_URI` still works afterwards. This is the only fix if the **weekly transfer** cap is exhausted.

---

## 2. Collections

All document interfaces live in **`src/db/types.ts`** (server-side code imports them). Client code uses the "view" types in `src/contracts/*` (§3.2), which use `id`, not `_id`.

```ts
// src/db/ids.ts
export const newId = (): string => crypto.randomUUID();   // Node 20+ global crypto
```

Common rules:

- **Dates.** Top-level `createdAt` and `updatedAt` are BSON `Date`. Times **inside engine-managed state** (balls, `startedAt`, `completedAt`) are **ISO strings**, so the same objects serialise to the browser and back without conversion.
- **Name lookups.** Every name used for lookups has a lower-cased twin (`nameLower`, `usernameLower`) for case-insensitive uniqueness. MongoDB collation indexes would also work, but a twin field is simpler to reason about.
- **Seeding.** Seeded docs carry `seedKey` (e.g. `"team:stars"`, `"player:stars:kasun"`). Seeding upserts by `seedKey` and never by name, so user-created data never collides with it.

### 2.1 `users`

```ts
export interface UserDoc {
  _id: string;                 // uuid
  username: string;            // as typed, trimmed, 3–30 chars [A-Za-z0-9._-]
  usernameLower: string;
  passwordHash: string;        // bcryptjs, cost 10
  isSuper: boolean;            // exactly one doc has true
  mustChangePassword: boolean; // true for "create user directly" and after a reset
  sessionVersion: number;      // starts at 1; $inc revokes every session of this user
  disabled: boolean;           // "Remove access" sets true (soft delete; keeps audit refs)
  createdAt: Date;
  createdBy: string | null;    // user id; null for the seeded super user
  updatedAt: Date;
  lastLoginAt: Date | null;
}
```

Indexes:

- `{ usernameLower: 1 }`, unique.
- `{ isSuper: 1 }`, unique with `partialFilterExpression: { isSuper: true }`. This makes a second super user structurally impossible.

Invariants:

- The super user cannot be disabled or renamed.
- The super user's password is changed only by that user, or by `npm run db:auto -- --reset-super-password`.
- Nobody can disable themselves.

### 2.2 `invites`

```ts
export interface InviteDoc {
  _id: string;                 // uuid (used for revoke; never the secret)
  tokenHash: string;           // sha256(token) hex. The raw token is never stored.
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  expiresAt: Date;             // createdAt + 7 days
  usedAt: Date | null;
  usedBy: string | null;       // user id created from it
  revokedAt: Date | null;
}
```

Indexes:

- `{ tokenHash: 1 }`, unique.
- `{ expiresAt: 1 }` TTL with `expireAfterSeconds: 2592000`. Expired invites disappear 30 days after they expire. This is the only automatic deletion in the system.

Invariant: an invite can be used once, before it expires, and only if it has not been revoked. Acceptance is an atomic `findOneAndUpdate` on all three conditions.

### 2.3 `loginAttempts`

```ts
export interface LoginAttemptDoc {
  _id: string;      // "u:<usernameLower>|<ip>"  or  "ip:<ip>"
  count: number;    // failed attempts in the window
  firstAt: Date;
  expiresAt: Date;  // firstAt + 10 min
}
```

Index: `{ expiresAt: 1 }` TTL with `expireAfterSeconds: 0`.

The TTL monitor runs only about every 60 s, so the code **also** treats a doc with `expiresAt <= now` as expired.

### 2.4 `teams`

```ts
export interface TeamDoc {
  _id: string;
  name: string;            // "SR Stars"
  nameLower: string;
  shortName: string;       // ≤ 4 chars, e.g. "STR" (suggestShortName)
  colour: string;          // palette key from src/lib/palette.ts
  icon: string;            // key from src/lib/team-icon-keys.ts
  captainId: string | null;
  keeperId: string | null;
  archived: boolean;
  seedKey?: string;
  createdAt: Date;
  updatedAt: Date;
}
```

Indexes:

- `{ nameLower: 1 }`, unique.
- `{ seedKey: 1 }`, unique, with `partialFilterExpression: { seedKey: { $type: "string" } }`.

Removed fields: `category` and `ageGroup`.

Invariant: `captainId` and `keeperId` must be players whose `teamId` is this team. Removing a player from the team clears them.

### 2.5 `players`

```ts
export interface PlayerDoc {
  _id: string;
  name: string;
  nameLower: string;
  teamId: string | null;     // ONE team or none: "one team per player" is structural
  position: number;          // order inside the team list
  role: PlayerRole;          // batter | bowler | allrounder | keeper
  battingHand: BattingHand;
  bowlingStyle: BowlingStyle;
  jerseyNo: number | null;
  isGuest: boolean;          // added on match day as a substitute/guest
  archived: boolean;
  seedKey?: string;
  createdAt: Date;
  updatedAt: Date;
}
```

Indexes:

- `{ teamId: 1, position: 1 }` (team list lookup).
- `{ seedKey: 1 }`, unique partial, as for teams.

There is **no** unique index on the name: two different people can share a name, including inside one team.

Invariants:

- Moving a player to another team is an explicit "Move" (`addPlayerToTeam(..., { move: true })`). Without `move`, the service refuses if `teamId` is set to a different team.
- `gender` and `dateOfBirth` are removed. They only existed for the eligibility checks, which are now gone.

### 2.6 `tournaments`

```ts
export interface TournamentDoc {
  _id: string;
  name: string;              // "SR League - Kids"
  venue: string | null;
  startDate: string | null;  // YYYY-MM-DD
  status: "draft" | "live" | "completed";
  rules: MatchRules;         // default rules for new fixtures (snapshotted into each match)
  points: PointsRules;
  teamIds: string[];         // teams in this tournament (a team may be in several tournaments)
  groups: { name: string; teamIds: string[] }[];  // name e.g. "A"; teamIds ⊂ teamIds; a team in ≤ 1 group
  nextMatchNo: number;       // counter, starts at 1
  createdBy: string;
  seedKey?: string;
  createdAt: Date;
  updatedAt: Date;
}
```

Indexes:

- `{ seedKey: 1 }`, unique partial.
- `{ status: 1, startDate: -1 }`.

Divisions are gone: one tournament is one competition with one draw. The status moves `draft → live` automatically when its first match starts. An admin can set `completed` by hand.

### 2.7 `matches`

```ts
// src/domain/match-engine.ts  (pure, client-safe) owns these shapes:
export type SideSource =
  | { kind: "team"; teamId: string }
  | { kind: "from"; fromMatchNo: number; take: "winner" | "loser" }
  | { kind: "tbd" };                                    // placeholder, admin fills later

export interface MatchSide {
  source: SideSource;
  teamId: string | null;     // resolved team (equals source.teamId for kind "team")
  name: string;              // team name snapshot, or "Winner of Match 3" / "TBD" while unresolved
}

export interface BallRecord extends BallEvent {   // BallEvent from src/domain/types.ts
  id: string;                // = client event id (idempotency)
  at: string;                // ISO time the scorer tapped
}

export interface Retirement {
  playerId: string;
  kind: "retired" | "retired-hurt";   // neither is a wicket; the player may return
  afterSeq: number;                   // ball seq it happened after
  returned: boolean;
}

export interface InningsState {
  number: number;            // 1, 2 (super overs are recorded via decideTie, not as innings)
  battingTeamId: string;
  bowlingTeamId: string;
  target: number | null;     // set for innings 2; admin can override
  oversLimit: number | null; // reduced overs (rain/time); null = rules.oversPerInnings
  status: "live" | "completed";
  endReason: InningsEndReason | null;
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  retirements: Retirement[];
  balls: BallRecord[];
}

export interface MatchState {               // everything the scoring engine reads and writes
  version: number;
  status: MatchStatus;                      // scheduled | live | innings-break | completed | abandoned
  rules: MatchRules;                        // snapshot taken at fixture creation; editable until start
  sideA: MatchSide;
  sideB: MatchSide;
  toss: { winnerTeamId: string; decision: TossDecision } | null;
  playingXi: Record<string, string[]>;      // teamId → players who may bat/bowl ({} before start)
  substitutes: Record<string, string[]>;    // teamId → field-only substitutes
  playerNames: Record<string, string>;      // playerId → name snapshot (renames propagate)
  innings: InningsState[];
  result: MatchResult | null;
  playerOfMatchId: string | null;
  startedAt: string | null;
  completedAt: string | null;
}
```

```ts
// src/db/types.ts
export interface MatchDoc extends MatchState {
  _id: string;
  tournamentId: string | null;   // null = friendly
  matchNo: number | null;        // per tournament, 1..n (null for friendlies)
  stage: string;                 // free label: "Group A", "Semi Final", "Final", "Friendly"
  round: number;                 // bracket column order, 1 = leftmost
  groupName: string | null;      // "A" for group matches (points table grouping)
  scheduledAt: Date | null;
  venue: string | null;
  appliedEventIds: string[];     // last 300 applied event ids ($push with $slice: -300)
  lastScorer: { userId: string; username: string; at: Date } | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}
```

Indexes:

- `{ tournamentId: 1, matchNo: 1 }`, unique, with `partialFilterExpression: { tournamentId: { $type: "string" } }`. Friendlies are excluded.
- `{ status: 1, updatedAt: -1 }`, for the live list.
- `{ "sideA.teamId": 1 }` and `{ "sideB.teamId": 1 }`, for team pages.

The collection stays below about 100 docs, so player-profile queries (`{ ["playerNames." + id]: { $exists: true } }`) may scan without an index.

Invariants:

- **`version` increases by exactly 1 per applied scoring event.** Any admin edit to the doc (fixture edit, slot fill, rename propagation) also does `$inc: { version: 1 }`.
- `matchNo` comes from `tournaments.findOneAndUpdate({_id}, {$inc: {nextMatchNo: 1}})`. It never changes after creation. The unique index is a backstop.
- A `kind: "from"` side must point to a match in the **same tournament** with a **smaller `round`**. This guarantees the dependency graph is acyclic.
- The sides of a match can be edited only while it is `scheduled`.
- A player can't be in both teams' `playingXi` or `substitutes`.
- Balls are append-only, except for `undo`, which removes the **last** ball only, identified by its id.

Domain changes this requires, all owned by Dev A in `src/domain/types.ts`:

- `MatchRules.retireAtRuns?: number | null`.
- `MatchResult.method?: "normal" | "super-over" | "decision" | "walkover" | "abandoned"`.
- `MatchStage` becomes `string`.
- `TeamSlotSource` is replaced by `SideSource`.
- Remove `TeamCategory`, `AGE_GROUP_KEYS`, `Gender`, `TOURNAMENT_FORMATS` and `DivisionStatus`.
- `pointsTable` must give walkover points and **exclude walkovers from NRR**.
- `MatchData.teamAId/teamBId` keep their names. The mapper `toMatchData(doc)` fills them from `sideA.teamId`/`sideB.teamId`.

### 2.8 `settings`

```ts
export type SettingsDoc =
  | { _id: "public"; pollMs: number; sMaxAge: number; swr: number; updatedAt: Date; updatedBy: string }
  | { _id: "seed"; doneAt: Date; seedVersion: number };
```

There are no extra indexes. If `public` is missing, the code uses `{ pollMs: 3000, sMaxAge: 2, swr: 10 }`.

---

## 3. Module layout and ports

### 3.1 Data layer

**`src/db/mongo.ts`** (server-side only, but no `import "server-only"`, because tsx scripts and vitest import it):

```ts
import { MongoClient, type Db } from "mongodb";
import { attachDatabasePool } from "@vercel/functions";   // npm i @vercel/functions

const g = globalThis as unknown as { __srMongo?: { client: MongoClient; uri: string } };

export function getMongoClient(): MongoClient;   // lazily creates; caches on globalThis (all envs)
export async function getDb(): Promise<Db>;      // client.db(process.env.MONGODB_DB ?? "sr_cricket")
export async function closeMongo(): Promise<void>; // scripts + tests only
```

Client options:

```ts
{ appName: "sr-cricket", maxPoolSize: 10, minPoolSize: 0, maxIdleTimeMS: 5000,
  serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 }   // retryWrites/retryReads default true
```

Implementation notes:

- Call `attachDatabasePool(client)` right after `new MongoClient(...)`. Wrap it in try/catch: outside Vercel it is a no-op, and if it throws, log once and continue. This matches Vercel's own MongoDB sample, which uses `maxIdleTimeMS: 5000` and `attachDatabasePool(client)` ([Vercel Marketplace blog][vmongo]). Vercel's pooling guide recommends module/global scope, a short idle timeout, and never a max pool size of 1 ([pooling guide][vpool]).
- Do not call `client.connect()` explicitly. The driver connects on the first operation, and concurrent first callers share it.
- If `MONGODB_URI` is missing, throw `Error("MONGODB_URI is not set")`. **Never log the URI.**
- **Test guard.** If `process.env.VITEST` is set and the URI does not match `/^mongodb:\/\/127\.0\.0\.1:\d+\/?$/`, throw `Error("Refusing to use a non-memory MongoDB in tests")`.

**`src/db/collections.ts`**:

```ts
export interface Cols {
  users: Collection<UserDoc>; invites: Collection<InviteDoc>; loginAttempts: Collection<LoginAttemptDoc>;
  teams: Collection<TeamDoc>; players: Collection<PlayerDoc>; tournaments: Collection<TournamentDoc>;
  matches: Collection<MatchDoc>; settings: Collection<SettingsDoc>;
}
export async function cols(): Promise<Cols>;   // memoised per Db instance
```

**`src/db/indexes.ts`**:

```ts
export const INDEXES: { coll: keyof Cols; key: IndexSpecification; options: CreateIndexesOptions }[];  // exactly §2
export async function ensureIndexes(db: Db): Promise<{ created: string[] }>;  // createIndex is idempotent; never drops
```

**`scripts/db-auto.ts`** (run with `tsx`; use relative imports such as `../src/db/mongo`):

1. Load `.env.local` if present: `try { process.loadEnvFile(".env.local") } catch {}`. On Vercel the env vars are already set.
2. If `MONGODB_URI` is missing, log `db:auto skipped (no MONGODB_URI)` and exit 0.
3. Run `ensureIndexes(db)`.
4. Run `ensureSuperAdmin({ username: SUPER_ADMIN_USERNAME, password: SUPER_ADMIN_PASSWORD })`. It upserts on `{ isSuper: true }` using **`$setOnInsert` only**, so it never overwrites a password the owner has changed. If the env username differs from the stored one, log a warning and change nothing. With `--reset-super-password`, it sets the hash from the env, `$inc`s `sessionVersion` and sets `mustChangePassword: false`.
5. The script is **non-strict by default**. Any error or a 15 s timeout logs `db:auto: WARN …` and exits 0, so the build continues. `--strict` exits 1 instead.
6. The script **never** deletes, drops or seeds team data.

**`scripts/db-seed.ts`** (`npm run db:seed`). Run manually and once, by the orchestrator only:

- Calls `seedInitialData({ force })` (in `src/server/services/seed.ts`).
- Data comes from the brief, §5.
- Upserts by `seedKey`.
- Skips if `settings` `seed` exists, unless `--force` is passed.
- Seed rules: use the BA doc's defaults if it has them, otherwise `defaultMatchRules(6, 8)` with `maxOversPerBowler: 2`.
- Never runs in the build. If it did, a team deleted on purpose would come back.

Removed files: `src/db/schema.ts`, `src/db/index.ts`, `drizzle/`, `drizzle.config.ts`, `scripts/seed.ts`, `scripts/export.ts`, `scripts/import.ts`. Keep `scripts/_env.ts` only if the new scripts use it.

### 3.2 Shared contracts (client-safe types, owned by A, read-only for B and C)

| File | Exports |
|---|---|
| `src/contracts/models.ts` | `Team {id,name,shortName,colour,icon,captainId,keeperId,archived,playerIds}`, `Player {id,name,teamId,position,role,battingHand,bowlingStyle,jerseyNo,isGuest,archived}`, `Tournament`, `TournamentListItem {…, teamCount, matchCount, liveCount}`, `AdminUserView {id,username,isSuper,disabled,mustChangePassword,createdAt,createdByName,lastLoginAt}`, `InviteView {id,createdByName,createdAt,expiresAt}`, `FixtureView` |
| `src/contracts/public.ts` | `PublicTeamRef`, `PublicSide`, `PublicInnings`, `PublicMatch`, `PublicMatchCard`, `PublicTournament`, `PublicLive`, `PublicStats` (§5.2) |
| `src/contracts/scoring.ts` | `ScoringEvent`, `EventsRequest`, `EventsResponse`, `ScorerMatch` (§6.2) |
| `src/contracts/actions.ts` | `ActionResult<T> = {ok:true;data:T} \| {ok:false;error:string;code?:"auth"\|"forbidden"\|"invalid"}` |
| `src/domain/match-engine.ts` | `MatchState`, `InningsState`, `BallRecord`, `SideSource`, `MatchSide`, `Retirement`, `ScoringError`, `applyEvent`, `applyEvents`, `liveView`, `matchOutcome`, `sideLabel` (§6.3) |
| `src/lib/ids.ts` | `newClientId(): string`. Uses `crypto.randomUUID` when available, otherwise a `crypto.getRandomValues` v4 fallback. **Required:** `randomUUID` is missing on plain-HTTP LAN dev URLs. |

### 3.3 Services: keep, rewrite, remove

Every service takes and returns plain objects. Admin identity is passed in as `by: AdminUser` (from `requireAdmin()`) wherever audit fields are written. Services throw `UserError` for messages the user should see.

| File | Fate | New exports (signatures) |
|---|---|---|
| `errors.ts` | **keep** | `class UserError`, `assert()` |
| `convert.ts` | **remove** | (ball rows are gone) |
| `dashboard.ts` | **remove** | replaced by `loadPublicLive()` and the admin home in `matches.ts` |
| `tournament-view.ts` | **remove** | replaced by `loadPublicTournament()` |
| `users.ts` | **new** | `findUserByUsername(u): Promise<UserDoc\|null>`; `getUser(id)`; `listUsers(): Promise<AdminUserView[]>`; `createUser({username,password,mustChangePassword}, by): Promise<AdminUserView>`; `changePassword(userId, current, next): Promise<{sessionVersion:number}>`; `resetPassword(targetId, tempPassword, by)` (super only); `removeUser(targetId, by)` (super only, not self, not super; sets `disabled`, `$inc sessionVersion`); `ensureSuperAdmin(env, {resetPassword?}): Promise<"created"\|"exists"\|"reset">` |
| `invites.ts` | **new** | `createInvite(by): Promise<{id; token; expiresAt}>`; `listInvites(): Promise<InviteView[]>` (pending only); `revokeInvite(id, by)`; `checkInvite(token): Promise<{ok:true; invitedBy:string; expiresAt:Date} \| {ok:false; reason:"invalid"\|"used"\|"expired"\|"revoked"}>`; `acceptInvite(token, {username,password}): Promise<UserDoc>` |
| `teams.ts` | **rewrite** | `listTeams({includeArchived?}): Promise<Team[]>`; `getTeam(id)`; `getTeamsByIds(ids)`; `createTeam({name, shortName?, colour?, icon?})`; `updateTeam(id, patch)` (a rename `updateMany`s `sideA.name`/`sideB.name` in matches where `teamId` matches, `$inc version`); `removeTeam(id): Promise<"deleted"\|"archived">` (archived if referenced by any tournament or match; delete sets its players' `teamId: null`); `toggleCaptain(teamId, playerId)`; `toggleKeeper(teamId, playerId)`; `createPlayersInTeam(teamId, names, {role?})`; `addPlayerToTeam(teamId, playerId, {move?})`; `removePlayerFromTeam(teamId, playerId)`; `reorderTeam(teamId, playerIds)`. **Gone:** `squadEligibility`, `defaultGenderFor`, `teamOfPlayer` (use `player.teamId`), `isTeamUsed` (now internal). |
| `players.ts` | **rewrite** | `listPlayers({includeArchived?, teamId?}): Promise<Player[]>`; `getPlayer(id)`; `getPlayersByIds(ids)`; `createPlayer({name, teamId?, role?, battingHand?, bowlingStyle?, jerseyNo?, isGuest?})`; `updatePlayer(id, patch)` (a rename does `matches.updateMany({["playerNames."+id]:{$exists:true}}, {$set:{["playerNames."+id]:name}, $inc:{version:1}})`); `removePlayer(id): Promise<"deleted"\|"archived">`; keep `cleanName`, `parseNameList`. **Gone:** `playerTeamIndex`, `unarchivePlayers`, `isPlayerUsed` (internal). |
| `tournaments.ts` | **rewrite** | `createTournament({name, venue?, startDate?, rules, points?, teamIds, groups?}, by)`; `updateTournament(id, patch)` (a rules change also updates `rules` of its **scheduled** matches); `listTournaments(): Promise<TournamentListItem[]>`; `getTournament(id)`; `deleteTournament(id)` (only if no match has started; also deletes its scheduled matches); `setTournamentTeams(id, teamIds)`; `setGroups(id, groups)`; `markTournamentLive(id)` (internal); keep `normalizeRules`. **Gone:** divisions, `saveDrawDraft`, `publishDraw`, `clearDraw`, `combineDivisions`, `combinedClassification`, `divisionTables`, `progressDivision`. |
| `fixtures.ts` | **new** | `addFixture(tournamentId, input: FixtureInput, by): Promise<{id; matchNo}>`; `updateFixture(matchId, patch: Partial<FixtureInput>, by)`; `deleteFixture(matchId, by)` (scheduled only; refuses if another match has `fromMatchNo` = its number); `createGroupMatches(tournamentId, groupName, {double?}): Promise<{created; skipped}>` (uses `roundRobin` from `src/domain/draw.ts` and skips pairs that already exist); `createFriendly({teamAId, teamBId, rules, venue?}, by): Promise<{id}>`; `deleteFriendly(matchId, by)`. `FixtureInput = {stage; round?; groupName?; sideA: SideSource; sideB: SideSource; scheduledAt?; venue?; rules?: Partial<MatchRules>}`. Every write ends with `syncTournamentSlots()`. |
| `scoring.ts` | **new** | `getScorerMatch(matchId): Promise<ScorerMatch\|null>`; `applyMatchEvents(matchId, req: EventsRequest, by: AdminUser): Promise<{status: 200\|404\|409\|422; body: EventsResponse}>` (§6.4) |
| `progression.ts` | **new** | `syncTournamentSlots(tournamentId): Promise<{changed: string[]; warnings: string[]}>` (§7.2) |
| `matches.ts` | **rewrite** | `getMatch(id): Promise<MatchDoc\|null>`; `listMatches({tournamentId?, statuses?, teamId?, limit?, order?: "recent"\|"fixture"})`; `toMatchData(doc): MatchData` (mapper for `src/domain/stats.ts`). The old scoring functions move to `match-engine.ts` and `scoring.ts`. |
| `stats.ts` | **rewrite** | `loadMatchData({tournamentId?, teamId?, playerId?}): Promise<MatchData[]>` (through the version cache); `getLeaderboards(filter, limit)`; `getPlayerProfile(playerId)`; keep `LEADERBOARDS`. |
| `backup.ts` | **rewrite (export only)** | `exportAll(): Promise<BackupFile>` with `{app:"sr-cricket", version:3, exportedAt, data:{teams, players, tournaments, matches}}`. **Never** includes users, invites or loginAttempts. **Gone:** `parseBackup`, `restoreBackup`, `clearAllData`, v1 conversion, `databaseInfo` (replace with `pingDb(): Promise<{ok; ms}>` if the settings page wants it). |
| `seed.ts` | **new** | `seedInitialData({force?}): Promise<{teams; players; tournaments; skipped: boolean}>` |
| `settings.ts` | **new** | `getRuntimeSettings(): Promise<{pollMs; sMaxAge; swr}>` (30 s in-process cache); `setLiveSpeed("normal"\|"saver", by)` |

### 3.4 Server Actions: `src/server/actions.ts` is split, then deleted

Every file starts with `"use server"` and exports only async functions. Shared plumbing lives in `src/server/actions/_run.ts`, which has **no** `"use server"`:

```ts
export async function adminAction<T>(fn: (user: AdminUser) => Promise<T>, opts?: { refresh?: boolean; superOnly?: boolean }): Promise<ActionResult<T>>;
// 1. user = await requireAdmin()            → {ok:false, code:"auth", error:"Please log in again."}
// 2. superOnly && !user.isSuper             → {ok:false, code:"forbidden", error:"Only the main admin can do this."}
// 3. run fn (zod parse inside); refresh() from "next/cache" on success unless opts.refresh === false
// 4. map UserError / ZodError / Mongo duplicate key (code 11000 → "That name is already used.") to {ok:false,error}
```

| File | Actions (all admin-only unless marked **public**) |
|---|---|
| `actions/auth.ts` | `loginAction({username, password, next?})` **public**, rate-limited, redirects on success; `logoutAction()` **public**; `acceptInviteAction({token, username, password})` **public**, the token is the credential; `changePasswordAction({current, next})` |
| `actions/users.ts` | `createUserAction({username, tempPassword})`; `resetPasswordAction(userId, tempPassword)` super; `removeUserAction(userId)` super; `createInviteAction(): {url, expiresAt}`; `revokeInviteAction(inviteId)` |
| `actions/teams.ts` | `createTeamAction`, `updateTeamAction`, `removeTeamAction`, `toggleCaptainAction`, `toggleKeeperAction`, `createPlayersInTeamAction`, `addPlayerToTeamAction(teamId, playerId, move?)`, `removePlayerFromTeamAction`, `reorderTeamAction` |
| `actions/players.ts` | `createPlayerAction`, `updatePlayerAction`, `removePlayerAction` |
| `actions/tournaments.ts` | `createTournamentAction`, `updateTournamentAction`, `deleteTournamentAction`, `setTournamentTeamsAction`, `setGroupsAction` |
| `actions/fixtures.ts` | `addFixtureAction`, `updateFixtureAction`, `deleteFixtureAction`, `createGroupMatchesAction`, `createFriendlyAction`, `deleteFriendlyAction` |
| `actions/settings.ts` | `setLiveSpeedAction("normal"\|"saver")` |

Removed actions:

- The old scoring actions (`startMatch`, `setCrease`, `swapStrike`, `recordBall`, `undoLastBall`, `startSecondInnings`, `endInnings`, `decideTie`, `abandonMatch`). These are now events (§6).
- The draw actions, `refreshAction`, and the backup preview, restore and clear actions.

### 3.5 Domain files

- **Keep:** `scoring.ts`, `stats.ts` (walkover NRR change), `defaults.ts`, `types.ts` (edits in §2.7), `domain.test.ts` (drop the classification and draw-canvas cases).
- **Keep, trimmed:** `draw.ts` keeps `roundRobin` and `ordinal`. `describeSource` is replaced by `sideLabel` in the engine.
- **New:** `match-engine.ts` and `match-engine.test.ts`.
- **Delete:** `classification.ts`, `draw-board.ts`, `draw-canvas.ts`, `draw-sketch.ts`.
- **Delete (UI):** `src/features/tournaments/draw-board.tsx` (Dev B).

### 3.6 Route map

| URL | Who | Owner |
|---|---|---|
| `/` (live now, tournaments) | guest | C |
| `/tournaments`, `/tournaments/[id]` (fixtures, bracket, table, stats tabs) | guest | C |
| `/matches`, `/matches/[id]` (live score + scorecard) | guest | C |
| `/teams`, `/teams/[id]`, `/players`, `/players/[id]`, `/stats` | guest | C |
| `/login`, `/invite/[token]` | public forms | B |
| `/admin` (admin home: live and upcoming matches with "Score" buttons) | admin | B |
| `/admin/teams`, `/admin/teams/[id]` | admin | B |
| `/admin/tournaments`, `/admin/tournaments/new`, `/admin/tournaments/[id]` (fixtures manager) | admin | B |
| `/admin/matches/new` (friendly) | admin | B |
| `/admin/matches/[id]/score` (scorer: setup, scoring, finish) | admin | **C** |
| `/admin/users` (admins + invites), `/admin/account` (change password), `/admin/settings` (live speed, backup download) | admin | B |
| `/api/public/live`, `/api/public/match/[id]`, `/api/public/tournament/[id]`, `/api/public/stats` | guest JSON | A |
| `/api/admin/match/[id]` (GET scorer state), `/api/admin/match/[id]/events` (POST) | admin JSON | A |
| `/api/admin/backup` (GET export download) | admin | A (delete `/api/backup`) |

---

## 4. Auth

### 4.1 `src/server/auth.ts`

```ts
export interface Session { userId: string; username: string; isSuper: boolean; sv: number }
export interface AdminUser extends Session { mustChangePassword: boolean }

export async function hashPassword(plain: string): Promise<string>;          // bcryptjs.hash(plain, 10)
export async function verifyPassword(plain: string, hash: string): Promise<boolean>;
export function validateNewPassword(p: string): string | null;              // 8–72 chars (bcrypt uses only 72 bytes); message or null

export async function createSession(user: UserDoc): Promise<void>;          // sign JWT + (await cookies()).set(...)
export async function destroySession(): Promise<void>;                     // (await cookies()).delete(COOKIE)
export const getSession: () => Promise<Session | null>;                     // React cache(); verifies JWT only, no DB
export async function requireAdmin(): Promise<AdminUser>;                   // throws AuthError (actions, route handlers)
export async function requireAdminPage(path: string): Promise<AdminUser>;   // redirect("/login?next=…") instead of throwing;
                                                                            // redirects to /admin/account?first=1 if mustChangePassword (except on that page)
export class AuthError extends Error { status: 401 | 403 }
export function sameOriginOrThrow(req: Request): void;                      // route handler POSTs: Origin host must equal Host
```

The cookie and the token:

- **Cookie:** `sr_session`, with `httpOnly: true`, `secure: process.env.NODE_ENV === "production"`, `sameSite: "lax"`, `path: "/"`, `maxAge: 60*60*24*30`. There is no `__Host-` prefix, so phone testing over plain-HTTP LAN still works.
- **JWT (jose `SignJWT`, HS256):** claims `{ sub: userId, un: username, sup: isSuper, sv: sessionVersion }`, `iss: "sr-cricket"`, `aud: "admin"`, `iat`, `exp: 30d`. The key is `new TextEncoder().encode(process.env.AUTH_SECRET)`. Startup fails if `AUTH_SECRET` is shorter than 32 characters.
- **`requireAdmin()`:** calls `getSession()`, then loads the user, with an in-process `Map` cache of 30 s keyed by `userId`. It throws unless the user exists, `!disabled` and `sessionVersion === sv`. So a removed admin or a password change locks out other sessions within 30 s. The DB cost is about 1 op per admin per 30 s.
- **Cookies API:** in Next 16, `cookies()` is **async**. `.set` and `.delete` work only in Server Actions and Route Handlers, never during Server Component render (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/cookies.md`). Login, logout, accepting an invite and changing a password are therefore Server Actions.

### 4.2 Flows

- **Login** (`loginAction`):
  1. Read the IP from `(await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown"`.
  2. Call `checkLoginAllowed(usernameLower, ip)` (`src/server/rate-limit.ts`). Allow **10 failures per 10 min per username+IP** and **30 per 10 min per IP**. When blocked, show "Too many tries. Please wait 10 minutes."
  3. Find the user. If the user is unknown, still run `bcrypt.compare` against a fixed dummy hash, so the timing is the same.
  4. On failure, call `recordLoginFailure` (an upsert with `$inc`) and return "Wrong username or password." for both an unknown user and a wrong password.
  5. On success, delete the `u:` key, set `lastLoginAt`, call `createSession`, then `redirect(next)`. `next` must start with `/admin` and not with `//`; otherwise use `/admin`.
- **Logout:** `destroySession()`, then `redirect("/")`.
- **Create invite:**
  - Token: `crypto.randomBytes(32).toString("base64url")` (43 characters).
  - Store `tokenHash = sha256(token).hex` with `expiresAt = now + 7d`.
  - Return `url = ${origin}/invite/${token}`. Take `origin` from `PUBLIC_BASE_URL`, or else from `x-forwarded-proto` + `host`.
  - The UI shows **Copy link** and **Share on WhatsApp** (`https://wa.me/?text=` + an encoded message).
  - The raw token is shown once and never stored.
- **Accept invite:**
  1. `/invite/[token]` is a Server Component. It calls `checkInvite(token)` and shows either the form ("Choose a username and password") or a friendly reason ("This link was already used / expired / cancelled. Ask an admin for a new one.").
  2. `acceptInviteAction` validates the username format and checks that it is not taken.
  3. It claims the invite atomically: `findOneAndUpdate({tokenHash, usedAt:null, revokedAt:null, expiresAt:{$gt:now}}, {$set:{usedAt:now}})`.
  4. It inserts the user. On a duplicate key it un-claims (`$set usedAt:null`) and returns "That username is taken".
  5. It sets `usedBy`, then calls `createSession` and `redirect("/admin")`.
  6. Response header `Referrer-Policy: no-referrer` on `/invite/*` (§9.4).
- **Create a user directly** (any admin): username plus a temporary password, with `mustChangePassword: true`. On first login the user is sent to `/admin/account?first=1`.
- **Change password:**
  1. Verify the current password.
  2. Check `validateNewPassword`.
  3. `$set passwordHash, mustChangePassword:false`, `$inc sessionVersion`.
  4. Call `createSession` again with the new `sv`. This device stays logged in; all others are logged out.
- **Super user protections:**
  - It can't be removed or disabled, and its username can't be changed.
  - Only the super user can reset passwords or remove admins.
  - The partial unique index allows only one super user.
  - Recovery if the password is forgotten: `npm run db:auto -- --reset-super-password`, run by the owner with `.env.local`.
- **Any admin can:** invite, create users, and do every tournament and scoring action. Club trust model.

### 4.3 Where auth is enforced (every admin entrypoint)

1. **Every Server Action** in `src/server/actions/{users,teams,players,tournaments,fixtures,settings}.ts`, plus `changePasswordAction`, goes through `adminAction()`, which calls `requireAdmin()` itself.
   - **Public** actions: `loginAction`, `logoutAction`, `acceptInviteAction`.
   - Server Actions are POSTs to the page route. They are **not** protected by page-level checks, so the check must live in the action.
2. **Every route handler** under `src/app/api/admin/**`: `GET /api/admin/match/[id]`, `POST /api/admin/match/[id]/events`, `GET /api/admin/backup`.
   - First line: `const user = await requireAdminApi(req)` (wraps `requireAdmin` and returns a 401 JSON `{ok:false, code:"unauthorized"}`).
   - POSTs also call `sameOriginOrThrow(req)` and require `content-type: application/json`.
3. **Every page** under `src/app/admin/**` calls `await requireAdminPage("/admin/…")` at the top of the page component.
   - Layouts are not re-rendered on client navigation, so a check in `admin/layout.tsx` alone is **not** enough. `layout.tsx` may also call it, for the nav.
4. **Guest routes** (`/api/public/**`, guest pages) must **never** call `cookies()` or set cookies. A `Set-Cookie` header, or `Vary: Cookie`, makes the response uncacheable on Vercel's CDN ([CDN cache criteria][vcdn]).

### 4.4 `src/proxy.ts` (convenience only)

Next 16 renamed `middleware.ts` to **`proxy.ts`** (the export is `proxy` or default). It runs on the **Node.js runtime by default**, and `runtime` can't be set (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md`).

```ts
export const config = { matcher: ["/admin/:path*"] };
export function proxy(req: NextRequest) {
  if (req.method !== "GET") return NextResponse.next();          // never interfere with Server Action POSTs
  if (!req.cookies.has("sr_session")) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(req.nextUrl.pathname)}`, req.url));
  return NextResponse.next();
}
```

The proxy checks only that the cookie exists. It does not verify it, and it is not a security boundary.

---

## 5. Public read API and realtime

### 5.1 Route handlers (owner A)

| Route | Body type | Cache-Control (from `settings.public`) | DB work per origin call |
|---|---|---|---|
| `GET /api/public/live` | `PublicLive` | `public, s-maxage=2, stale-while-revalidate=10, stale-if-error=60` | 1 probe (`find({status:{$in:[live,innings-break]}} ∪ recent/upcoming, {projection:{_id:1,version:1}})`) plus changed docs |
| `GET /api/public/match/[id]` | `PublicMatch` | same | 1 probe (`findOne({_id},{projection:{version:1}})`) plus the doc if changed |
| `GET /api/public/tournament/[id]` | `PublicTournament` | same | tournament doc (cached by `updatedAt`), 1 probe over its matches, changed docs |
| `GET /api/public/stats?tournamentId=` | `PublicStats` | `public, s-maxage=30, stale-while-revalidate=60, stale-if-error=300` | probe plus changed docs (shared cache) |

Rules for all four:

- **404** → `Response.json({error:"not-found"}, {status:404, headers:{"Cache-Control":"public, s-maxage=10"}})`. 404s are cacheable, which stops repeated hits on a bad id.
- **5xx** → `Cache-Control: no-store`. The CDN's `stale-if-error` keeps serving the last good copy ([cache-control headers][vcch]).
- Each response sets an `ETag` (`W/"m-<id>-<version>"`, or a short hash of the versions list for multi-match payloads) and carries `version` and `pollMs` in the JSON.
- **No** `cookies()`, **no** `Vary`. The query string is part of the cache key, so clients must not add cache-busting params.
- GET route handlers are **not cached by Next by default** in this Next version (`docs/01-app/01-getting-started/15-route-handlers.md`). Do **not** export `dynamic = "force-static"`. Call `await connection()` (from `next/server`) as the first line of `/api/public/live`, so it is never prerendered at build.
- Vercel strips `s-maxage` and `stale-while-revalidate` before sending to the browser. The browser sees `public, max-age=0, must-revalidate`, so every poll reaches the CDN, not the browser cache ([cache-control headers][vcch]).
- Function headers override `vercel.json` and `next.config` headers for the same route.
- **Check after deploy:** `curl -sI https://<app>/api/public/live | grep -i x-vercel-cache` must show `MISS`, then `HIT` or `STALE`.

Helper in `src/server/http.ts`:

```ts
export function publicJson(body: unknown, o: { sMaxAge: number; swr: number; sie?: number; etag?: string; status?: number }): Response;
export function noStoreJson(body: unknown, status?: number): Response;   // admin routes
export async function requireAdminApi(req: Request): Promise<AdminUser>; // throws a Response(401) caught by wrapper
export function adminRoute<C>(h: (req: Request, ctx: C, user: AdminUser) => Promise<Response>): (req: Request, ctx: C) => Promise<Response>;
```

Route handler `params` are a **Promise** in Next 16: `ctx: RouteContext<"/api/public/match/[id]">` and `const { id } = await ctx.params`.

### 5.2 Response shapes (`src/contracts/public.ts`)

```ts
export interface PublicTeamRef { id: string; name: string; shortName: string; colour: string; icon: string }
export interface PublicSide {
  teamId: string | null; label: string;                 // team name or "Winner of Match 3"
  team: PublicTeamRef | null;
  from: { matchNo: number; take: "winner" | "loser" } | null;
}
export interface PublicBatter extends BatterCard { name: string; howOut: string }   // dismissalText()
export interface PublicBowler extends BowlerCard { name: string; overs: string }
export interface PublicInnings {
  number: number; battingTeamId: string; bowlingTeamId: string; status: "live" | "completed";
  runs: number; wickets: number; legalBalls: number; overs: string; oversLimit: number | null;
  target: number | null; runsNeeded: number | null; ballsRemaining: number;
  runRate: number; requiredRate: number | null; extras: Extras & { total: number };
  batting: PublicBatter[]; bowling: PublicBowler[]; fallOfWickets: FallOfWicket[];
  partnership: { runs: number; balls: number };
  strikerId: string | null; nonStrikerId: string | null; bowlerId: string | null;
  thisOver: string[]; recent: string[];                 // ballLabel() of this over / last 12 deliveries
  freeHitNext: boolean; endReason: InningsEndReason | null;
}
export interface PublicMatch {
  id: string; version: number; updatedAt: string; pollMs: number;
  tournament: { id: string; name: string } | null; matchNo: number | null; stage: string; groupName: string | null;
  sides: [PublicSide, PublicSide]; status: MatchStatus; result: MatchResult | null;
  toss: { winnerTeamId: string; decision: TossDecision } | null; rules: MatchRules;
  scheduledAt: string | null; venue: string | null;
  innings: PublicInnings[]; playerOfMatch: { id: string; name: string } | null;
}
export interface PublicMatchCard {
  id: string; version: number; matchNo: number | null; stage: string; round: number; groupName: string | null;
  sides: [PublicSide, PublicSide]; status: MatchStatus; result: MatchResult | null; scheduledAt: string | null;
  scores: { teamId: string; runs: number; wickets: number; overs: string }[];
  tournament: { id: string; name: string } | null;
}
export interface PublicTournament {
  id: string; version: string; pollMs: number; name: string; status: TournamentDoc["status"];
  venue: string | null; startDate: string | null; rules: MatchRules; points: PointsRules;
  teams: PublicTeamRef[]; groups: { name: string; teamIds: string[] }[];
  matches: PublicMatchCard[];                                  // sorted by matchNo (bracket input)
  tables: { groupName: string | null; rows: TableRow[] }[];    // one per group; one with null if no groups
}
export interface PublicLive { version: string; pollMs: number; live: PublicMatchCard[]; upcoming: PublicMatchCard[]; recent: PublicMatchCard[] }
export interface PublicStats { version: string; boards: { key: LeaderboardKey; title: string; unit: string; entries: (LeaderboardEntry & { name: string; teamName: string | null })[] }[] }
```

A live `PublicMatch` is about 3–5 KB of JSON, roughly 1 KB gzipped, because raw balls are **not** sent to guests. That keeps CDN egress for 300 viewers modest.

### 5.3 Server-side caches (`src/server/public/cache.ts`, owner A)

```ts
export function microCache<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>;
// stores the *promise* → concurrent requests in one instance share one load; ttl 1000 ms for public routes

export async function getMatchDocs(filter: Filter<MatchDoc>, opts?: { limit?: number; sort?: Sort }): Promise<MatchDoc[]>;
// version-probe cache:
//   1. probe = find(filter, { projection: { _id: 1, version: 1 } })          // ~60 B per doc
//   2. ids whose cached version !== probed version → find({ _id: { $in: ids } })   // full docs, only the changed ones
//   3. return docs from Map<id, MatchDoc> (max 300 entries, LRU)
export async function getTeamsMap(): Promise<Map<string, PublicTeamRef>>;  // 30 s TTL
export function forgetMatch(id: string): void;                             // called after writes in the same instance
```

Loaders in `src/server/public/loaders.ts` are used by **both** the route handlers and the guest Server Components. Never fetch your own API over HTTP.

```ts
export async function loadPublicLive(): Promise<PublicLive>;
export async function loadPublicMatch(id: string): Promise<PublicMatch | null>;
export async function loadPublicTournament(id: string): Promise<PublicTournament | null>;
export async function loadPublicStats(f: { tournamentId?: string }): Promise<PublicStats>;
export async function listPublicTournaments(): Promise<TournamentListItem[]>;
export async function loadPublicTeam(id: string): Promise<{ team: PublicTeamRef; players: Player[]; matches: PublicMatchCard[] } | null>;
export async function loadPublicPlayer(id: string): Promise<ReturnType<typeof getPlayerProfile>>;
```

### 5.4 Polling hook (`src/lib/use-poll.ts`, owner C)

```ts
export function usePoll<T extends { version: number | string; pollMs?: number }>(
  url: string,
  opts: { initial: T; intervalMs?: number; enabled?: boolean },
): { data: T; status: "live" | "reconnecting" | "paused"; lastOkAt: number };
```

- Use a `setTimeout` chain, not `setInterval`. The delay is `data.pollMs ?? intervalMs ?? 3000`.
- Pause while `document.visibilityState === "hidden"` or `navigator.onLine === false`. Fetch **immediately** on `visibilitychange` to visible, and on `online`.
- Use plain `fetch(url, { signal })` with no `cache` option and no query-string busting. Abort on unmount or URL change.
- **Version short-circuit:** if `json.version === data.version`, don't call `setData`. React then does no work.
- **On error:** delay = min(30 s, delay × 2). After 2 consecutive failures, `status = "reconnecting"`. Reset on success.
- Stats tabs use `intervalMs: 30000` and `enabled` only while the tab is visible.

### 5.5 Guest first paint

Each guest page is a Server Component. It calls the loader (for example `const initial = await loadPublicMatch(id)`) and renders a client component with `initial`. That component calls `usePoll("/api/public/match/" + id, { initial })`.

The first paint therefore shows real data, with no spinner. Polling starts after hydration. Pages stay dynamic (`export const dynamic = "force-dynamic"` already exists in the root layout), and the loaders' caches keep them cheap.

`notFound()` when a loader returns `null`.

---

## 6. Scoring write protocol

### 6.1 Why a route handler

- The outbox runs in a background loop that survives React transitions. It needs exact HTTP status codes (409 and 422), plain JSON, `keepalive` on `pagehide`, and retries the client controls.
- Server Actions are tied to the React tree, run serially per client, and redact errors in production. A route handler gives us all of the above.
- Auth is identical: `requireAdmin()` in the handler.

### 6.2 Contracts (`src/contracts/scoring.ts`)

```ts
type E<T extends string, P> = { id: string; seq: number; type: T; at: string; payload: P };
// id  = newClientId() (also becomes BallRecord.id for balls)
// seq = the match version this event was built on (the server applies it only if doc.version === seq)
export type ScoringEvent =
  | E<"start", { tossWinnerId: string; tossDecision: TossDecision; playingXi: Record<string, string[]>; substitutes?: Record<string, string[]>; oversLimit?: number | null }>
  | E<"crease", { strikerId?: string | null; nonStrikerId?: string | null; bowlerId?: string | null }>
  | E<"swap", {}>
  | E<"ball", { batRuns: number; extras: Extras; wicket?: Wicket | null }>
  | E<"undo", { ballId: string }>                       // must be the current last ball, else invalid
  | E<"retire", { playerId: string; kind: "retired" | "retired-hurt" }>
  | E<"addPlayer", { teamId: string; playerId: string; name: string; as: "playing" | "substitute" }>
  | E<"endInnings", {}>
  | E<"startInnings", {}>                               // innings 2 after the break
  | E<"adjust", { inningsNumber: number; target?: number | null; oversLimit?: number | null }>  // reduced overs, target override
  | E<"decideTie", { winnerTeamId: string; method: "super-over" | "decision" }>
  | E<"abandon", {}>
  | E<"walkover", { winnerTeamId: string }>
  | E<"playerOfMatch", { playerId: string | null }>;

export interface EventsRequest { baseVersion: number; events: ScoringEvent[] }   // 1..50 events; events[i].seq === baseVersion + i
export type EventsResponse =
  | { ok: true; version: number; applied: string[]; duplicate?: boolean }                          // 200
  | { ok: false; code: "conflict"; error: string; version: number; match: ScorerMatch }            // 409
  | { ok: false; code: "invalid"; error: string; rejectedEventId: string; applied: string[]; version: number; match: ScorerMatch } // 422
  | { ok: false; code: "unauthorized" | "not-found" | "bad-request"; error: string };              // 401/404/400

export interface ScorerMatch extends MatchState {
  id: string; tournament: { id: string; name: string } | null; matchNo: number | null; stage: string;
  squads: Record<string, { id: string; name: string }[]>;   // full team lists, for XI/subs pickers and addPlayer
}
```

`GET /api/admin/match/[id]` returns `ScorerMatch` with `Cache-Control: no-store`. This is the scorer's initial and resync state.

### 6.3 Engine (`src/domain/match-engine.ts`, pure, owner A, used by C in the browser)

```ts
export class ScoringError extends Error { constructor(message: string, public code = "invalid") { super(message) } }
export function applyEvent(state: MatchState, ev: ScoringEvent): MatchState;  // returns a NEW object, version + 1; throws ScoringError
export function applyEvents(state: MatchState, evs: ScoringEvent[]): { state: MatchState; applied: string[]; error?: { eventId: string; message: string } };
export function liveView(state: MatchState): LiveView;   // per-innings deriveInnings(), crease, blockedBowlers, freeHitNext, available batters, prompts
export function matchOutcome(state: MatchState): { winnerTeamId: string | null; loserTeamId: string | null; decided: boolean };
export function sideLabel(source: SideSource, teamName?: string): string;   // "Winner of Match 3"
```

Rules, reused from `scoring.ts`:

- **`ball`:** `validateBall()` checks the crease from `InningsState`. Free hit comes from `deriveInnings().nextBallIsFreeHit`. A fielder must be in `playingXi[bowling] ∪ substitutes[bowling]`. The ball id must be unique in the innings. Then append `{...input, seq: last+1, id: ev.id, at: ev.at, strikerId, nonStrikerId, bowlerId, freeHit}`, and update the crease with `creaseAfterBall()`.
  - If `deriveInnings().isComplete`, close the innings: status `innings-break`, or for innings 2, `completed` with `deriveResult()` using `sideA.name`/`sideB.name`.
  - If `rules.retireAtRuns` is reached, `liveView` returns the prompt `retire-suggested`. The UI asks the scorer; the engine does not retire anyone automatically.
- **`crease`:** same checks as today's `setCrease`: player in the XI, not out, not currently retired (picking a retired player un-retires them), striker ≠ non-striker, and `blockedBowlers()` at an over break. Mid-over bowler changes are allowed (injury).
- **Last batter:** when `rules.lastManStands` and only one batter is available, `nonStrikerId: null` is allowed. `validateBall` needs a matching small change ("Pick both batters" is skipped in that case).
- **`undo`:** reproduces today's `undoLastBall`:
  - The `ballId` must equal the last ball's id.
  - If the current innings has no balls, step back into the previous innings and remove the empty one.
  - Restore the crease from the removed ball.
  - Set `status: "live"`, `result: null`, `completedAt: null`.
- **`start`:** status must be `scheduled`, and both `sideA.teamId` and `sideB.teamId` must be set. Then apply the same XI checks as today's `startMatch`, apply `oversLimit`, set `playerNames` for the picked players, and create innings 1.
- **`walkover`** sets `result {type:"win", method:"walkover", winnerTeamId, summary}` and `completed`. **`abandon`** sets `{type:"no-result", method:"abandoned"}`. **`decideTie`** applies only to a completed tie.

### 6.4 Server algorithm (`applyMatchEvents`, in `src/server/services/scoring.ts`)

```
POST /api/admin/match/[id]/events
  user = requireAdminApi(req); sameOriginOrThrow(req); body = zod(EventsRequest)        → 401 / 400
  repeat up to 2 times:
    doc = matches.findOne({_id: id})                                                        (1 op)
    if !doc → 404
    fresh = body.events.filter(e => !doc.appliedEventIds.includes(e.id))
    if fresh.length === 0 → 200 { ok, version: doc.version, applied: [], duplicate: true }
    if fresh[0].seq !== doc.version → 409 { conflict, match: toScorer(doc) }
    { state, applied, error } = applyEvents(toState(doc), fresh)
    if applied.length === 0 → 422 { invalid, rejectedEventId, match: toScorer(doc) }
    update = buildUpdate(doc, state, applied, user)
    r = matches.findOneAndUpdate({ _id: id, version: doc.version }, update,
                                  { returnDocument: "after", projection: { version: 1, status: 1, result: 1, tournamentId: 1 } })   (1 op)
    if r === null → continue   // someone wrote in between; re-read once
    forgetMatch(id)
    if status or result changed && doc.tournamentId → syncTournamentSlots(doc.tournamentId)   (rare)
    if doc.status === "scheduled" && state.status === "live" && doc.tournamentId → markTournamentLive()
    return error ? 422 { invalid, rejectedEventId: error.eventId, applied, version: r.version, match: toScorer(fresh doc) }
                 : 200 { ok, version: r.version, applied }
  → 409 { conflict, match }
```

`buildUpdate(before, after, applied, user)`:

- Always:
  - `$inc: { version: applied.length }`
  - `$set: { updatedAt: new Date(), lastScorer: {...} }` plus every top-level engine field that changed
  - `$push: { appliedEventIds: { $each: applied, $slice: -300 } }`
- **Fast path** (the common case, one ball): the number of innings is the same, and every innings' `balls` is the old list plus new balls at the end. Then use `$push: { "innings.<i>.balls": { $each: newBalls } }` and `$set` the changed scalar innings fields (`innings.<i>.strikerId`, …).
- **Otherwise** (undo, innings change, retire): `$set: { innings: after.innings }` as one whole replacement, at most ~40 KB.
- Never `$set` and `$push` the same path in one update.

Why this is safe:

- **Idempotency:** a retry of an applied event is skipped by id, so a lost response never double-counts. The last 300 ids are kept. Anything older would also fail the `seq` check.
- **Ordering and concurrency:** the `seq === version` check, plus `findOneAndUpdate` with a version guard, means two phones can never both apply a ball built on the same state.

### 6.5 Client outbox (`src/features/scoring/outbox.ts`, owner C)

```ts
export type SyncStatus = "saved" | "saving" | "offline" | "conflict" | "auth";
export interface OutboxSnapshot {
  view: MatchState;              // confirmed + pending applied with applyEvents() → what the scorer sees
  live: LiveView;                // liveView(view)
  status: SyncStatus; pendingCount: number; error: string | null;
  conflict: { serverMatch: ScorerMatch; discarded: string[] /* ballLabel()s of pending balls */ } | null;
}
export interface Outbox {
  getSnapshot(): OutboxSnapshot; subscribe(fn: () => void): () => void;     // for useSyncExternalStore
  enqueue<T extends ScoringEvent["type"]>(type: T, payload: Extract<ScoringEvent, { type: T }>["payload"]): { ok: true } | { ok: false; error: string };
  flush(): Promise<void>;
  acceptServerState(): void;     // conflict → drop pending, confirmed = server match
  dispose(): void;
}
export function createOutbox(matchId: string, initial: ScorerMatch, deps?: { fetch?: typeof fetch; storage?: Storage; now?: () => Date }): Outbox;
export function useOutbox(matchId: string, initial: ScorerMatch): [OutboxSnapshot, Outbox];
```

- **Storage:** `localStorage["sr.outbox.v1." + matchId] = { confirmed: ScorerMatch, pending: ScoringEvent[] }`. It is written on every change, inside try/catch. On load, if the stored `confirmed.version >= initial.version` and pending is not empty, the stored copy wins: it has unsent balls. Otherwise use `initial`.
- **`enqueue`:**
  1. Build `ev = { id: newClientId(), seq: confirmed.version + pending.length, type, at: new Date().toISOString(), payload }`.
  2. Run `applyEvent(view, ev)` locally. If it throws, return the error immediately. Nothing is queued, and the UI shows the message.
  3. Otherwise push, persist, notify, and call `flush()`.
  4. The screen updates **before** any network call.
- **`flush`:**
  - One request in flight at a time. Send `{ baseVersion: pending[0].seq, events: pending.slice(0, 20) }` with `fetch(…, { method: "POST", keepalive: pending is small })`.
  - **200:** remove `applied` from pending, then `confirmed = applyEvents(confirmed, appliedEvents).state`. If `confirmed.version !== res.version`, resync with `GET /api/admin/match/[id]`. If pending is still not empty, loop.
  - **409:** status `conflict`. Show `serverMatch`, keep pending only for display, and wait for `acceptServerState()`.
  - **422:** drop the rejected event **and every event after it** (they were built on it), set `confirmed = res.match`, and toast `res.error`.
  - **401:** status `auth`. Keep pending; they send after login.
  - **Network error, 5xx, 429:** status `offline` if `!navigator.onLine`, otherwise `saving`. Retry after 1, 2, 4, 8, 15, 15… s with ±20% jitter.
  - Retry immediately on `online`, on `visibilitychange` to visible, and on every `enqueue`. Flush on `pagehide`.
- **Status chip** (icon plus text, ≥ 48 px tap target opens details):

| Status | Chip | Meaning |
|---|---|---|
| `saved` | **Saved** (green check) | Nothing pending. |
| `saving` | **Saving…** (spinner) | A request is in flight, or a retry is scheduled. |
| `offline` | **Offline – N waiting** (cloud-off, amber) | Device offline or the network failed. Balls are kept on this phone. |
| `conflict` | **Scored on another phone** (red) | Banner: "Someone else scored this match. Your N unsent balls: 1, 4, W. **Use the latest score**". The only action is `acceptServerState()`, which prevents double-counting. The listed balls let the scorer re-enter any that are really missing. |
| `auth` | **Log in to save** (lock) | Links to `/login?next=/admin/matches/<id>/score`. |

### 6.6 Sequence (happy path, lost response, takeover)

```
Scorer phone (C)                     Route handler (A)                    Atlas
 tap "4" ─ enqueue(ball) ─ applyEvent locally → screen shows 4 instantly
          persist localStorage, flush()
          POST /events {baseVersion:41, events:[{id:b7, seq:41, type:ball}]}
                                     requireAdmin ── user (cached) 
                                     findOne(_id) ───────────────────────► doc v41
                                     applyEvents(v41,[b7]) ok
                                     findOneAndUpdate({_id,version:41},
                                       $push ball, $inc version) ────────► v42
          ◄── 200 {version:42, applied:[b7]}
          pending=[], status Saved

 (flaky network) POST b8 seq 42 ───► … applied → v43, response lost ✗
          retry after 1 s: POST b8 seq 42
                                     findOne → v43, appliedEventIds has b8
          ◄── 200 {version:43, duplicate:true}   (no double count)

 Phone A dies with b9 pending (seq 43). Admin B opens /admin/matches/x/score
          GET /api/admin/match/x → v43, scores b9' (seq 43) → v44
 Phone A back online: POST b9 seq 43
                                     findOne → v44, b9 not applied, seq 43 ≠ 44
          ◄── 409 {conflict, match v44} → banner "Scored on another phone" → Use latest score
```

---

## 7. Bracket

### 7.1 Deriving React Flow nodes and edges (`src/features/bracket/derive.ts`, pure, owner C)

```ts
export interface BracketInput { matches: PublicMatchCard[] }      // from PublicTournament.matches
export function buildBracket(input: BracketInput): { nodes: Node<MatchNodeData>[]; edges: Edge[] };
export interface MatchNodeData { card: PublicMatchCard; href: string }   // href = `/matches/${id}`
```

1. **Columns.** Take the distinct `round` values in ascending order. Column index `c` gives `x = c * 280`.
2. **Rows.**
   - Columns with **group matches** (`groupName !== null`): sort by `groupName`, then `matchNo`. Add a small label node `"Group A"` above each group block. `y` is sequential with a 120 px pitch, plus a 40 px gap between groups.
   - Other columns are processed left to right. For each match (sorted by `matchNo`), find the feeders: the matches whose `matchNo` equals a side's `from.matchNo`. If feeders are placed, the preferred `y` is the mean of their `y`s. Otherwise use the next free row.
   - Then remove overlaps top-down: `y = max(preferred, prevY + 120)`.
3. **Edges.** For each side with `from`, add `{ id: "e-"+src+"-"+dst+"-"+slot, source: "m-"+from.matchNo, target: "m-"+matchNo, targetHandle: slot ("a"|"b"), label: take === "winner" ? "W" : "L" }`. Use a dashed style for losers. Set `animated` when the target is live.
   - A side that holds a `teamId` directly (picked by hand from a group table) has no edge.
4. **Node ids** are `"m-" + matchNo`. The custom node type `match` shows the match number, stage label, both side labels (team name or "Winner of Match 3"), the score or result, and a live badge. Tapping it navigates to `href`.
5. **Rendering** (`src/features/bracket/bracket-view.tsx`, `"use client"`):
   - `<ReactFlow nodes edges nodeTypes fitView nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} panOnScroll zoomOnPinch minZoom={0.3} />` inside a container with an explicit height (e.g. `h-[70vh]`).
   - Import `@xyflow/react/dist/style.css`.
   - `@xyflow/react` is **v13**. Check prop names against `node_modules/@xyflow/react/dist/esm/index.d.ts` before relying on older docs.
6. Unit test: `src/features/bracket/derive.test.ts` covers columns, centring between feeders, and loser edges.

### 7.2 Filling and clearing slots (`syncTournamentSlots`, owner A)

`syncTournamentSlots` runs after every result change: an event batch that changed `status` or `result`, `decideTie`, `walkover`, `abandon`, an `undo` that reopens a match, and every fixture edit.

```
ms = matches.find({tournamentId}, {projection: {matchNo:1, status:1, sideA:1, sideB:1, result:1, version:1}})   // no innings/balls
// matchOutcome() only reads status + result, so the projected doc is enough
byNo = Map(matchNo → m)
for each m, for side of [sideA, sideB] with source.kind === "from":
   src = byNo.get(source.fromMatchNo); o = src ? matchOutcome(src) : undecided
   want = o.decided ? (take === "winner" ? o.winnerTeamId : o.loserTeamId) : null
   if want !== side.teamId:
      if m.status === "scheduled":
          updateOne({_id: m._id, version: m.version},
                    {$set: {"sideX.teamId": want, "sideX.name": want ? teamName(want) : sideLabel(source)}, $inc: {version: 1}})
          changed.push(m._id)
      else warnings.push(`Match ${m.matchNo} already started; Match ${src.matchNo}'s result changed.`)
```

- **Decided** means `completed` with a `winnerTeamId`. That includes a tie decided by super over or decision, and a walkover.
- A tie with no decision, an abandoned match and no-result are undecided, so the slot stays empty. The admin then picks the team by hand in the fixture editor (`kind: "team"`).
- **Undo clears slots automatically.** An undo reopens the source match, so its outcome becomes undecided and dependent scheduled slots go back to `teamId: null` with the label "Winner of Match N".
- **Started dependents are never touched.** They are reported as `warnings`, which the scoring response passes on and the admin fixtures page shows.
- The function is idempotent and needs no transaction.

---

## 8. Testing

### 8.1 Harness (replaces the Postgres helpers)

- **`vitest.config.mts`:**
  - **Remove** `process.loadEnvFile(".env.local")`. Tests must never see the Atlas URI.
  - Remove `globalSetup`.
  - Set `env: { MONGODB_URI: "mongodb://invalid.invalid", MONGODB_DB: "sr_cricket_test", AUTH_SECRET: "test-secret-test-secret-test-secret-123" }`, so anything that connects before setup fails.
  - Keep `fileParallelism: false` and the `@` alias. Use `hookTimeout: 60000`, because the first run downloads the mongod binary.
- **Delete** `src/test/global-setup.ts`.
- **`src/test/db.ts`** (rewrite):

```ts
import { MongoMemoryServer } from "mongodb-memory-server";
export function setupTestDb() {
  let mem: MongoMemoryServer;
  beforeAll(async () => {
    mem = await MongoMemoryServer.create();
    const uri = mem.getUri();
    if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/?$/.test(uri)) throw new Error(`Refusing non-memory MongoDB: ${uri}`);
    process.env.MONGODB_URI = uri;
    process.env.MONGODB_DB = "sr_cricket_test";
  });
  beforeEach(async () => {
    const db = await getDb();
    if (db.databaseName !== "sr_cricket_test") throw new Error("Not the test database");
    await db.dropDatabase();
    await ensureIndexes(db);
  });
  afterAll(async () => { await closeMongo(); await mem.stop(); });
}
```

- **Three locks** keep tests off Atlas:
  1. Vitest never loads `.env.local`.
  2. `setupTestDb` builds the URI from the memory server and regex-checks it.
  3. `src/db/mongo.ts` throws under `VITEST` for any URI that is not `127.0.0.1`.
- Each test file starts its own `MongoMemoryServer` (~1 s). This avoids depending on the vitest `provide`/`inject` API version.
- Auth tests: mock `next/headers` `cookies()`/`headers()` with `vi.mock`, or test the pure parts (`hashPassword`, JWT sign/verify helpers exported as `signSession`/`verifySession`) directly.

### 8.2 What to port and add

| Old test (`services.test.ts`) | New location | Notes |
|---|---|---|
| players & teams: squads, captain, remove | `src/server/services/teams.test.ts` | Delete the eligibility case. |
| one team per player (3 cases) | `teams.test.ts` | "Already in another team" is refused; `move: true` moves; there is no way to hold two teams. Drop the "DB constraint" and "backup puts a player in two teams" cases. |
| tournament draw (2 cases), one board for all teams (2) | `src/server/services/fixtures.test.ts` | Replace with: create a tournament with groups; `createGroupMatches` (idempotent, skips existing pairs); add SF and Final with `from` sides; reject `from` pointing to the same or a later round; `matchNo` is unique and increasing. |
| live scoring (5 cases) | `src/domain/match-engine.test.ts` (pure) **and** `src/server/services/scoring.test.ts` | Engine: rotation, over change, wickets, all out, chase, finish, bowler limits at over break, free hit, undo across innings, retire and return, last man stands, walkover, abandon, tie then `decideTie`. Service: idempotent duplicate (same id twice → applied once, version +1); stale `seq` → 409 with match; invalid 2nd event → 422 and the 1st is committed; concurrent writers (two parallel requests on the same version → one 200, one 409). |
| league table | `scoring.test.ts` | Results feed `pointsTable` via `toMatchData`; a walkover gives points but no NRR. |
| (new) progression | `src/server/services/progression.test.ts` | Winner fills the final; undo clears it; a started dependent is untouched and produces a warning. |
| (new) auth | `src/server/auth.test.ts`, `users.test.ts`, `invites.test.ts` | Hash/verify; rate limit blocks the 11th failure; invite single-use, expired, revoked; username taken un-claims the invite; super can't be removed; change password bumps `sessionVersion`; `ensureSuperAdmin` never overwrites an existing hash. |
| (new) public loaders | `src/server/public/loaders.test.ts` | Shapes contain no `appliedEventIds` or password fields; the version cache re-reads only changed docs (spy on `find`). |
| (new) indexes | `src/db/indexes.test.ts` | `ensureIndexes` twice is a no-op; a duplicate username or second super throws 11000. |
| backup (4 cases) | `backup.test.ts` | Export only: contains teams, players, tournaments, matches, and **no users**. Drop restore, v1 and junk cases. |
| — | `src/features/bracket/derive.test.ts`, `src/features/scoring/outbox.test.ts` (C) | Outbox with fake `fetch` and `storage`: 200, lost response then duplicate, 409, 422 drops the tail, offline backoff, persistence across re-create. |

---

## 9. Deployment

### 9.1 `vercel.json` (new)

```json
{ "$schema": "https://openapi.vercel.sh/vercel.json", "regions": ["bom1"] }
```

- Hobby allows a **single** function region, and `bom1` is Mumbai, next to Atlas `ap-south-1`. Without this file, functions default to `iad1` (Washington, D.C.) ([regions][vreg]).
- Proxy (routing middleware) is deployed globally regardless of this setting. Ours does not touch the DB.

### 9.2 Environment variables (Vercel: Production, Preview, Development; locally `.env.local`)

| Var | Value |
|---|---|
| `MONGODB_URI` | Atlas SRV string. Never printed, never committed. |
| `MONGODB_DB` | `sr_cricket` |
| `AUTH_SECRET` | ≥ 32 random characters (`openssl rand -base64 48`). Changing it logs everyone out. |
| `SUPER_ADMIN_USERNAME` / `SUPER_ADMIN_PASSWORD` | Used only when the super user doc does not exist yet, or with `--reset-super-password`. |
| `PUBLIC_BASE_URL` (optional) | e.g. `https://sr-cricket.vercel.app`, for invite links. Falls back to the request host. |

Update `.env.example` to list these, without values. Remove `DATABASE_URL` and `TEST_DATABASE_URL`.

### 9.3 Atlas settings

- **Network Access** must allow `0.0.0.0/0`, because Vercel functions have no fixed egress IPs on Hobby.
- Compensate with a strong, long DB-user password and a DB user that has only `readWrite@sr_cricket`, not `atlasAdmin`.
- Create Atlas alerts: Opscounter > 70/s and Connections > 300.

### 9.4 `package.json` and `next.config.ts`

```jsonc
"scripts": {
  "dev": "next dev", "build": "npm run db:auto && next build", "start": "next start",
  "lint": "eslint", "typecheck": "tsc --noEmit", "test": "vitest run", "test:watch": "vitest",
  "db:auto": "tsx scripts/db-auto.ts", "db:seed": "tsx scripts/db-seed.ts"
}
```

- `tsx` is a devDependency. Vercel installs devDependencies for the build.
- **Add:** `@vercel/functions`.
- **Remove:** `pg`, `@types/pg`, `drizzle-orm`, `drizzle-kit`, `dexie`, `dexie-react-hooks`, `fake-indexeddb`.

`next.config.ts`:

- Drop `serverExternalPackages: ["pg"]`.
- Add `poweredByHeader: false`.
- Add `async headers()`:
  - For `/:path*`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `X-Robots-Tag: noindex, nofollow`.
  - For `/invite/:path*`: `Referrer-Policy: no-referrer`.
- Skip a strict CSP for now, because the inline theme script would need a nonce. List it as a follow-up.

### 9.5 Robots

- `src/app/robots.ts` returns `{ rules: { userAgent: "*", disallow: "/" } }`.
- The root layout `metadata` gets `robots: { index: false, follow: false }`.
- The `X-Robots-Tag` header above covers JSON responses too.

### 9.6 Release checklist (orchestrator)

1. `npm test`, `npm run typecheck` and `npm run lint` pass.
2. Push. The Vercel build runs `db:auto`: indexes and the super user.
3. Run `npm run db:seed` once.
4. Log in as the super user and **change the password**.
5. Check `x-vercel-cache: HIT` on `/api/public/live`.
6. Score a test friendly on two phones (offline toggle, conflict), then delete it.
7. Download the backup from `/admin/settings` the evening before and after the last match.

---

## 10. Work breakdown

### Phase A: foundation (one developer, sequential, done before B and C start)

**A owns these files** (created, rewritten or deleted):

- **Data layer:** `src/db/**` (new: `mongo.ts`, `types.ts`, `ids.ts`, `collections.ts`, `indexes.ts`; delete `schema.ts`, `index.ts`), `drizzle/` and `drizzle.config.ts` (delete).
- **Domain:** `src/domain/**` (`types.ts` edits, new `match-engine.ts` with tests, `stats.ts` walkover NRR, `draw.ts` trim, delete `classification.ts`, `draw-board.ts`, `draw-canvas.ts`, `draw-sketch.ts`, update `domain.test.ts`).
- **Contracts and helpers:** `src/contracts/**`, `src/lib/ids.ts`.
- **Server:** `src/server/**`: `auth.ts`, `rate-limit.ts`, `http.ts`, `public/cache.ts`, `public/loaders.ts`, `services/*` (§3.3) with tests, `actions/*` (§3.4), delete `actions.ts`.
- **Route handlers:** `src/app/api/**` (public, admin and backup routes; delete `api/backup`).
- **App shell and config:** `src/proxy.ts`, `src/app/layout.tsx` (noindex metadata; reads `getSession()` and passes `isAdmin` and `username` to the shell), `src/app/robots.ts`, `src/components/app-shell.tsx` (guest nav: Home, Tournaments, Teams, Stats, plus "Admin" or "Log in"; admin nav: Admin home, Teams, Tournaments, Users, Settings, Log out).
- **Scripts:** `scripts/**` (`db-auto.ts`, `db-seed.ts`; delete the old ones).
- **Test harness:** `src/test/**`, `vitest.config.mts`.
- **Config:** `package.json`, `package-lock.json`, `next.config.ts`, `vercel.json`, `.env.example`, `CLAUDE.md` (update the project notes: Mongo, auth, no Drizzle).

**A is done when:** every §3.3 signature exists and is tested; all actions and routes work end-to-end; `npm test` and `npm run typecheck` pass. To keep typecheck green, old pages and features that import removed modules may be **stubbed by A with a minimal placeholder** (for example a page returning "Coming back soon"). B and C then replace them.

**Shared contracts B and C rely on** (read-only after A):

- the types in `src/contracts/*`;
- `MatchState`, `applyEvent`, `applyEvents`, `liveView`, `matchOutcome` and `sideLabel` from `src/domain/match-engine.ts`;
- `newClientId` (`src/lib/ids.ts`);
- the action names and signatures in §3.4, with `ActionResult`;
- the route URLs and response shapes in §5–§6;
- `requireAdminPage(path)` and `getSession()` from `src/server/auth.ts`;
- the loaders in `src/server/public/loaders.ts` (Server Components only);
- the admin-side services (`listTeams`, `listPlayers`, `getTournament`, `listMatches`, `listUsers`, `listInvites`, `checkInvite`, `getRuntimeSettings`) for Server Component pages.

### Phase B: admin UI (parallel with C)

**B owns these files:**

- **Pages:**
  - `src/app/admin/**` except `src/app/admin/matches/[id]/score/**`. That includes `admin/layout.tsx`, `admin/page.tsx`, `teams`, `tournaments`, `matches/new`, `users`, `account` and `settings`.
  - `src/app/login/**`, `src/app/invite/**`.
  - Delete `src/app/settings/**`, `src/app/tournaments/new/**`, `src/app/matches/new/**`.
- **Features:** `src/features/admin/**` (new), `src/features/teams/**`, `src/features/players/player-editor.tsx` and `quick-add.tsx`, `src/features/tournaments/new-tournament-wizard.tsx`, `src/features/settings/**`. Delete `src/features/tournaments/draw-board.tsx`.

B builds:

- **Login** form, with a clear error and the lockout message.
- **Invite accept** page.
- **Admin home:** live and upcoming matches, each with a "Score" button linking to `/admin/matches/[id]/score`, plus "Add match".
- **Teams and players editor:**
  - add team; paste a list of names; captain and keeper toggles;
  - a "Move from <team>" confirm when a player is already in another team;
  - reorder; remove.
- **Tournaments:**
  - create (name, rules steppers, teams picker, groups);
  - fixtures manager: "Add match" sheet with stage presets Group A/B…, Quarter Final, Semi Final, Final and free text → `round` (Group 1, QF 2, SF 3, Final 4, else a "Column" stepper);
  - side pickers: Team, Winner of Match N, Loser of Match N, To be decided;
  - "Create all group matches" per group;
  - edit and delete scheduled fixtures;
  - a slot warnings banner;
  - a points table preview, so admins can pick qualifiers by hand.
- **Friendly** creation.
- **Users:** list; invite link with Copy and WhatsApp; create user with a temporary password; super-only reset and remove.
- **Account:** change password; the first-login flow.
- **Settings:** "Live updates: Normal / Saver" and "Download backup".

B uses only Server Actions from `src/server/actions/*` and services and loaders in Server Components. B may import `usePoll` and `src/features/bracket/bracket-view.tsx` (C's files) **read-only**, for example to preview the bracket in the fixtures manager.

### Phase C: scorer, guest live views and bracket (parallel with B)

**C owns these files:**

- **Scorer page:** `src/app/admin/matches/[id]/score/**`. Its `page.tsx` calls `requireAdminPage`, loads `getScorerMatch`, and renders the scorer.
- **Guest pages:** `src/app/page.tsx`, `src/app/tournaments/page.tsx`, `src/app/tournaments/[id]/**`, `src/app/matches/page.tsx`, `src/app/matches/[id]/**`, `src/app/teams/page.tsx`, `src/app/teams/[id]/**`, `src/app/players/page.tsx`, `src/app/players/[id]/**`, `src/app/stats/**`.
- **Features:**
  - `src/features/scoring/**` (new: `outbox.ts` with tests, `scorer.tsx`, setup/toss/XI screen, ball pad, wicket sheet, crease pickers, innings break, finish/tie/walkover/abandon, player of the match, status chip).
  - `src/features/matches/**` (adapt `scorecard.tsx` and `match-page.tsx` to `PublicMatch`; retire the old `live-scoring.tsx`, `match-setup.tsx` and `new-match-form.tsx` once replaced).
  - `src/features/bracket/**` (new: `derive.ts` with tests, `bracket-view.tsx`, `match-node.tsx`).
  - `src/features/public/**` (new guest components), `src/features/home/**`, `src/features/stats/**`, `src/features/tournaments/tournament-view.tsx`, `src/features/players/player-profile.tsx` and `players-view.tsx`.
- **Hook:** `src/lib/use-poll.ts`.

C builds:

- **Scorer:**
  - optimistic, using `useOutbox`;
  - big tap targets: 0 1 2 3 4 6, Wide, No-ball, Bye, Leg-bye, Wicket, Undo last ball;
  - the "Saved / Saving… / Offline – N waiting / Scored on another phone" chip;
  - over-end bowler picker with blocked reasons;
  - "Add player" for substitutes and guests;
  - reduced overs and target override;
  - innings break;
  - result, tie decision, walkover, abandon;
  - player of the match.
- **Guest views:** live list, match live and scorecard, tournament tabs (Matches, Bracket, Table, Stats), teams, players, leaderboards. All are Server Component first paint plus `usePoll`.
- **Read-only React Flow bracket.**

### Rules that keep B and C conflict-free

- **Shared files are A's.** B and C never edit `src/components/**`, `src/contracts/**`, `src/domain/**`, `src/server/**`, `src/db/**`, `src/app/layout.tsx`, `src/app/api/**`, `package.json` or config files. Any change there goes to the orchestrator, who batches it to A.
- **New shared UI goes in the developer's own folder** (`src/features/admin/ui/*` or `src/features/public/ui/*`), not in `src/components`.
- **Cross-imports between B and C are read-only and one-directional:** B may import `src/features/bracket/bracket-view.tsx` and `src/lib/use-poll.ts`; C imports nothing from B.
- **Links between areas are plain URLs** (§3.6). The guest match page shows a "Score this match" link to `/admin/matches/[id]/score` only when the layout says `isAdmin`.

---

## 11. Sources

- [m0]: MongoDB, *Atlas Free Cluster Limits*: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/
- [m0cmd]: MongoDB, *Unsupported Commands in Free and Flex clusters*: https://www.mongodb.com/docs/atlas/unsupported-commands/
- [vmongo]: Vercel, *MongoDB Atlas is now available on the Vercel Marketplace* (sample with `attachDatabasePool`, `maxIdleTimeMS: 5000`): https://vercel.com/blog/mongodb-atlas-is-now-available-on-the-vercel-marketplace
- [vpool]: Vercel KB, *Connection pooling with Vercel Functions*: https://vercel.com/kb/guide/connection-pooling-with-functions (see also https://vercel.com/kb/guide/efficiently-manage-database-connection-pools-with-fluid-compute and https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package)
- [vcch]: Vercel, *Cache-Control headers* (`s-maxage`, `stale-while-revalidate`, `stale-if-error`, precedence of `Vercel-CDN-Cache-Control` > `CDN-Cache-Control` > `Cache-Control`, `s-maxage` stripped for the client, function headers override config): https://vercel.com/docs/caching/cache-control-headers
- [vcdn]: Vercel, *CDN Cache* (cacheable criteria: GET/HEAD, no `Authorization`, no `set-cookie`, no `Vary: Cookie`; the cache is segmented by region; available on all plans): https://vercel.com/docs/caching/cdn-cache
- [vreg]: Vercel, *Configuring regions for Vercel Functions* (`regions` in `vercel.json`, Hobby = single region, default `iad1`): https://vercel.com/docs/functions/configuring-functions/region and the region list https://vercel.com/docs/regions (`bom1` = Mumbai)
- Next.js 16.4 bundled docs: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` (middleware renamed to proxy, Node runtime default), `…/middleware.md` (deprecated), `…/04-functions/cookies.md` (async; set/delete only in Server Functions and Route Handlers), `…/03-file-conventions/route.md` (params is a Promise; `RouteContext`), `01-app/01-getting-started/15-route-handlers.md` (GET handlers not cached by default), `01-app/02-guides/authentication.md` (re-verify in every Server Action and Route Handler).

[m0]: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/
[m0cmd]: https://www.mongodb.com/docs/atlas/unsupported-commands/
[vmongo]: https://vercel.com/blog/mongodb-atlas-is-now-available-on-the-vercel-marketplace
[vpool]: https://vercel.com/kb/guide/connection-pooling-with-functions
[vcch]: https://vercel.com/docs/caching/cache-control-headers
[vcdn]: https://vercel.com/docs/caching/cdn-cache
[vreg]: https://vercel.com/docs/functions/configuring-functions/region
