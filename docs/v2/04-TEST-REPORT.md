# SR Cricket v2: Test Report

**Owner:** Tester (QA). Rule IDs (R-…) and acceptance criteria (AC-…) refer to `02-BUSINESS-RULES.md`; protocol sections (§…) refer to `03-ARCHITECTURE.md`.

---

## Round 1: backend/API and security (2026-12-12)

**Environment:** local only. Next dev server `http://localhost:3123` (dev mode), throwaway MongoDB `127.0.0.1:27999/sr_cricket_local`, local `AUTH_SECRET`. `.env.local` and Atlas were not used.

**Method:**
- Server Actions were called over HTTP the way the browser calls them: `POST <page>` with the `Next-Action: <id>` header, taking the IDs from `.next/dev/server/server-reference-manifest.json`. This covered 29 admin actions plus `loginAction`, `logoutAction` and `acceptInviteAction`.
- `deleteFriendlyAction` was not tested over HTTP, because no page imports it yet. It uses the same `adminAction` wrapper as the others.
- Route handlers were called with `fetch`. Cookies were either minted with `signSession` or variants built with `jose`, or were the real `Set-Cookie` from `loginAction`.
- Fixtures were made through the real actions. The test data is 5 teams `QA * BVQY`, the tournament `QA Cup BVQY` and 5 friendlies.
- Scripts are in `/private/tmp/claude-501/s/759180271638/scratchpad/qa/` (`t1_guest.mjs` … `t10.mjs`). Raw output is in `out_*.json` / `out_*.txt` in the same folder.
- Other developers used the same dev server and DB during the run. One unrelated `lastLoginAt` change, from another session logging in, was excluded from the DB-unchanged hash.

**Totals: 148 checks. 143 PASS, 5 FAIL.**
- 3 of the failures come from 2 Major bugs: B1 (two checks) and B2.
- The other 2 are Minor bugs B3 and B4.
- There is one more Minor finding (B5) and 3 notes.
- No Blockers.
- AC-08 / R-ENT-05 failed at first and **passed on retest** after a developer change during the round.

### 1. Guests can never write (AC-01…AC-07, §4.3)

| # | Test | Result | Evidence |
|---|---|---|---|
| 1.1 | No cookie: 29 admin Server Actions, 3 admin routes, 5 admin pages | PASS | 29/29 actions → `{ok:false,code:"auth"}`. `GET /api/admin/match/[id]`, `POST …/events` and `GET /api/admin/backup` → 401 `unauthorized` with `Cache-Control: no-store`. `/admin`, `/admin/teams`, `/admin/users`, `/admin/matches/[id]/score` and `/admin/tournaments/new` → redirect to `/login?next=…` |
| 1.2 | Garbage cookie value | PASS | same as 1.1: 29/29, 3/3 → 401, 5/5 redirect |
| 1.3 | Tampered JWT payload (`sub` swapped, signature kept) | PASS | same as 1.1 |
| 1.4 | `alg: none` token | PASS | same as 1.1 |
| 1.5 | JWT signed with a different secret | PASS | same as 1.1 |
| 1.6 | Expired JWT (`exp` = now − 60 s) | PASS | same as 1.1 |
| 1.7 | Wrong audience (`aud: guest`) | PASS | same as 1.1 |
| 1.8 | Valid JWT of a **disabled** user | PASS | same as 1.1 |
| 1.9 | Valid JWT with a stale `sessionVersion` | PASS | same as 1.1 |
| 1.10 | Valid JWT for a user id that doesn't exist | PASS | same as 1.1 |
| 1.11 | DB unchanged after all 290 refused action calls and 30 route calls | PASS | sha1 of users, invites, teams, players, tournaments, matches and settings identical before and after |
| 1.12 | `POST /events` with a valid admin cookie and `Origin: https://evil.example` | PASS | 403 `{"code":"forbidden","error":"Cross-site request refused."}` |
| 1.13 | Same with no `Origin` header | PASS | 403 forbidden |
| 1.14 | Same with lookalike `Origin: http://localhost:3123.evil.com` | PASS | 403 |
| 1.15 | Same with `Content-Type: text/plain` (no CORS preflight) | PASS | 400 "Send JSON." |
| 1.16 | Server Action with a valid cookie but a cross-site `Origin` | PASS | Next refuses with "Invalid Server Actions request." DB unchanged |
| 1.17 | `src/proxy.ts`: `GET /admin/teams` without a cookie | PASS | 307 → `/login?next=%2Fadmin%2Fteams` |
| 1.18 | Backup export never contains users | PASS | keys `app, version, exportedAt, data`; no `passwordHash`, no `tokenHash` |

### 2. Login, sessions, invites, passwords

