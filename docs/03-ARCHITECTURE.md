# Solution Architecture: Crease

| | |
|---|---|
| **Date** | 2026-11-10 (v2: revised from browser-only storage to PostgreSQL) |
| **Constraints** | Next.js · free-tier hosting · single user · local first, then cloud |

> **Revision note.** v1 of this document stored everything in the browser (IndexedDB) with a static export.
> After the first review the requirement changed: use a **local PostgreSQL through an ORM**, and later migrate
> the tables and data to a **cloud database**. The architecture below reflects that. The pure domain layer
> (draw, scoring, stats) did not change, which is why the switch was cheap.

---

## 1. Architecture in One Picture

```mermaid
flowchart LR
  subgraph Browser
    UI["React client components<br/>(tap-first UI, pads, sheets)"]
  end
  subgraph Server["Next.js server (App Router)"]
    Pages["Server Components<br/>(pages read data)"]
    Actions["Server Actions<br/>(validate with zod, return {ok,error})"]
    Services["Services<br/>players · teams · tournaments · matches · stats · backup"]
    Domain["Domain (pure TS)<br/>scoring · draw · stats · classification"]
    ORM["Drizzle ORM"]
  end
  PG[("PostgreSQL<br/>local → cloud")]
  UI -->|call| Actions --> Services
  Pages --> Services
  Services --> Domain
  Services --> ORM --> PG
  Actions -. "refresh()" .-> UI
```

- **Reads** happen in Server Components (`src/app/**/page.tsx`), which call services and pass plain data to client components.
- **Writes** go through Server Actions (`src/server/actions.ts`). Each validates input with zod, calls a service, and returns `{ ok, data }` or `{ ok: false, error }` so messages survive production error redaction.
- **Services** hold the business rules and run multi-step changes in **transactions**.
- **Domain** is pure TypeScript with no framework or database imports, unit-tested in isolation.
- **The database is the only state.** To move to the cloud, point `DATABASE_URL` elsewhere.

---

## 2. Technology Choices

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16.4 (App Router), React 19.3, TypeScript | Preferred stack; deploys to Vercel as serverless functions |
| Database | **PostgreSQL** (local Homebrew 16 → Neon / Supabase / Vercel Postgres) | Requested. Same engine locally and in the cloud means no behaviour surprises |
| ORM | **Drizzle ORM** + `drizzle-kit` + `pg` | SQL-first migrations that are plain `.sql` files, fully typed queries, light on serverless cold starts |
| Validation | zod | Input checks in Server Actions and backup import |
| Styling / UI | Tailwind v4, Radix primitives, lucide icons, custom cricket icons | Accessible, tap-first, light/dark |
| Tests | Vitest (unit) and Vitest + a real `crease_test` Postgres (integration) | Rules are tested against the real database, not mocks |

### Why Drizzle rather than Prisma
Prisma 7 is a good ORM but needs a generated client and, for serverless, a driver adapter. Drizzle keeps the
schema in one TypeScript file, generates readable SQL migrations, and its `pg` pool works unchanged on Neon and
Supabase. Both would work; Drizzle is the lighter path for a project meant to move between databases.

---

## 3. Code Structure

```
src/
├── app/                     # Routes: thin server pages + one API route (/api/backup)
│   ├── tournaments/ matches/ teams/ players/ stats/ settings/
├── components/              # Shared UI: ui/ primitives, pickers, badges, cards, app shell
├── features/                # Client UI per feature (wizard, live scoring, scorecard, leaderboards…)
├── server/
│   ├── actions.ts           # "use server": the only write entry point
│   └── services/            # Business logic + DB access (players, teams, tournaments, matches, stats, backup…)
├── db/
│   ├── schema.ts            # Drizzle tables (single source of truth)
│   └── index.ts             # pg Pool + drizzle instance
├── domain/                  # PURE: types, classification, draw, scoring, stats (+ tests)
└── lib/                     # palette, icons keys, utils, client action helper
drizzle/                     # generated SQL migrations (run unchanged on any Postgres)
scripts/                     # db:seed, db:export, db:import
```

---

## 4. Data Model (PostgreSQL)

```mermaid
erDiagram
  players ||--o{ team_players : "in squad"
  teams ||--o{ team_players : "has"
  tournaments ||--o{ divisions : "has"
  divisions ||--o{ division_teams : "includes"
  teams ||--o{ division_teams : "plays in"
  divisions ||--o{ matches : "fixtures"
  matches ||--|{ innings : "1-2"
  innings ||--o{ balls : "deliveries"
```

| Table | Highlights |
|---|---|
| `players` | `gender`, `date_of_birth` (for eligibility), role, batting hand, bowling style, `archived` |
| `teams` | **`category`** (`male`/`female`/`open`) and **`age_group`** (`u11`…`u19`, `open`, `o40`), colour, icon, captain, keeper |
| `team_players` | Squad membership with order. **Unique on `player_id`: a player belongs to at most one team** (migration `0001` cleans up older duplicates, keeping the earliest) |
| `tournaments` | Default rules and points as JSON, `age_cutoff_date` |
| `divisions` | One draw. By default a tournament has one division holding every team ("All teams"); optionally one per classification, e.g. "U15 Girls". Holds the derived format, the draw board (`draw_canvas`) and status |
| `division_teams` | Teams in a division, seed, group name |
| `matches` | Stage, round, teams or the *source* of each slot ("winner of semi-final 1"), rules snapshot, toss, playing XI, status, result |
| `innings` | Target, status, crease state (striker, non-striker, bowler) |
| `balls` | **One row per delivery**: bat runs, each extra type, wicket kind, who was out, fielder, free-hit flag. Unique on `(innings_id, seq)` |
| `app_meta` | Key/value settings |

