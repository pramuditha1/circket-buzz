# Solution Architecture: Crease

| | |
|---|---|
| **Date** | 2026-11-10 |
| **Constraints** | Next.js and free Vercel hosting · **no database server** · IndexedDB plus export · single user |

---

## 1. Architecture in One Picture

```mermaid
flowchart LR
  subgraph Browser["Browser (phone / tablet / laptop)"]
    UI["Next.js App Router pages<br/>(client components)"]
    Hooks["React hooks<br/>useLiveQuery (Dexie)"]
    Domain["Domain layer (pure TS)<br/>scoring engine · draw · stats · NRR"]
    Repo["Data layer<br/>repositories · backup · migrations"]
    IDB[("IndexedDB<br/>'crease' database")]
    File[["Backup file<br/>.json / .csv"]]
    UI --> Hooks --> Repo --> IDB
    UI --> Domain
    Repo --> Domain
    Repo <-->|export / import| File
  end
  Vercel["Vercel (static hosting, free)<br/>HTML / JS / CSS only"] -->|first load, then cached| UI
```

- **Vercel serves static files only.** There are no API routes, no server functions and no database.
- After the first load, everything runs in the browser. The app works offline, and the PWA cache (Phase 6) makes this survive restarts.
- **IndexedDB is the system of record**, and the **backup file is the portability and durability layer.**

---

## 2. Technology Choices

| Concern | Choice | Why |
|---|---|---|
| Framework | **Next.js 16.4 (App Router) + React 19.3 + TypeScript** | Your preference. File-based routing. Free Vercel deploys |
| Rendering | **Static export** (`output: 'export'`) | No server needed. Hostable anywhere. Offline-friendly |
| Styling | **Tailwind CSS v4** | Fast, consistent design tokens. Dark mode |
| UI primitives | **Radix UI** (`radix-ui`) wrapped in our own Tailwind components (shadcn-style) | Accessible: keyboard, focus, ARIA. Headless, so we own the look |
| Icons | **lucide-react** + custom cricket SVGs (bat, ball, stumps, gloves) | Consistent stroke icons. Cricket-specific meaning |
| Local DB | **Dexie 4** over IndexedDB + `dexie-react-hooks` | Typed tables, indexes, transactions, schema versioning, and *live queries* so the UI auto-refreshes when data changes |
| Validation | **zod** | Validates imported backup files |
| Toasts | **sonner** | Lightweight, accessible notifications ("Saved", "Undo") |
| Charts (Phase 5) | **Recharts** | Worm and Manhattan charts |
| Tests | **Vitest** (+ `fake-indexeddb`) | Fast unit tests for the domain and data layers |

### 2.1 Why not localStorage, SQLite-WASM, or a hosted DB?
| Option | Verdict |
|---|---|
| `localStorage` | ❌ About 5 MB cap, synchronous, strings only. A season of ball-by-ball data outgrows it |
| Raw IndexedDB API | ❌ Verbose, callback-heavy, and no reactive queries |
| **Dexie (IndexedDB)** | ✅ Mature, small (~30 KB gz), live queries, versioned migrations |
| SQLite WASM + OPFS | ◐ Powerful SQL, but heavier and with Safari quirks. Overkill for this volume |
| RxDB / PouchDB | ◐ Built for sync, which is not needed for single-user |
| Supabase / Firebase | ❌ Explicitly not wanted (no DB server). Adds accounts and network dependence |

**Data volume estimate:** one T20 match is about 260 balls × ~250 bytes ≈ 65 KB. A 50-match season is about 3–4 MB. This is trivial for IndexedDB.

---

## 3. Layered Code Structure

```
src/
├── app/                      # Routes only: thin pages composing feature components
│   ├── layout.tsx            # App shell (nav rail / bottom tabs), theme, toaster
│   ├── page.tsx              # Home dashboard
│   ├── players/              # Player pool
│   ├── teams/                # Teams grid + /teams/edit?id=
│   ├── tournaments/          # List, /new wizard, /view?id=
│   ├── match/                # /match?id=  toss → XI → live scoring → scorecard
│   ├── stats/                # Global leaderboards
│   └── settings/             # Backup / restore / theme / reset
├── components/
│   ├── ui/                   # Primitives: Button, Dialog, Sheet, Tabs, Stepper, Toggle…
│   └── …                     # Shared widgets: TeamBadge, PlayerAvatar, ColorSwatchPicker,
│                             #   IconPicker, RolePicker, EmptyState, AppShell
├── features/                 # Feature-specific components and hooks
│   ├── players/  teams/  tournaments/  scoring/  stats/  backup/
├── domain/                   # PURE TypeScript: no React, no Dexie, 100% unit-testable
│   ├── types.ts              # Entity types (Player, Team, Tournament, Match, Innings, Ball)
│   ├── scoring/              # Ball rules, innings derivation, result calculation
│   ├── draw/                 # Round robin, knockout, groups
│   └── stats/                # Batting / bowling / fielding aggregates, NRR, points table
├── data/
│   ├── db.ts                 # Dexie schema + versions/migrations
│   ├── repositories/         # CRUD functions per entity (the only code that writes)
│   └── backup.ts             # Export / import (JSON), CSV builders
└── lib/                      # Small helpers: cn(), ids, formatting
```