| # | Test | Result | Evidence |
|---|---|---|---|
| 2.1 | Wrong password | PASS | "Wrong username or password.", no cookie |
| 2.2 | Unknown user gets the same message | PASS | same text (bcrypt dummy compare) |
| 2.3 | Correct login (username `ADMIN`, case-insensitive) → cookie, redirect to `next` | PASS | redirect `/admin/teams` |
| 2.4 | Cookie flags | PASS | `sr_session=…; Path=/; Max-Age=2592000; HttpOnly; SameSite=lax`. No `Secure` in dev; `secure` is tied to `NODE_ENV=production` in `createSession` |
| 2.5 | The login cookie works on the admin API | PASS | `GET /api/admin/match/none` → 404, not 401 |
| 2.6 | Open redirect `next=//evil.com/admin` is blocked | PASS | redirect `/admin` |
| 2.7 | Open redirect `next=https://evil.com` is blocked | PASS | redirect `/admin` |
| 2.8 | AC-04: 10 failures, then an 11th attempt with the **correct** password | PASS | "Too many tries. Please wait 10 minutes.", no cookie |
| 2.9 | The lockout is per username + IP | PASS | same user from another IP logs in |
| 2.10 | Per-IP limit: 30 failures across usernames | PASS | 31st attempt is refused |
| 2.11 | A disabled user can't log in | PASS | "Wrong username or password." |
| 2.12 | Logout | PASS | `sr_session=; Expires=Thu, 01 Jan 1970`, redirect `/` |
| 2.13 | Create invite | PASS | `/invite/<43-char token>`, `expiresAt` = now + 7 d |
| 2.14 | The invite token is stored hashed only | PASS | doc has `tokenHash` and no raw token |
| 2.15 | Invite page sends `Referrer-Policy: no-referrer` and shows the form | PASS | header present |
| 2.16 | Accept invite → logged in, redirect `/admin` | PASS | cookie set |
| 2.17 | The invited admin can log in | PASS | |
| 2.18 | AC-05: the invite is single use | PASS | "This invite link was already used…", no user created; the page says "already used" |
| 2.19 | AC-06: invite created 7 d + 2 min ago | PASS | "This invite link has expired…", no user, the page says expired |
| 2.20 | A revoked invite is refused | PASS | "…was cancelled…" |
| 2.21 | Invite with a taken username (`QA_Invited`) | PASS | "That username is taken."; the same invite then works with a free username (un-claim works) |
| 2.22 | AC-07: `QA_Kasun`, then `qa_kasun` | PASS | 2nd: "That username is taken." |
| 2.23 | AC-03: super admin tries to remove itself | PASS | "You can't remove yourself." |
| 2.24 | A non-super admin tries to remove the super admin | PASS | `code:"forbidden"` |
| 2.25 | A non-super admin tries to reset the super admin's password | PASS | `code:"forbidden"` |
| 2.26 | Super admin record is unchanged afterwards | PASS | not disabled, same hash, same `sessionVersion` |
| 2.27 | A temp-password user is sent to `/admin/account?first=1` | PASS | login redirect |
| 2.28 | …and other admin pages redirect to the account page | PASS | |
| 2.29 | Change password: wrong current password / new one too short | PASS | "Your current password is wrong." / "Use at least 8 characters." |
| 2.30 | Change password: this device stays logged in, others are logged out | PASS | new cookie → 404 (authorised); second device → 401; old cookie → 401; old password login fails, new password works |
| 2.31 | The super admin removes an admin → their session dies at once | PASS | API → 401; action → `code:"auth"` |
| 2.32 | Server Action CSRF (see 1.16) | PASS | |

### 3. One team per player

| # | Test | Result | Evidence |
|---|---|---|---|
| 3.1 | Add a player who is in another team | PASS | `{ok:false,code:"conflict","E6 … is already in QA Echo …"}`; `teamId` unchanged |
| 3.2 | Same with `move=true` | PASS | `{movedFrom: Echo}`; `teamId` = Alpha (one team only) |
| 3.3 | AC-08: same name in another team is allowed; `thanura` again in the same team is refused | PASS (retest) | **First run, 04:38Z: FAIL.** `createPlayerAction` accepted a duplicate. **Retest, 04:43Z: PASS**, "\"D3 BVQY\" is already in this team." `players.ts`/`teams.ts` changed at 04:40Z. Bulk add and rename also refuse |
| 3.4 | R-ENT-05: moving a player into a team that already has that name | PASS (retest) | First run: FAIL, 3 "thanura" in one team. Retest: "…is already in this team." |
| 3.5 | **AC-09 / R-ENT-06: moving a player who is in a live match's playing list** | **FAIL** | See **B2**. The move is accepted, `{"ok":true,"data":{"movedFrom":…}}`, while the friendly is `live`. Retested at 04:43Z: still accepted |

### 4. Fixtures and bracket slots

