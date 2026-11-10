@AGENTS.md

# Crease: project notes

- Static-export SPA (`output: 'export'`). No server features: no server actions, route handlers, cookies, or `[id]` dynamic routes. Entity pages use `?id=` query params inside `<Suspense>`.
- Data lives in IndexedDB via Dexie (`src/data/db.ts`). Only `src/data/repositories/*` write to the DB. Pages read via `useLiveQuery`.
- `src/domain/` is pure TypeScript (no React/Dexie). All cricket math lives there and is unit-tested with Vitest.
- Scoring is event-sourced: `balls` are immutable events and every total is derived.
- UX rule: tap, don't type. Prefer pickers, swatches, steppers and toggles over form fields. Use touch targets of at least 48 px and an icon plus a text label for every state.
- Docs: `docs/01..04`. Update `docs/04-DEVELOPMENT-PLAN.md` status at the end of each phase.
- Commands: `npm run dev`, `npm test`, `npm run lint`, `npm run build`.
