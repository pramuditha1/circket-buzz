@AGENTS.md

# SR Cricket: project notes

- Next.js 16 server app on Vercel (`vercel.json` → region `bom1`, next to MongoDB Atlas M0 in Mumbai). Read `node_modules/next/dist/docs/` before writing Next code (`proxy.ts` not middleware, async `cookies()`, route `params` are Promises).
- Specs: `docs/v2/00-BRIEF.md`, `01-PRODUCT.md`, `02-BUSINESS-RULES.md` (rule ids R-…), `03-ARCHITECTURE.md` (structure and contracts win there).
- **Database: MongoDB only** (official `mongodb` driver). No Postgres/Drizzle/Prisma/Supabase. `src/db/mongo.ts` (one cached client, `attachDatabasePool`), `collections.ts`, `indexes.ts`, `types.ts` (doc shapes; all `_id`s are uuid strings). A match is ONE document with embedded innings and balls.
- **Dev and prod share ONE Atlas database** (`.env.local`). Never run scripts that wipe data; never load `.env.local` in tests; never print `MONGODB_URI`.
- Scripts: `npm run db:auto` (runs before `next build`: ensure indexes + create the super admin from `SUPER_ADMIN_*` if missing; never overwrites a password; non-strict) and `npm run db:seed` (manual, idempotent insert-if-missing by `seedKey`; `--force` adds anything missing). Both load `.env.local` then `.env` without overriding variables already set, and print only the DB host + name.
- `src/domain/` is pure TypeScript (no React, no DB). `match-engine.ts` is the scoring reducer used by the scorer's phone (optimistic) and by the server (validation).
- Contracts for the UI: `src/contracts/*` (views use `id`, ISO strings). Admin writes are Server Actions in `src/server/actions/*` returning `ActionResult`; scoring writes go to `POST /api/admin/match/[id]/events` (idempotent event ids, `seq === version`, 409 on conflict). Guests poll `/api/public/*` (CDN-cached, version-probe cache in `src/server/public/cache.ts`); guest Server Components call `src/server/public/loaders.ts` directly.
- **Auth:** `bcryptjs` + `jose` JWT in the httpOnly cookie `sr_session`. Every admin Server Action (`adminAction`), admin route handler (`adminRoute`) and admin page (`requireAdminPage`) checks the session itself; `src/proxy.ts` is only a convenience redirect. Guest routes never read cookies.
- Tests: `npm test` uses `mongodb-memory-server` only (three locks: vitest never loads `.env.local`; `src/test/db.ts` checks the 127.0.0.1 URI; `src/db/mongo.ts` refuses other URIs under VITEST). `npm run typecheck`, `npx eslint src scripts`.
- UX rule: tap, don't type. Pickers, swatches, steppers and toggles over form fields; 48px+ targets; icon plus text for every state. Plain words, no jargon.
- Client code must not import server code at runtime (only `import type` from `@/server/...`, plus Server Actions from `@/server/actions/*`).