| # | Test | Result | Evidence |
|---|---|---|---|
| 4.1 | Create a tournament with Group A (3 teams) and Group B (2 teams) | PASS | |
| 4.2 | AC-10: "Create all group matches" for A, then for B, then A again | PASS | A created 3, B created 1, the rerun created 0 (skipped 3). Numbers 1–4. Stage "Group A", `groupName` "A" |
| 4.3 | AC-10: each pair plays once | PASS | 3 distinct pairs |
| 4.4 | Semi Final "Winner of M3 v Winner of M4"; Final "Winner of M5 v Loser of M3" | PASS | match numbers 5 and 6, no warnings |
| 4.5 | Unresolved sides | PASS | labels "Winner of Match 3" / "Winner of Match 4", `teamId: null` |
| 4.6 | AC-12: loop / same team / self-reference / team not in the tournament | PASS | all refused with clear messages |
| 4.7 | AC-11 / R-MST-01: start the Semi before both sides are known | PASS | 422 "Both teams must be known before the match can start." |
| 4.8 | R-BRK-01: M3 result → Semi side A = Bravo (winner), Final side B = Alpha (loser) | PASS | |
| 4.9 | R-BRK-04: undo M3's result → dependent scheduled slots clear | PASS | they revert to "Winner of Match 3" / "Loser of Match 3" |
| 4.10 | Redo → slot re-filled | PASS | |
| 4.11 | Walkover M4 (Echo) fills Semi side B | PASS | |
| 4.12 | Knockout tie without a decision does not fill "Winner of Match 5" | PASS | |
| 4.13 | AC-33: `decideTie` super-over → Echo fills the Final's "Winner of Match 5" | PASS | result `{type:"tie",method:"super-over",winnerTeamId:Echo}`, "Match tied · … Echo won the super over" |
| 4.14 | Undo the decided tie → result and decision cleared, Final slot reverts | PASS | |
| 4.15 | AC-40 / R-BRK-04: M3 undone after the Semi started | PASS | response `warnings: ["Match 5 already started; Match 3's result changed."]`; Semi side A unchanged |

### 5. Full scoring through the API

These checks used a 2-over match: QA Alpha v QA Bravo, 6-a-side, max 1 over per bowler.

| # | Test | Result | Evidence |
|---|---|---|---|
| 5.1 | `start` (Alpha win the toss and bat) → live; tournament → live | PASS | |
| 5.2 | AC-14: a single rotates strike | PASS | |
| 5.3 | AC-15: wide | PASS | team 2, legal 1, striker 0 balls, bowler 2 conceded |
| 5.4 | AC-16: no-ball + 4 | PASS | team +5, batter 4 off 1 ball, bowler charged, `freeHitNext: true` |
| 5.5 | AC-17: bowled on a free hit | PASS | 422 "On a free hit the batter can only be run out." |
| 5.6 | AC-17: wide on a free hit keeps the free hit; caught is refused | PASS | `freeHitNext: true`; 422 |
| 5.7 | AC-30: bowled with 6 runs | PASS | 422 "No runs can be scored when the batter is bowled." |
| 5.8 | AC-19: caught without a fielder | PASS | 422 "Who took the catch?" |
| 5.9 | AC-28: undo a wide → exact previous state | PASS | full `ScorerMatch` deep-equal |
| 5.10 | AC-28: undo a no-ball → free hit cleared | PASS | deep-equal |
| 5.11 | AC-28: undo a wicket → batter back | PASS | deep-equal |
| 5.12 | AC-28: undo the 6th ball (run out) across the over boundary | PASS | deep-equal: crease, bowler and over restored |
| 5.13 | R-SCO-12: mid-over bowler change (injury) | PASS | 200 |
| 5.14 | AC-20: run out of the non-striker after 1 run | PASS | +1, wickets 2, bowler 0 wickets |
| 5.15 | AC-23: split over | PASS | B1 3 balls, B2 3 balls, 0 maidens |
| 5.16 | R-SCO-09: bowler cleared at the end of the over | PASS | |
| 5.17 | AC-23 / G-05: the bowler who finished the split over can't bowl the next | PASS | 422 "…bowled the last over." |
| 5.18 | AC-22: the other split-over bowler is at quota (a part over counts) | PASS | 422 "…bowled their 1 over." |
| 5.19 | AC-19: after a catch the new batter is on strike | PASS | |
| 5.20 | The innings ends after 2 overs | PASS | `innings-break`, `endReason: overs` |
| 5.21 | AC-29: undo at the innings break reopens innings 1 exactly | PASS | deep-equal |
| 5.22 | Innings 1 scorecard (public) | PASS | 25/3 in 2.0 overs; extras 6 (w2 nb1 b2 lb1) |
| 5.23 | AC-18: leg-bye not charged to the bowler | PASS | B3 conceded 7 |
| 5.24 | `startInnings` | PASS | target 26 |
| 5.25 | R-SCO-34: undo with an empty innings 2 | PASS | back to `innings-break`, innings 2 removed |
| 5.26 | AC-27 / AC-31: chase completed by a wide + 2 run, mid-over | PASS | `completed`, "QA Bravo won by 4 wickets (5 balls left)" |
| 5.27 | AC-29: undo on a completed match | PASS | live, result null, deep-equal state |
| 5.28 | AC-37: player of the match | PASS | `playerOfMatch` shown on `/api/public/match/[id]` |
| 5.29 | AC-33: group match level → "Match tied" | PASS | 1 point each in the table |
| 5.30 | **Group tie accepts `decideTie`** | **FAIL (Minor)** | See **B3**. 200; the summary becomes "Match tied · QA Alpha won (Coin toss)". Points stay tie points |
| 5.31 | Abandon a live match (Rain) | PASS | `no-result`, "No result (Rain)" |
| 5.32 | **R-MST-04: "Undo result" on an abandoned match** | **FAIL** | See **B1**. 422 "Nothing to undo." |
| 5.33 | AC-35: walkover | PASS | "QA Echo won (walkover)" |
| 5.34 | **R-MST-04: "Undo result" on a walkover** | **FAIL** | See **B1**. 422 "Nothing to undo." |
| 5.35 | R-TBL-01: Group A points | PASS | Bravo P2 W1 NR1 **3**; Charlie P2 T1 NR1 **2**; Alpha P2 L1 T1 **1** |
| 5.36 | R-TBL-06: sort | PASS | Bravo > Charlie > Alpha |
| 5.37 | R-TBL-04/05: NRR (abandoned excluded, tie included) | PASS | Bravo +9.786 (26 in 7 balls − 25 in 12); Alpha −7.600; Charlie 0.000. All match hand calculation |
| 5.38 | AC-35: walkover in the table | PASS | Echo P1 W1 2 pts, Delta P1 L1 0 pts, NRR 0 for both |
| 5.39 | AC-41: knockouts not in the tables | PASS | tables A:3 rows, B:2 rows |
| 5.40 | Public tournament: matches sorted by `matchNo` | PASS | |
| 5.41 | `/api/public/stats`: most runs | PASS | B1 16 (SR 400.0) top |
| 5.42 | AC-36: runs from an abandoned match count | PASS | B5's two sixes on "Most sixes" |
| 5.43 | AC-35: a walkover gives no player stats | PASS | |
| 5.44 | G-11: there is a "Most fours" board | PASS | boards: runs, wickets, highest, bestBowling, sixes, fours, strikeRate, economy, fielding |
| 5.45 | AC-26: retire hurt mid-over | PASS | legal balls unchanged (1), wickets 0, card `retired-hurt` |
| 5.46 | R-SCO-14: a retired batter can't come back while a fresh batter remains | PASS | 422 "…can come back only when no other batter is left." |
| 5.47 | R-SCO-14: the retired-hurt batter returns when no one else is left | PASS | |
| 5.48 | AC-26 / G-09: the returned batter resumes their score | PASS | 1 → 3; `howOut` "not out", `retiredHurt: false` |
| 5.49 | AC-24 (rule on): 2 down of 3 | PASS | last batter alone, on strike, `nonStrikerId: null` |
| 5.50 | R-SCO-16: the lone batter stays on strike after an odd run and at the end of the over | PASS | |
| 5.51 | Swap refused for a lone batter | PASS | 422 "The last batter stays on strike." |
| 5.52 | AC-24 (rule on): the 3rd wicket of 3 | PASS | `endReason: all-out` |
| 5.53 | AC-24 (rule off): wickets = playing − 1 → all out without asking for a batter | PASS | |

