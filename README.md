# SR Cricket

Live scores, tournaments and player stats for the SR (Subhash Rathnayake) family cricket leagues.
Anyone with the link can follow matches live; admins log in to manage teams and tournaments and to score ball by ball.

- **Guests** (no login): home with live matches, tournaments (Matches, Table with NRR, React Flow bracket, Stats), live match + scorecard, teams, players, leaderboards. Pages refresh by themselves every few seconds.
- **Admins** (username + password): teams and players (one team per player), tournaments with manual fixtures ("Winner of Match N" for later rounds), the scorer, admin invites, settings.
- **Scorer**: every tap updates the screen instantly and is saved in the background. With no signal, balls wait on the phone and are sent when the signal returns. If two phones score the same match, the second is told and nothing is counted twice.

Stack: Next.js 16 on Vercel (region `bom1`, Mumbai) + MongoDB Atlas (M0, Mumbai). See [docs/v2](docs/v2).

## Run locally

```bash
npm install
cp .env.example .env.local     # fill in MONGODB_URI, AUTH_SECRET, SUPER_ADMIN_PASSWORD
npm run db:auto                # indexes + main admin (only if missing)
npm run db:seed                # first time only: the 9 teams, 68 players, 3 tournaments from the posters
npm run dev                    # http://localhost:3000
```

> Local dev and production share one Atlas database. Anything you change locally is live.
> Tests never touch it (`npm test` uses an in-memory MongoDB).

## Deploy (Vercel, Git integration)

1. **Atlas → Network Access**: allow `0.0.0.0/0` (Vercel has no fixed IPs). The database user needs read/write on `MONGODB_DB`.
2. **Vercel → Add New Project →** import this GitHub repo (framework: Next.js, defaults are fine).
3. **Settings → Environment Variables** (Production and Preview):

   | Name | Value |
   |---|---|
   | `MONGODB_URI` | Atlas SRV connection string |
   | `MONGODB_DB` | `sr_cricket` |
   | `AUTH_SECRET` | a new random string: `openssl rand -base64 48` (changing it logs everyone out) |
   | `SUPER_ADMIN_USERNAME` | `admin` |
   | `SUPER_ADMIN_PASSWORD` | the main admin's password |
   | `PUBLIC_BASE_URL` | optional, e.g. `https://<project>.vercel.app` (used in invite links) |

4. Deploy. `npm run build` runs `db:auto` first (indexes + main admin; never deletes or overwrites anything) and then `next build`. Every push to `main` redeploys.
5. Open the site, log in at `/login`, and share the home page link on WhatsApp.

## Match day

- Admins: **Admin → Tournaments →** open a tournament → **Add match** (or **Create all group matches**). For later rounds pick **Winner of Match N**, or pick the teams from the points table.
- To score: **Admin** home → **Score**. Keep the page open until the chip at the top says **Saved**.
- Phone died? Log in on another phone and press **Score** on the same match; it continues from the last saved ball.
- Wrong ball? **Undo last ball**. Wrong result (abandon/walkover)? **Reopen match** on the result screen.
- Too many viewers / Atlas slow? **Admin → Settings → Live updates: Saver** (refresh every 10 s instead of 3 s).

## Scripts

| Command | What |
|---|---|
| `npm run dev` / `build` / `start` | Run, build (runs `db:auto` first), serve |
| `npm test` | Unit and integration tests on an in-memory MongoDB |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run db:auto` | Ensure indexes and the main admin (`--reset-super-password` resets it from env) |
| `npm run db:seed` | Insert the initial teams/players/tournaments if missing (`--force` adds anything missing, never overwrites) |

## Docs

| Doc | What |
|---|---|
| [00 Brief](docs/v2/00-BRIEF.md) | Owner requirements, decisions, initial rosters |
| [01 Product](docs/v2/01-PRODUCT.md) | Personas, scope, routes, UX rules, match-day runbook |
| [02 Business rules](docs/v2/02-BUSINESS-RULES.md) | Cricket rules and acceptance criteria |
| [03 Architecture](docs/v2/03-ARCHITECTURE.md) | MongoDB model, auth, live updates, scoring protocol, Atlas limits |
| [04 Test report](docs/v2/04-TEST-REPORT.md) | QA rounds and results |
| `docs/01..04` | v1 (Postgres) history |
