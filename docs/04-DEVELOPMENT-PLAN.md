# Development Plan: Crease

Each phase is implemented, tested (unit tests, build, and a manual run), committed, and then reviewed before the next phase starts.

| Phase | Scope | Status |
|---|---|---|
| **0. Discovery** | Product/BA analysis, market research, architecture, this plan | ✅ Done |
| **1. Foundation + Registration** | Static-export setup, design system and app shell, Dexie schema (all tables), player pool, teams with squad builder, backup/restore (JSON), storage persistence | 🚧 In progress |
| **2. Tournaments + Draw** | Tournament wizard (format tiles, rule steppers, team picker), draw engine (round robin, knockout with byes, groups → KO), animated draw reveal, fixtures view, quick match | ⬜ |
| **3. Live Scoring** | Scoring engine (domain + tests), toss animation, playing XI, openers, scoring pad, extras and dismissal sheets, bowler/batter pickers, undo, innings break, result | ⬜ |
| **4. Scorecards + Table** | Full scorecard (batting, bowling, extras, FoW, partnerships), match summary, points table with NRR, knockout progression | ⬜ |
| **5. Stats + Leaderboards** | Tournament and overall leaderboards (runs, HS, wickets, BBI, best fielder, SR, economy), player profiles, CSV export, worm/Manhattan charts | ⬜ |
| **6. PWA + Polish + Deploy** | Manifest, service worker/offline cache, install prompt, backup reminders, accessibility pass, Vercel deployment | ⬜ |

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