### 6. Idempotency and concurrency (AC-46…AC-50, §6.4)

| # | Test | Result | Evidence |
|---|---|---|---|
| 6.1 | AC-47: resend the same event id | PASS | 200 `{applied:[],duplicate:true}`, version unchanged, ball stored once |
| 6.2 | AC-48: stale `baseVersion` | PASS | 409 `conflict` with `version` and the full fresh `match` |
| 6.3 | 2 parallel POSTs on the same version, 5 rounds | PASS | 5×200, 5×409, exactly 5 balls added |
| 6.4 | 10 parallel POSTs on the same version | PASS | 1×200, 9×409, version +1 |
| 6.5 | Batch [valid, invalid (bowled + 6), valid] | PASS | 422, `rejectedEventId` = 2nd event, `applied` = [1st], version +1, fresh `match` |
| 6.6 | Outbox retry of [already-applied, new] | PASS | 200, applies only the new event |
| 6.7 | Late retry of an old applied id | PASS | 200 duplicate |
| 6.8 | Bad requests | PASS | seq ≠ baseVersion+i → 400; bad JSON → 400; unknown match → 404; duplicate ids → 400; 51 events → 400; unknown type → 400 |

### 7. Public API caching (§5)

| # | Test | Result | Evidence |
|---|---|---|---|
| 7.1 | `/api/public/live`, sent **with** an admin cookie | PASS | `public, s-maxage=2, stale-while-revalidate=10, stale-if-error=60`, weak `ETag`, no `Set-Cookie`, no `Vary: Cookie`, `pollMs` 3000 |
| 7.2 | `/api/public/match/[id]` | PASS | same headers, `ETag W/"m-<id>-<version>"` |
| 7.3 | `/api/public/tournament/[id]` | PASS | same headers |
| 7.4 | `/api/public/stats?tournamentId=` and `/api/public/stats` | PASS | `public, s-maxage=30, stale-while-revalidate=60, stale-if-error=300`, `pollMs` 30000 |
| 7.5 | 404s are cacheable | PASS | `public, s-maxage=10` (match and tournament) |
| 7.6 | Admin GET is not cached | PASS | `no-store` |
| 7.7 | Public match JSON leaks nothing private | PASS | no raw balls, no `appliedEventIds`, no `lastScorer`; about 3.4 KB |
| 7.8 | Unchanged version → cheap path | PASS | 200 sequential polls at 11 ms each → **3 DB queries** in total (microCache 1 s + version probe) |
| 7.9 | After a ball, the public match reflects it within ~3 s | PASS | origin latency 806 / 462 / 570 / 460 / 459 ms. Bounded by the 1 s microCache; on Vercel add ≤ 2 s `s-maxage` |
| 7.10 | The live match is listed in `/api/public/live` | PASS | |
| 7.11 | **Team refs on public routes after a team rename/create** | **FAIL (Minor)** | See **B4**. A renamed team still shows its old name on `/api/public/tournament/[id]` 1.2 s later; just after creation, `teams: []` and stats `teamName: null` |

