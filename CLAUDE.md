@AGENTS.md

# Crease: project notes

- Next.js server app (no static export). Pages are Server Components that call `src/server/services/*`; writes go through Server Actions in `src/server/actions.ts` (zod-validated, return `{ok,error}`). Every page is dynamic because it reads PostgreSQL.
- Database: PostgreSQL via Drizzle (`src/db/schema.ts`). Change schema → `npm run db:generate` → `npm run db:migrate`. Config in `.env.local` (`DATABASE_URL`, `TEST_DATABASE_URL`). Never commit `.env.local`.
- `src/domain/` is pure TypeScript (no React, no DB): draw, scoring, stats, classification. All cricket rules live there and are unit-tested.
- Scoring is event-sourced: `balls` rows are the truth; totals, tables and leaderboards are derived.
- Teams have `category` + `ageGroup`; divisions are one classification each, and the draw is per division.
- Tests: `npm test`. Integration tests use `TEST_DATABASE_URL` (the helper refuses non-"test" database names) and are wiped between tests.
- UX rule: tap, don't type. Pickers, swatches, steppers and toggles over form fields; 48px+ targets; icon plus text for every state.
- Client code must not import server code at runtime (only `import type` from `@/server/...`).
- Docs live in `docs/01..04`; update the plan's status at the end of each phase.
