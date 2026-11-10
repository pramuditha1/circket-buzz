# Development Plan: Crease

Each phase is implemented, tested (unit tests, build, and a manual run), committed, and then reviewed before the next phase starts.

| Phase | Scope | Status |
|---|---|---|
| **0. Discovery** | Product/BA analysis, market research, architecture, this plan | ✅ Done |
| **1. Foundation + Registration** | Design system and app shell, player pool, teams with squad builder, backup/restore (JSON). Browser-storage version, later replaced by Phase 1b | ✅ Done |
| **1b. PostgreSQL + Classification** | Local PostgreSQL via Drizzle ORM (migrations, seed, export/import), team category and age group, player gender and date of birth, eligibility checks | ✅ Done |
| **2. Tournaments + Draw** | Tournament wizard (format tiles, rule steppers, team picker), draw engine (round robin, knockout with byes, groups → KO), animated draw reveal, fixtures view, quick match | ✅ Done |
| **3. Live Scoring** | Scoring engine (domain + tests), toss animation, playing XI, openers, scoring pad, extras and dismissal sheets, bowler/batter pickers, undo, innings break, result | ✅ Done |
| **4. Scorecards + Table** | Full scorecard (batting, bowling, extras, FoW), match summary, points table with NRR, knockout progression | ✅ Done |
| **5. Stats + Leaderboards** | Tournament and overall leaderboards (runs, HS, wickets, BBI, best fielder, SR, economy), player profiles | ✅ Done (CSV export and charts deferred) |
| **6. Cloud + Polish + Deploy** | Move to a cloud Postgres, Vercel deployment, backup reminders, CSV export, worm/Manhattan charts, accessibility pass | ⬜ Next |

---

## Phase 1: Detail

**Deliverables**
- `next.config.ts`: `output: 'export'`, unoptimised images.
- Design tokens (light/dark), app shell with a side rail on desktop and bottom tabs on mobile.
- UI primitives: Button, IconButton, Dialog, Sheet, Tabs, Stepper, Segmented toggle, Tooltip, EmptyState.
- Shared widgets: `TeamBadge`, `PlayerAvatar`, `ColorSwatchPicker`, `BadgeIconPicker`, `RolePicker`, and custom cricket icons.
- `domain/types.ts` for **all** entities, so the schema is final from day one.
- `data/db.ts`: Dexie v1 schema for all tables.
- Repositories: players and teams (create, update, archive, squad add/remove, captain/keeper).
- **Players page**: avatar card grid, quick-add bar (name and Enter), role tap-cycle, bulk paste, search, edit sheet.
- **Teams page**: badge grid. The team editor offers a colour and icon picker, auto short code, and a squad builder (tap pool players, inline create, star captain, glove keeper).
- **Settings page**: backup (download JSON), restore (preview, then replace or merge), storage persistence status, theme, reset all data.
- Tests: backup round-trip, merge rules, and repository behaviour (fake-indexeddb).

**Definition of done:** `npm run lint`, `npm test` and `npm run build` (static export) are all green. A manual smoke test of the J1 and J5 journeys passes.

### Phase 1: Delivered (2026-11-10)

| Area | Where |
|---|---|
| Static export config (`output: 'export'`, `trailingSlash`) | `next.config.ts` |
| Domain types for all entities, defaults, short-code/initials helpers | `src/domain/types.ts`, `src/domain/defaults.ts` |
| Dexie v1 schema (all 7 tables) | `src/data/db.ts` |
| Player and team repositories (archive-instead-of-delete when used in matches) | `src/data/repositories/*` |
| Backup: export, validate (zod), migrate hook, replace/merge restore | `src/data/backup.ts` |
| Live-query hooks | `src/data/hooks.ts` |
| Design tokens (light/dark, no-flash theme script), Radix-based primitives | `src/app/globals.css`, `src/components/ui/*`, `src/components/theme.tsx` |
| Custom cricket icons (bat, ball, stumps, all-rounder, gloves) | `src/components/cricket-icons.tsx` |
| Pages: Home, Players, Teams, Team editor (`/teams/edit?id=`), Settings, and placeholders for Tournaments and Stats | `src/app/*`, `src/features/*` |

**Verification**
- Vitest: 12 tests (repositories, name parsing, short codes, backup round-trip, merge rules, bad-file rejection).
- `npm run lint`, `tsc` and `npm run build` are clean. All routes are prerendered static.
- Browser smoke test (headless Chrome against the static `out/` build):
  - Create a team from the home CTA, pick a colour and badge, quick-add players with Enter, paste a list, toggle captain and keeper.
  - Create a second team and add a player from the pool. Cycle a role and edit a player.
  - Download a backup, delete all data, restore with replace, and get identical counts back. A bad file is rejected.
  - Mobile (390 px) with no horizontal overflow, and dark mode. No console errors.

**Known gaps / carried forward**
- Backup reminder banner (time or matches since the last backup) arrives with scoring (Phase 3/6), when matches exist.
- Players can be in several teams at once. A tournament will warn about shared players (Phase 2).

### Phases 1b to 5: Delivered (2026-11-10)

| Area | Where |
|---|---|
| Schema, migrations, DB client | `src/db/schema.ts`, `drizzle/`, `src/db/index.ts` |
| Classification and eligibility | `src/domain/classification.ts`, team and player editors, tournament Teams tab |
| Draw engine (round robin by circle method, knockout with seeded byes, snake-seeded groups then cross-over knockout) | `src/domain/draw.ts` |
| Scoring engine (extras, strike rotation, free hit, dismissals, over and bowler rules, results, undo) | `src/domain/scoring.ts`, `src/server/services/matches.ts` |
| Stats, leaderboards, points table with NRR | `src/domain/stats.ts`, `src/server/services/stats.ts` |
| Tournament wizard, animated draw, bracket, tables | `src/features/tournaments/*` |
| Toss and playing XI, live scoring pad, scorecard, result and tie-break | `src/features/matches/*` |
| Leaderboards and player profile | `src/features/stats/*`, `src/features/players/player-profile.tsx` |
| Backup, restore, DB info, cloud-migration guide | `src/server/services/backup.ts`, `src/features/settings/*`, `scripts/*` |

**Verification**
- Vitest: 31 tests. 19 are pure-domain (rules, draw, classification, stats). 12 are integration tests against a real Postgres: full knockout match scored ball by ball, undo reopening a match and clearing the next-round slot, league table update, backup round trip, and import of the old browser-format backup.
- `npm run lint`, `tsc` and `npm run build` are clean.
- Browser end-to-end (headless Chrome against a production build and a throwaway database): create a Women's Open team, eligibility flag, wizard, knockout draw reveal, toss, XI, score a full match with a wicket and a wide, chase and win, standings, stats, player profile, undo and re-score, backup download, 390 px layouts with no horizontal overflow, no console errors.
- Export, fresh database, migrate, import round trip gives identical row counts (the local to cloud path).

**Rule added after review: one team per player.** Unique constraint on `team_players.player_id` (migration `0001_one_team_per_player`, tested on data that already had duplicates), friendly service error, pool shows only unassigned players, "No team" filter on the Players page, backup import handling, and 4 more tests (35 total).

**Known gaps / next**
- Cloud deployment (Phase 6) needs a cloud Postgres connection string.
- No authentication (single user by design): anyone who can reach the deployed URL can edit. Add a simple password gate before sharing a public URL.
- CSV export, worm/Manhattan charts, super over scoring (tie-break winner is recorded manually), DLS.