### 8. Load sanity

`autocannon` ran 2 × 50 connections for 20 s, one on `/api/public/live` and one on `/api/public/match/[id]`. At the same time a ball was POSTed every 2 s. This was the **dev** server, which is unoptimised and was shared with other developers.

| # | Test | Result | Evidence |
|---|---|---|---|
| 8.1 | Throughput and errors | PASS | live: 114 req/s; match: 110 req/s; **4,471 requests, 0 errors, 0 timeouts, 0 non-2xx** |
| 8.2 | Latency | PASS (dev) | p50 380–393 ms, p97.5 1.04–1.06 s, so p95 is about 1.0 s or less; max 1.17 s. The CPU-bound dev server set this limit, not the DB |
| 8.3 | Scoring under load | PASS | 7/7 balls saved, POST latency 345–1,134 ms |
| 8.4 | DB load is bounded by the micro-cache | PASS | `opcounters` delta for the whole run: **118 queries + 21 commands** for 4,471 guest requests and 7 balls (≈ 0.03 DB ops per guest request). Without the caches `/live` alone would be ≥ 3 queries per request (≈ 13 k) |

### 9. Test suite

| # | Test | Result | Evidence |
|---|---|---|---|
| 9.1 | `npm test` | PASS | 14 files, **125/125** tests, 26 s (mongodb-memory-server) |
| 9.2 | `npm run typecheck` | PASS | `tsc --noEmit` exit 0 |

---

### Bugs (round 1)

**Blocker:** none.

**Major**

- **B1. Abandon and walkover can't be undone (R-MST-04, R-RES-10).**
  - Repro:
    1. Start a match and score 2 balls.
    2. `POST /events {type:"abandon",payload:{reason:"Rain"}}` → 200, status `abandoned`.
    3. `POST /events {type:"undo",payload:{ballId:<last ball id>}}`.
    4. Separately, on a scheduled match: `walkover` → `completed`, then `undo`.
  - Expected: "Undo result" returns the match to its previous status (`live` / `scheduled`), clears the result and re-syncs slots.
  - Actual: 422 "Nothing to undo." in both cases. No other event can reverse them, so a mis-tapped Abandon on the day ends that match for good, unless someone edits the DB.
  - Suspected cause: `src/domain/match-engine.ts`, `onUndo`. It starts with `if (s.status === "scheduled" || s.status === "abandoned") fail(...)` and `if (s.result?.method === "walkover") fail(...)`. There is also no `undoResult` event in `ScoringEvent` or `ScoringEventSchema` (`src/server/validation.ts`).
  - Note: for abandon, the previous status and innings are still in the doc (`closeOpenInnings` only marks the innings completed/manual). Reopening means restoring `status: "live"`, the innings `status`/`endReason`, `result: null` and `completedAt: null`.

- **B2. A player can be moved to another team while in a live match's playing list (AC-09, R-ENT-06).**
  - Repro:
    1. Start a match, so it is `live` with player P in team X's playing list.
    2. Call `addPlayerToTeamAction(teamY, P, true)`.
  - Expected: refused ("…is playing in a live match").
  - Actual: `{"ok":true,"data":{"movedFrom":X}}` and `players.teamId` = Y. The scorer's squad list and leaderboard team names then show P under Y.
  - Suspected cause: `src/server/services/teams.ts`, `addPlayerToTeam`. There is no check for `matches.findOne({status:{$in:["toss","live","innings-break"]}, $or:[{[`playingXi.${X}`]:P}, {[`substitutes.${X}`]:P}]})`. The same check is probably missing from `removePlayerFromTeam`.

**Minor**

- **B3. `decideTie` is accepted on a group (non-knockout) tie (R-RES-03).**
  - Repro: on a completed group tie, send `{type:"decideTie",payload:{winnerTeamId:A,method:"decision",reason:"Coin toss"}}`.
  - Expected: refused (a group tie stays a tie).
  - Actual: 200. Guests see "Match tied · QA Alpha won (Coin toss)". Table points are still 1–1, so the table itself is not affected.
  - Suspected cause: `src/domain/match-engine.ts`, `onDecideTie`, which doesn't know whether the match is a knockout. Guard it in `applyMatchEvents` using the stage/round or "does any match take Winner/Loser of this match", or pass a flag in the state.

- **B4. Public team names/refs are up to 30 s stale after a team create/rename.**
  - Repro: `updateTeamAction(id,{name:"New"})`, then `GET /api/public/tournament/[id]` 1.2 s later.
  - Expected: the new name.
  - Actual: the old name. Right after creating teams, `/api/public/tournament/[id]` returned `teams: []` and the stats returned `teamName: null` until the 30 s TTL ran out.
  - Suspected cause: `src/server/public/cache.ts`, `getTeamsMap` (30 s TTL). `forgetTeams()` in `src/server/services/teams.ts` runs in the Server Action's module instance, not in the route handler's. On Vercel these are different function instances too.
  - Low impact on the day, because teams are set up beforehand. A cheap fix is a version probe on `teams` (`max(updatedAt)`), like the match cache.

