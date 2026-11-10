# Crease: Cricket Tournament Manager

Register teams (with age group and category such as Girls U15), draw fixtures, score matches ball by ball,
and track player stats. Next.js + PostgreSQL (Drizzle ORM), single user.

## Quick start

```bash
npm install
createdb crease && createdb crease_test      # local PostgreSQL databases
cp .env.example .env.local                   # then check DATABASE_URL
npm run db:migrate                           # create the tables
npm run db:seed                              # optional: demo tournament (empty database only)
npm run dev                                  # http://localhost:3000
```

## Scripts

| Command | What |
|---|---|
| `npm run dev` / `build` / `start` | Run, build, serve the production build |
| `npm test` | Domain unit tests and integration tests (uses `TEST_DATABASE_URL`, wiped between tests) |
| `npm run lint` / `typecheck` | Static checks |
| `npm run db:generate` | New SQL migration after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run db:studio` | Browse data in Drizzle Studio |
| `npm run db:seed` | Load demo data into an empty database |
| `npm run db:export [-- file]` | Dump the whole database to one JSON file |
| `npm run db:import -- file [--merge]` | Load a JSON file (replaces by default) |

## Moving to a cloud database

1. Create a Postgres (Neon, Supabase, Vercel Postgres) and copy the connection string (`?sslmode=require`).
2. `DATABASE_URL=<cloud> npm run db:migrate`
3. `npm run db:export` (local), then `DATABASE_URL=<cloud> npm run db:import -- file.json`
4. Set `DATABASE_URL` in Vercel and deploy.

## Docs

| Doc | What |
|---|---|
| [01 Product & BA analysis](docs/01-PRODUCT-ANALYSIS.md) | Problem, scope, journeys, cricket rules, classification rules |
| [02 Market research](docs/02-MARKET-RESEARCH.md) | Existing products and positioning |
| [03 Architecture](docs/03-ARCHITECTURE.md) | Stack, data model, flows, cloud migration, ADRs |
| [04 Development plan](docs/04-DEVELOPMENT-PLAN.md) | Phases, status and verification |