Design decisions:
- **Event-sourced scoring.** Totals are never stored; scorecards, tables, NRR and leaderboards are derived from `balls`. Undo deletes the last row and restores the crease.
- **One draw for all teams by default.** The wizard puts every team in one division and the user pairs them by hand. "A draw per age group" is still available, and a split tournament can be combined into one (`combineDivisions`) until a match starts. Eligibility is always checked against each team's own classification.
- **One team per player** is a database constraint, checked again in `addToSquad` (friendly error) and in backup import (v1 files keep the first team; v2 files with duplicates are rejected; merge never moves a player).
- **Archive instead of delete** for players and teams that appear in matches, so historical stats stay correct.
- **UUID primary keys** (`gen_random_uuid()`), so rows can be exported and imported between databases without id clashes.
- **Rules snapshot on each match**, so editing a tournament later never rewrites history.

---

## 5. Key Flows

**Scoring a ball** (`recordBall`, one transaction): lock the match row → load innings and balls → validate (impossible combinations, free-hit and wide dismissal rules, bowler set) → insert the ball → derive the new innings state → update the crease (strike rotation, dismissed batter's end left empty, over change clears the bowler) → close the innings and, if it was the second, compute the result, update the match and **fill knockout slots** (`progressDivision`).

**Draw** (manual, one board). The draw board (`features/tournaments/draw-board.tsx`) shows every team, the matches they are paired into, and the rounds the winners move on to; after publishing, the same board shows live results. The board is stored as JSON in `divisions.draw_canvas` (team, group and match boxes, plus links).
- `domain/draw-board.ts` (pure): tap-first edits (pair two teams, give a bye, fill/empty a slot, next round), auto-layout in columns (right-aligned by rounds to go, never left of a feeder) and automatic stage names (final, semi-final, quarter-final once the draw has a single last match). A **bye** is a team placed straight into a match after column 0.
- `domain/draw-canvas.ts` (pure): the canvas model, connection rules, validation and compiling to fixtures.
- `saveDrawDraft`: autosaves the canvas of a draft division (no fixtures).
- `publishDraw` (one transaction): lock the division → refuse if any match has started → normalise the board and re-validate with `compileDraw` → replace the division's matches (match boxes keep their ids as match ids) → record group membership → store the derived format, group count and qualifiers → status `drawn`.
- `clearDraw` (unpublish): removes the fixtures and keeps the canvas as a draft.
- `domain/draw-sketch.ts` builds canvases in code for the seed script and tests.

**Knockout progression:** each knockout fixture stores where its teams come from. When a match completes (or group tables finish) the next slots are filled. Undoing the deciding ball reopens the match and clears the slots it had filled.

---

## 6. Local Development and Moving to the Cloud

```bash
# one-off
createdb crease && createdb crease_test        # local databases
cp .env.example .env.local                     # DATABASE_URL, TEST_DATABASE_URL
npm run db:migrate                             # create tables
npm run db:seed                                # optional demo data (empty DB only)
npm run dev                                    # http://localhost:3000
```

| Command | Purpose |
|---|---|
| `npm run db:generate` | After editing `src/db/schema.ts`, write a new SQL migration |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run db:studio` | Browse the data in Drizzle Studio |
| `npm run db:export [-- file]` | Dump everything to one JSON file |
| `npm run db:import -- file [--merge]` | Load a JSON file (default replaces all) |
| `npm test` | Domain unit tests + integration tests against `crease_test` |

**Migrating to a cloud database** (Neon, Supabase, Vercel Postgres, …):
1. Create the cloud database and copy its connection string (include `?sslmode=require`).
2. `DATABASE_URL=<cloud> npm run db:migrate` creates the identical tables.
3. Move the data: `npm run db:export` against local, then `DATABASE_URL=<cloud> npm run db:import -- file.json`
   (or use Settings → Download backup, then Restore on the cloud-connected app).
4. Set `DATABASE_URL` in the Vercel project settings and deploy.

The migration path (export → fresh database → migrate → import → identical row counts) is verified.

**Serverless note.** Each function instance keeps a small pool (`DATABASE_POOL_MAX`, default 5). On Neon/Supabase use the pooled connection string to avoid exhausting connections.

---

## 7. Backup and Restore

One JSON file (`schemaVersion: 2`) holds all tables. Restore validates the file first, then either **replaces** everything or **merges** (new rows added; where a row exists, the newer `updated_at` wins). Files from the earlier browser-only build (`schemaVersion: 1`) are converted on import. Export reads inside a single repeatable-read transaction so the file is consistent.

---

## 8. Architecture Decision Records

| # | Decision | Alternatives | Rationale |
|---|---|---|---|
| ADR-1 | Next.js server mode, Server Components + Server Actions | Static export + client DB | A real database needs a server; actions keep writes validated and transactional |
| ADR-2 | PostgreSQL local → cloud | IndexedDB, SQLite | Requested; identical engine locally and in the cloud |
| ADR-3 | Drizzle ORM with SQL migrations | Prisma | Plain SQL migrations, one schema file, lighter in serverless |
| ADR-4 | Event-sourced `balls` | Stored totals | Exact undo, no drift, all stats derivable |
| ADR-5 | One board for all teams by default, divisions by classification optional | Always split by classification | The organiser decides who plays whom; eligibility warnings still use each team's classification |
| ADR-6 | Domain layer is pure | Logic in services/UI | Cricket rules are unit-tested without a database |
| ADR-7 | Integration tests on a real Postgres | Mocking the ORM | Transactions, locks and constraints are what matter |
| ADR-8 | Actions return `{ok,error}` | Throwing | Friendly messages survive production error redaction |