- **B5. `mustChangePassword` is enforced only on pages.**
  - Repro: an admin created with a temp password logs in.
  - Actual: without changing the password, that session can still call any admin Server Action and `POST /events`. Only `requireAdminPage` redirects it.
  - Suspected cause: `src/server/actions/_run.ts` (`adminAction`) and `src/server/http.ts` (`adminRoute`).
  - Low risk under the club trust model. Fix it if the spec intends the temp password to be single purpose.

**Fixed during the round (retest PASS):** AC-08 / R-ENT-05. Duplicate player names in a team were accepted by `createPlayerAction` and by a move with `move=true` (04:38Z). After the `players.ts`/`teams.ts` change at 04:40Z, both are refused ("\"X\" is already in this team."). One duplicate `thanura` row created before the fix is still in local team `QA Alpha BVQY` (test data only).

**Notes (not bugs)**
- Logout only deletes the cookie. A copied JWT stays valid until it expires (30 d) unless the password is changed or the user is removed (`sessionVersion`). This matches the design.
- Public route responses carry Next's default `Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding`. There is no `Vary: Cookie`. After deploy, confirm that `x-vercel-cache` shows `HIT`/`STALE` (§5.1 release check).
- Login IP comes from `x-forwarded-for`. That is fine on Vercel, which overwrites the header; locally the header can be spoofed.

---

## Round 2: UI end to end on phones (2026-12-12)

**Environment:** local only, the same setup as round 1. Headless Chrome (puppeteer-core) emulated a phone:
- viewports 360×740 and 390×844, `isMobile`, `hasTouch`, DPR 2, Android Chrome UA
- `prefers-color-scheme: light`
- taps were real touch taps (`ElementHandle.tap()`), not API calls

Every journey went through the real UI. The API was used only to create two throwaway friendlies and to read the server state for verification.
- Scripts: `/private/tmp/claude-501/s/759180271638/scratchpad/qa/` (`ui.mjs`, `j1*.mjs`, `j2.mjs`, `j3.mjs`, `j456.mjs`, `j7.mjs`; output in `out_j*.json`).
- Screenshots: `/private/tmp/claude-501/s/759180271638/scratchpad/shots/qa2-*.png`.
- The round 1 fixes (B1–B4) were **not** retested in this round.

**Totals: 52 checks. 49 PASS, 3 FAIL** (all Minor). No Blocker or Major.

### J1. Organiser: team, players, league, matches, bracket

| # | Step | Result | Evidence |
|---|---|---|---|
| J1.1 | Log in, then Teams → **Add team** sheet (name + colour) → team page | PASS | `qa2-j1-addteam.png`, `qa2-j1-team-editor.png` |
| J1.2 | **Paste a list** of 4 names | PASS | all 4 names on the team page; `qa2-j1-paste.png`, `qa2-j1-players-added.png` |
| J1.3 | Typing a name that is in another team suggests "A2 BVQY · QA Alpha BVQY — **Move here**" | PASS | `qa2-j1-similar.png` |
| J1.4 | Move prompt | PASS | sheet offers "Move to UI Hawks …" / "No, it's a different person"; `qa2-j1-move-prompt.png` |
| J1.5 | League wizard: name + rules → 4 teams → Play in groups (2) → Split evenly → Create | PASS | `qa2-j1-wizard-teams.png` |
| J1.6 | "Create all Group A matches" / "… Group B …" | PASS | toast "1 match added for Group B"; Match 1 and Match 2 cards; `qa2-j1-group-matches.png` |
| J1.7 | **Add match** → Semi Final → Winner of Match 1 v Winner of Match 2 | PASS | toast "Match 3 added"; card shows "Winner of Match 1 / Winner of Match 2"; `qa2-j1-sf-sheet.png`, `qa2-j1-sf-added.png` |
| J1.8 | Guest league page, **Bracket** tab | PASS | React Flow renders 5 nodes and 2 "W" edges, with "Drag to move, pinch to zoom" hint; `qa2-j1-guest-tab-bracket.png` |
| J1.9 | Guest **Table** tab | PASS | Group A and Group B tables with Pts and NRR plus the plain-words NRR note; `qa2-j1-guest-tab-table.png`. Matches and Stats tabs had no horizontal scroll either |

### J2. Invite a new admin

| # | Step | Result | Evidence |
|---|---|---|---|
| J2.1 | Admins → **Invite an admin** | PASS | link plus Copy / Share on WhatsApp / Share another way; `qa2-j2-invite-created.png` |
| J2.2 | Open the link in a fresh browser context, choose username + password | PASS | lands on `/admin`; `qa2-j2-invite-open.png`, `qa2-j2-invite-joined.png` |
| J2.3 | The new admin logs in at `/login` | PASS | `/admin` |
| J2.4 | Open the same link again | PASS | "This invite link was already used."; `qa2-j2-invite-reused.png` |

### J3. Scorer: a full match on a 360×740 phone

