# SR Cricket v2: Brief (shared by all agents)

**Date:** 2026-12-12. **Go-live:** tournament day is **2026-12-13** (tomorrow). A production build must be ready today.

## 1. What the owner asked for

1. **Two roles.** *Guest* = anyone with the link, read-only, no login. *Admin* = username + password login.
   - A `users` collection (username + password hash).
   - Admins can **invite** other admins. Chosen approach: the admin creates an **invite link** (expires in 7 days, single use) and shares it on WhatsApp/SMS; the invitee opens it and picks a username + password. Admins can also create a user directly (username + temporary password). No email/SMTP or Google OAuth (no time to set up Google Cloud consent screens; WhatsApp is how this club communicates).
   - **Super user** always exists: username `admin`, password chosen by the owner (seeded from env `SUPER_ADMIN_USERNAME` / `SUPER_ADMIN_PASSWORD`, which live only in `.env.local` and Vercel, **never in the repo**; cannot be deleted; can change own password).
2. **Teams and players.** Register team names and players. **A player can belong to only one team.**
3. **Tournaments.** Admins create many tournaments, e.g. *SR League - Fathers*, *SR League - Mothers*, *SR League - Kids*. The **draw is decided by humans**: admins create group-round matches by hand, then pick the winners into the next rounds. The draw is shown as a **React Flow** (`@xyflow/react`) bracket.
4. **Scoring.** Ball-by-ball, efficient, **no lag** when saving runs. **Anyone with the link** sees tournaments, live scores and player stats **in real time**.
5. Think about real problems of a standard cricket match and tournament and handle them.
6. **Mobile-first UI.** Users are **not IT people**. Keep it very simple and clean.
7. Initial teams and players come from the team posters (section 5).
8. Commit phase by phase.

Scale: ~20 teams, ~8 players each (~160 players), a few matches running at the same time on tournament day, maybe 50–300 people watching on phones.

## 2. Fixed decisions (do not re-litigate)