**Rules:**
1. **The UI never does cricket math.** It calls `domain/*` functions.
2. **Only `data/repositories` write to the DB.** Pages read via `useLiveQuery`.
3. **`domain/` has no dependencies on the browser.** Every rule is covered by Vitest tests.

---

## 4. Data Model

All IDs are **UUIDs** (`crypto.randomUUID()`), so importing or merging a backup from another device never collides. Every record has `createdAt` and `updatedAt` (ISO strings), which are used for merge conflicts.

```mermaid
erDiagram
  PLAYER ||--o{ TEAM_SQUAD : "is in"
  TEAM ||--o{ TEAM_SQUAD : "has"
  TOURNAMENT ||--o{ MATCH : "schedules"
  TOURNAMENT }o--o{ TEAM : "includes (teamIds)"
  MATCH ||--|{ INNINGS : "has 1–2 (+super over)"
  INNINGS ||--o{ BALL : "is made of"
  BALL }o--|| PLAYER : "striker / bowler / fielder"
```

| Table (Dexie) | Key fields | Indexes |
|---|---|---|
| `players` | id, name, role (`batter`/`bowler`/`allrounder`/`keeper`), battingHand, bowlingStyle, jerseyNo, colour, archived | `id, name, archived` |
| `teams` | id, name, shortName, colour, icon, playerIds[], captainId, keeperId, archived | `id, name, archived` |
| `tournaments` | id, name, format (`league`/`knockout`/`groups`), rules (overs, playersPerSide, maxOversPerBowler, points, wideRuns, noBallRuns, freeHit, lastManStands), teamIds[], groups, status | `id, status, createdAt` |
| `matches` | id, tournamentId?, stage (`group`/`league`/`qf`/`sf`/`final`), round, order, teamAId, teamBId, toss, playingXI{teamId: playerIds[]}, status (`scheduled`/`live`/`completed`/`abandoned`), result, rulesSnapshot | `id, tournamentId, status, [tournamentId+round]` |
| `innings` | id, matchId, number, battingTeamId, bowlingTeamId, target?, status, **crease state** (strikerId, nonStrikerId, bowlerId) | `id, matchId, [matchId+number]` |
| `balls` | id, matchId, inningsId, seq, strikerId, nonStrikerId, bowlerId, batRuns, extras{wides, noBalls, byes, legByes, penalty}, wicket{kind, playerOutId, fielderId}?, freeHit | `id, matchId, inningsId, [inningsId+seq]` |
| `meta` | key, value | `key` (settings, lastBackupAt, counters) |

**Design decisions:**
- **Global player pool and global teams.** Teams and players are reused across tournaments, so *overall* stats aggregate naturally by `playerId`.
- **The match stores its own playing XI and a `rulesSnapshot`.** Editing a squad or a tournament's rules later never rewrites history.
- **Knockout progression:** a match can hold `teamAFrom` / `teamBFrom` references (for example, "winner of match X"), which are filled when results arrive.

---

## 5. Scoring Engine (Event-Sourced)

The core decision: **store every delivery as an immutable `Ball` event. Never store totals.** Every number on screen is derived.

```
Ball events ──► deriveInnings(balls, rules) ──► { total, wickets, overs, batting card,
                                                   bowling card, extras, FoW, partnerships,
                                                   this over, CRR, RRR, isComplete }
Innings × 2 ──► deriveResult(...)          ──► { winner, margin, type }
All matches ──► aggregateStats(...)        ──► leaderboards, profiles, points table, NRR
```

**Why event-sourcing?**
- **Undo is trivial and exact.** Delete the last ball and restore the crease state stored on it.
- **Stats can't drift.** Scorecards, leaderboards and NRR are all computed from the same events.
- **Corrections are possible.** Editing a past ball (for example, a mistaken dismissal type) re-derives everything.
- **Testable.** Feed an array of balls in, assert the scorecard out.

**Scoring flow (one tap):**
1. The UI builds a `BallInput` (for example, `{batRuns: 4}` or `{extras: {wides: 1}}`).
2. `domain/scoring.applyBall(state, input)` validates it and returns the new `Ball` plus the **next crease state**: strike rotation on odd runs, end-of-over swap, and flags such as `needsNewBatter`, `needsNewBowler`, and `inningsComplete`.
3. The repository writes the ball and the updated innings crease state in **one Dexie transaction**.
4. `useLiveQuery` re-renders the pad and scorecard.