The match was a friendly, QA Delta v QA Echo, 2 overs, 4 players per side, max 1 over per bowler.

| # | Step | Result | Evidence |
|---|---|---|---|
| J3.0 | Playing players are pre-ticked: the first 4 per side (league max) | PASS | `qa2-j3-setup.png` |
| J3.1 | Toss (Delta, chose to bat) → **Start match** → "Openers and bowler" | PASS | `qa2-j3-setup-filled.png` |
| J3.2 | Pad keys ≥ 64 px tall at 360 px; no horizontal scroll | PASS | all keys 64 px; `qa2-j3-pad.png` |
| J3.3 | Tap **1** | PASS | 1/0 on screen immediately; the server saves it in the background |
| J3.4 | **Wide** sheet → **+1** | PASS | 3/0; `qa2-j3-wide-sheet.png` |
| J3.5 | **No ball** → **+4** | PASS | 8/0 and a **Free hit** banner; `qa2-j3-free-hit.png` |
| J3.6 | **Bye** → 2 on the free hit | PASS | 10/0, banner cleared |
| J3.7 | **OUT** → Caught → fielder E2 → Save wicket | PASS | "Who comes in?"; `qa2-j3-caught-sheet.png`, `qa2-j3-who-comes-in.png` |
| J3.8 | **OUT** → Run out → Other end → Save wicket → next batter | PASS | 10/2, "Who comes in?"; `qa2-j3-runout-sheet.png`. A test-side text check was fixed after the run |
| J3.9 | 6th legal ball | PASS | "Choose the next bowler" |
| J3.10 | Previous bowler blocked | PASS | E1 tile disabled, "Bowled the last over"; `qa2-j3-bowler-picker.png` |
| J3.11 | **Undo last ball** from the bowler picker | PASS | back to 10/2 in over 0.5, pad shown, toast "Removed: …" |
| J3.12 | Over 2: 6, then OUT Bowled (3rd wicket of 4) | PASS | **Innings break**: "QA Delta 20/3 (1.2 ov) · QA Echo need 21 to win"; `qa2-j3-innings-break.png` |
| J3.13 | **Start 2nd innings** → openers + bowler | PASS | "Need 21 runs off 12 balls"; `qa2-j3-chase.png` |
| J3.14 | 6, 6, 6, 4 | PASS | result screen "QA Echo BVQY won by 3 wickets (8 balls left)"; `qa2-j3-result.png` |
| J3.15 | Player of the match: tap a player | PASS | `playerOfMatchId` saved on the server |
| J3.16 | Server state equals the taps, each exactly once | PASS | innings 1 has 10 entries (8 in over 1 incl. wide/no ball, 2 in over 2), innings 2 has 4; result matches. The first expectation of 11 was a counting error in the test |
| J3.17 | No JS errors during the match | PASS | none |

### J4. No signal while scoring

| # | Step | Result | Evidence |
|---|---|---|---|
| J4.1 | `setOfflineMode(true)` → tap 1, 2, 6 | PASS | chip **"No signal – 3 balls will send"** (amber) and banner "Keep scoring…"; score 13/0 updated at once; `qa2-j4-offline.png` |
| J4.2 | Nothing reached the server while offline | PASS | server still has 1 ball |
| J4.3 | Reload with unsent balls | PASS | the browser shows a **"Leave page?"** (beforeunload) prompt. Reloading while still offline shows Chrome's offline page, because there is no service worker (see note) |
| J4.4 | Back online → reopen the scorer | PASS | balls survived (13/0 from localStorage), sent in order, chip back to **Saved**; server runs `[4,1,2,6]`, each once; `qa2-j4-back-online.png` |
| J4.5 | **No console errors on reopen** | **FAIL (Minor)** | See **U1**. React "Hydration failed because the server rendered text didn't match the client…" |

### J5. Two phones scoring the same match

| # | Step | Result | Evidence |
|---|---|---|---|
| J5.1 | Phone 2 (390×844) opens the scorer | PASS | sees the saved 13/0 |
| J5.2 | Phone 2 scores 1; phone 1 (stale) then taps 6 | PASS | phone 1 chip **"Scored on another phone"** and sheet "Someone else scored this match… Your 1 unsent ball: 6. Re-enter any that are really missing."; `qa2-j5-conflict.png` |
| J5.3 | **Use the latest score** | PASS | both phones 14/0, chip Saved; server runs `[4,1,2,6,1]`, no double counting |

### J6. Guests watching live

| # | Step | Result | Evidence |
|---|---|---|---|
| J6.1 | A guest on `/matches/[id]` while a 4 is scored | PASS | updates 0/0 → 4/0 in **1.8 s** with no reload; `qa2-j6-guest-match.png` |
| J6.2 | A guest on `/` | PASS | live card shows 4/0 with no reload; `qa2-j6-guest-home.png` |
| J6.3 | No admin controls for guests | PASS | no Score / Undo / Edit buttons. The first run flagged the "Scorecard" tab by a loose regex; that was a false positive |
| J6.4 | A guest opens `/admin/teams` | PASS | → `/login?next=%2Fadmin%2Fteams` |
| J6.5 | A guest opens `/admin/matches/[id]/score` | PASS | → `/login?next=…score` |