| Topic | Decision |
|---|---|
| App | Keep the existing Next.js 16 + React 19 + Tailwind 4 app in this repo. Keep `src/domain/*` (pure cricket logic, unit-tested) and reuse it. **Read `node_modules/next/dist/docs/` before writing Next.js code: this Next.js version has breaking changes vs. training data** (see `AGENTS.md`). |
| Database | **MongoDB Atlas** via the official `mongodb` driver (v7, already installed). **No Supabase, no Postgres, no Drizzle, no Prisma.** Remove `pg`, `drizzle-*`, `dexie*`, `fake-indexeddb` when the port is done. |
| Atlas cluster | **M0 free tier, AWS ap-south-1 (Mumbai)**, MongoDB 8.0. DB name from `MONGODB_DB` (`sr_cricket`). Connection string in `.env.local` as `MONGODB_URI` (gitignored; never print it, never write it into docs or code). |
| Same DB for dev and prod | The owner uses **one cluster and one database for local dev and production**. Therefore: **tests must never touch Atlas** (use `mongodb-memory-server`, already installed); no script may wipe data unless explicitly asked; seeding must be idempotent (upsert by stable keys, never duplicate). |
| Hosting | **Vercel via Git integration** (same as the owner's other apps). Functions region **`bom1` (Mumbai)** via `vercel.json`, next to Atlas. Build script runs `npm run db:auto` first (ensure indexes + super admin; non-strict: logs and continues if the DB is unreachable), mirroring the owner's other projects. |
| Auth | `bcryptjs` password hashes, `jose` signed JWT in an httpOnly, secure, sameSite=lax cookie (30-day session), secret `AUTH_SECRET`. **Every admin Server Action and admin route handler checks the session itself** (proxy/middleware is only a convenience redirect). Login rate limit (e.g. 10 tries / 10 min per username+IP, stored in Mongo). |
| Realtime | Guests' live pages **poll** a public JSON route every ~3 s while the tab is visible (pause when hidden). Responses carry `Cache-Control: public, s-maxage=2, stale-while-revalidate=10` so the Vercel CDN serves most viewers, plus a tiny in-process micro-cache. DB reads stay bounded no matter how many people watch. No websockets/SSE (serverless). |
| Scoring writes | **Optimistic UI**: the scorer's screen updates instantly using `src/domain/scoring.ts` in the browser. Balls go to an **outbox** (persisted in `localStorage`, sent in order, retried with backoff, works through flaky mobile data). Each ball has a client-generated id (idempotent) and the expected sequence number; the server rejects out-of-order/duplicate writes so two scorers can't corrupt a match. One write per ball (`$push` into the match document + `$inc` version). |
| Data shape | Tournaments absorb the old "divisions" (one tournament = one competition = one draw). Teams are global; a player document has one `teamId` (so one team per player is structural). Matches embed their innings and balls (a 10-over match is a few KB). Stats are derived from balls. |
| Draw | Matches are the source of truth. Admin adds matches by hand: stage/round label (Group A, Group B, Quarter Final, Semi Final, Final, or free text), Team A vs Team B, each side either a team or "Winner/Loser of Match N". An optional "Create all group matches" button makes the round-robin pairs inside a group. A read-only **React Flow** bracket is derived from the matches (columns by round, edges from "Winner of Match N"). The old drag-and-drop draw canvas (`draw-board.tsx`, `draw-canvas.ts`, `draw-board.ts`) can be retired if simpler. |
| Language | English UI, plain words ("Add team", "Start match", "Undo last ball"), no jargon like "division", "seed", "classification". |
| Privacy | Kids' names are public by the owner's choice; add `noindex` (robots) so search engines do not list the site. |

## 3. Existing app (what is already there)

`docs/01..04` describe v1 ("Crease"): players, teams with squads (one team per player), tournaments with divisions, a manual draw board, ball-by-ball live scoring with undo, scorecards, points table with NRR, leaderboards, player profiles, JSON backup/restore. Data layer = PostgreSQL + Drizzle (`src/db`, `src/server/services/*`, `src/server/actions.ts`). Single user, no auth, no public view. Pages are Server Components that call services; writes are Server Actions returning `{ok, error}`.

## 4. Real-world cricket problems to handle (minimum)

- Short-format family cricket: configurable **overs per innings**, **players per side** (teams have 6–8 players), **max overs per bowler**, wide/no-ball run value, free hit on/off, **last batter may bat alone** on/off, optional **retire at N runs** (kids).
- Mistakes at the ground: **undo last ball**, fix striker/bowler, change bowler mid-over (injury), retired hurt, batter returns.
- Toss, choose playing players from the squad, add a **substitute/guest player** on the day.
- Results: win by runs/wickets, **tie → super over or manual decision**, **abandoned/no result**, **walkover/forfeit**, reduced overs (rain/time), manual **target override**.
- Points table: played, won, lost, tied, NR, points, **NRR**; manual selection of who goes through.
- Phone dies / network drops mid-match: another admin can continue scoring on another phone from the saved state; pending balls are not lost.
- Two people scoring the same match: prevent double-counting.
- Player of the match; tournament leaderboards (most runs, most wickets, best bowling, highest score, most sixes/fours, best strike rate).

## 5. Initial data (from the team posters)

Posters are in `/private/tmp/claude-501/s/759180271638/scratchpad/posters/` (`1.jpg` Titans, `2.jpg` Stars, `3.jpg` Kings, `4.jpg` Legends, `5.jpg` Ninjas, `6.jpg` Panthers, `7.jpg` Falcons, `8.jpg` Sharks, `9.jpg` Lions; `10.jpg` is a duplicate of Ninjas). "Amma" = mother. "(F)" = father of that child. The "SR" prefix = Subhash Rathnayake Karate Club.

| Team | League | Captain | Players |
|---|---|---|---|
| SR Stars | Fathers | — | Kasun, Wasantha, Gayan, Thanasha (F), Thanura (F), Nalinda, Savidya (F), Sanula (F) |
| SR Kings | Fathers | Mangala | Mangala, Dilan, Vajira, Milan, Nuwantha, Sanumith (F), Kavishni (F), Risindu (F) |
| SR Legends | Fathers | — | Pramuditha, Subhash, Sudath, Dasan, Nuwan, Sanjeewa, Vidura, Sameera |
| SR Titans | Mothers | — | Heshali Amma, Kawishni Amma, Methuli Amma, Ronald Amma, Methuja Amma, Risindu Amma, Kaweesha Amma, Pawan Amma |
| SR Lions | Mothers | Sohan Amma | Sohan Amma, Ometh Amma, Abhinithi Amma, Methvidu Amma, Kethaka Amma, Senash Amma, Runithi Amma, Senithi Amma |
| SR Ninjas | Kids | Sohan | Sohan, Esanda, Thanura, Vian, Ramithu, Aswitha, Nodula, Methuja |
| SR Panthers | Kids | Kaveesha | Kaveesha, Heshali, Thanasha, Sandamini, Sarasani, Hasadi |
| SR Falcons | Kids | Venushi | Venushi, Methuli, Kavishni, Runithi, Abhinithi, Sayumi |
| SR Sharks | Kids | Sanula | Sanula, Sanumitha, Hiruja, Dulsas, Siharu, Ronal, Senhiru, Rasindu |

Seed three tournaments (no matches; the draw is manual): **SR League - Fathers** (Stars, Kings, Legends), **SR League - Mothers** (Titans, Lions), **SR League - Kids** (Ninjas, Panthers, Falcons, Sharks). Same-looking names in different teams are different people (e.g. "Thanura (F)" in Stars is the father, "Thanura" in Ninjas is the child).

## 6. Process

Agents: Product Manager, Business Analyst, Architect (docs in `docs/v2/`), then Developers, then Tester. The orchestrator commits after each phase. Agents must **not** commit, push, or deploy.