**Performance:** deriving an innings of 300 balls is a single linear pass (under 1 ms). Season-wide stats over about 15k balls take tens of ms. They are memoised per match and invalidated when that match's balls change.

---

## 6. Data Durability and Portability (No Database Server)

| Layer | Mechanism |
|---|---|
| **Primary store** | IndexedDB (`crease` DB) via Dexie. Writes are transactional |
| **Eviction protection** | Call `navigator.storage.persist()` on first run. Show the persistence status in Settings. Recommend "Install app / Add to Home Screen" (installed PWAs are exempt from Safari's 7-day eviction) |
| **Backup (full)** | One tap downloads `crease-backup-YYYY-MM-DD.json` (see format below) |
| **Restore** | Pick a file. It is validated (zod) and migrated to the current schema, and the user sees a preview (counts). Then **Replace all** (clear and load in one transaction) or **Merge** (upsert by id, newer `updatedAt` wins) |
| **Reminders** | A banner appears when more than 7 days have passed or 3 or more matches were completed since the last backup |
| **CSV export** | Scorecards, points table and leaderboards for sharing in Excel or Sheets |
| **Future (optional)** | File System Access API auto-save to a chosen file (Chromium). Optional cloud-drive sync |

**Backup file format** (versioned and self-describing):
```json
{
  "app": "crease",
  "schemaVersion": 1,
  "exportedAt": "2026-11-10T10:00:00.000Z",
  "counts": { "players": 88, "teams": 8, "tournaments": 1, "matches": 28, "innings": 56, "balls": 6720 },
  "data": { "players": [], "teams": [], "tournaments": [], "matches": [], "innings": [], "balls": [], "meta": [] }
}
```
- `schemaVersion` matches the Dexie version. Importing an older file runs the same upgrade functions as the DB migrations.
- The full JSON is human-readable and diff-able, so the user can keep it in Google Drive or OneDrive manually.

---

## 7. Routing (Static-Export Friendly)

Static export can't render dynamic segments like `/teams/[id]` for IDs that exist only in the browser. **Entity pages therefore use query parameters**, and each page that reads them is wrapped in `<Suspense>` as Next requires.

| Route | Purpose |
|---|---|
| `/` | Dashboard: resume live match, quick actions, recent results, top performers |
| `/players` | Player pool grid, quick add, bulk paste |
| `/players/profile?id=` | Player career stats |
| `/teams` | Team badges grid |
| `/teams/edit?id=` | Team designer + squad builder |
| `/tournaments` | Tournament cards |
| `/tournaments/new` | 4-step wizard |
| `/tournaments/view?id=` | Tabs: Fixtures · Table · Stats · Teams |
| `/match?id=` | State machine: toss → XI → openers → **live pad** → innings break → result/scorecard |
| `/stats` | Global leaderboards |
| `/settings` | Backup / restore, storage status, theme, reset |

Navigation: a bottom tab bar on phones (Home, Tournaments, Teams, Stats, More) and a side rail on tablet and desktop.

---

## 8. Architecture Decision Records (Summary)

| # | Decision | Alternatives | Rationale |
|---|---|---|---|
| ADR-1 | Static-export SPA on Vercel | SSR on Vercel functions | No server state exists, so static is free, faster, and offline-capable |
| ADR-2 | IndexedDB via Dexie | localStorage, SQLite-WASM, hosted DB | Capacity, transactions, live queries, migrations. No server |
| ADR-3 | Event-sourced balls | Stored running totals | Exact undo, no drift, testable, editable history |
| ADR-4 | Query-param entity routes | `[id]` dynamic routes | Required by static export |
| ADR-5 | Global player/team pool | Per-tournament copies | Cross-tournament overall stats |
| ADR-6 | UUID IDs + `updatedAt` | Auto-increment | Safe merge of backups across devices |
| ADR-7 | Radix primitives + Tailwind | MUI / Chakra | Accessible yet lightweight. Full control of the look |
| ADR-8 | Pure domain layer | Logic in components | Correctness of cricket rules via unit tests |

---

## 9. Deployment

1. Push the repo to GitHub, then import it in Vercel (framework: Next.js; it detects `output: 'export'`).
2. No environment variables and no secrets.
3. Every push creates a preview URL, and `main` deploys to the production URL.
4. The `out/` folder can also be hosted on Netlify, GitHub Pages, Cloudflare Pages, or opened from a local web server.

---

## 10. Testing Strategy

| Layer | Tooling | What |
|---|---|---|
| Domain | Vitest | Extras arithmetic, strike rotation, over completion, all-out rules, results, NRR, draws (byes, balance), stats definitions |
| Data | Vitest + fake-indexeddb | Repositories, backup round-trip (export → import → identical), merge rules, migrations |
| UI | Manual + (later) Playwright smoke | Golden journeys J1–J5 from the product analysis |
| Build | `next build` | Static export succeeds. Lint and types are clean |