### J7. UX audit (01-PRODUCT §4)

The audit covered 22 routes: 11 guest (`/`, `/tournaments`, `/tournaments/[id]`, `/matches/[id]`, `/teams`, `/teams/[id]`, `/players`, `/players/[id]`, `/stats`, `/login`, `/invite/[token]`) and 11 admin (all admin pages incl. the scorer). Each route was opened at 360 and 390 px. Screenshots at 360 are `qa2-j7-*.png`.

| # | Check | Result | Evidence |
|---|---|---|---|
| J7.1 | No horizontal scroll at **360 px** | PASS | `scrollWidth` = 360 on 22/22 routes |
| J7.2 | No horizontal scroll at **390 px** | PASS | 22/22 |
| J7.3 | Base font ≥ 16 px | PASS | body 16 px everywhere; live score ≥ 40 px on the scorer |
| J7.4 | Pad keys ≥ 64 px | PASS | see J3.2 |
| J7.5 | **Tap targets ≥ 48 × 48** | **FAIL (Minor)** | See **U2**. Many controls are 44 px |
| J7.6 | Contrast (light theme) | PASS | Automated check (rgb only): no failing text. Flagged nav labels were an oklab/lab parsing artifact. Computed by hand, nav grey `rgb(86,102,93)` on white is 6.1:1 and active green `rgb(22,101,52)` is 7.1:1. The Saved chip is white on emerald-700 |
| J7.7 | **Plain words** (UX 4.3) | **FAIL (Minor)** | See **U3**. Admin uses "Tournament(s)" and the bottom nav says "Leagues" |
| J7.8 | No JS errors on 44 page loads | PASS | none (apart from U1) |
| J7.9 | Time to first paint (local dev server, fresh context, 360 px, 3 runs) | PASS | `/`: FCP 92–124 ms, TTFB 49–71 ms. `/matches/[id]`: FCP 84–88 ms, TTFB 35–50 ms. Real data on first paint, no spinner |

### Bugs (round 2)

**Blocker:** none. **Major:** none.

**Minor**

- **U1. Hydration error when reopening the scorer with balls still waiting on the phone.**
  - Repro:
    1. Open `/admin/matches/[id]/score` and go offline.
    2. Score 3 balls.
    3. Reload and accept "Leave page?".
    4. Go online and open the scorer again.
  - Expected: no console error.
  - Actual: "Hydration failed because the server rendered text didn't match the client…". React re-renders on the client, so the balls are fine, but the screen may flicker from server state to phone state.
  - Suspected cause: `src/features/scoring/outbox.ts`, `useOutbox`/`createOutbox`. It reads localStorage, where the stored copy wins, during the first render. Use `getServerSnapshot` = server `initial`, and switch to the stored copy after mount.
- **U2. Many tap targets are 44 px, but UX 4.1 asks for ≥ 48 px.**
  - Repro: open the listed pages at 360 px and measure.
  - Affected controls, all 44 px high unless noted:
    - tabs on `/tournaments/[id]` (Matches/Table/Bracket/Stats, 77×44)
    - tabs on `/matches/[id]` (Summary/Scorecard/Info, 104×44)
    - header icons My account / Log out (44×44, 11 admin pages)
    - all ± steppers (44×44, league wizard, new match)
    - the scorer's **Saved** status chip (`h-11`) and its Back arrow (44×44)
    - "New password" / "Remove" on `/admin/users`
    - "Change order" and "Edit team name and colour" on `/admin/teams/[id]`
    - "Admin sign in" on `/`
    - the header logo link (42 px high)
    - React Flow zoom buttons (about 26 px)
  - Suspected cause: `h-11`/`size-11` in `src/components/ui/stepper.tsx`, `src/components/app-shell.tsx`, `src/features/scoring/ui.tsx` (`StatusChip`), the tab component used by `src/features/tournaments/tournament-view.tsx` and `src/features/matches/match-page.tsx`, and `src/features/admin/users-view.tsx`. Change them to `h-12` / `size-12`.
- **U3. Plain words: the admin area says "Tournament" while the nav and guest pages say "League" (UX 4.3: show "League").**
  - Examples: page title "Tournaments", wizard labels "Tournament name" and **Create tournament**, "Tournament settings", "Teams in this tournament".
  - Suspected files: `src/features/tournaments/new-tournament-wizard.tsx`, `src/features/tournaments/tournament-manager.tsx`, `src/app/admin/tournaments/*`.

**Notes (not bugs)**
- No service worker, so **reloading while there is no signal** shows the browser's offline page. The balls stay safe in localStorage and send as soon as the scorer page is opened again with signal (J4.4). The browser's "Leave page?" prompt protects against this. Add one line to the organiser runbook: "If it says No signal, keep scoring. Don't reload."
- Before any match is played, every row of the points table shows a **"Level"** badge (all on 0 points). That is noise for parents; consider showing it only when P > 0.
- **"Create all Group X matches"** stays visible after the matches exist. Tapping it again is harmless, because it skips existing pairs.
- The Next.js dev indicator ("N" badge) overlaps the bottom-left nav item in dev only. It is not in production builds.
