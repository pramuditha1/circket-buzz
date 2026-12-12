# SR Cricket v2: Product Scope for Tournament Day

| | |
|---|---|
| **Author** | Product Manager (agent) |
| **Date** | 2026-12-12 |
| **Go-live** | 2026-12-13 (tournament day). Production build ships **today**. |
| **Inputs** | `docs/v2/00-BRIEF.md` (fixed decisions, not re-opened here), v1 docs `docs/01..04`, v1 UI in `src/features/*`, `src/app/*` |
| **Rule for this document** | If it isn't needed to run tomorrow, it does not block the release. |

**What v1 already gives us (reuse, don't rebuild):** scoring pad + wicket/extras sheets + innings break (`features/matches/live-scoring.tsx`),
toss and players setup (`match-setup.tsx`), scorecard (`scorecard.tsx`), points table with NRR and leaderboards (`domain/stats.ts`,
`features/stats/leaderboards.tsx`), player profile, team editor. The domain layer already supports free hit, last batter bats alone,
retired hurt/out, abandoned/no result. **Not in v1:** auth, public read-only views, polling, outbox, manual match list per tournament,
React Flow bracket, walkover, "Winner of Match N".

---

## 1. Personas: what each needs in the first 10 seconds

| Persona | Who / context | Device and conditions | First 10 seconds: must see / do | Never wants |
|---|---|---|---|---|
| **Organiser (super admin)** | The club organiser who runs all three leagues; knows the app best | Phone at the ground, laptop tonight. Sun, noise, interrupted every minute | Which matches are **live, next, unscored**, and who is scoring each. One tap to **Add match** or **Score** | Hunting through menus; settings screens on match day |
| **Scorer (admin)** | A parent with a phone at the boundary. Not technical. May score once in their life | Own Android phone, mobile data that drops, bright sun, one hand, kids running past | Opens WhatsApp link → logs in once → sees **"Your match: Kings v Legends – Score this match"**. On the pad: big buttons, current score, who is batting/bowling, **"Saved ✓"** | Cricket-app jargon, tiny buttons, wondering "did that save?", losing the match if the phone dies |
| **Guest viewer** | Parents, kids, grandparents (some abroad) tapping a WhatsApp link | Any phone, any browser, often small screens and slow data, no login ever | **Live score right now** (big score, overs, "Kings need 23 from 14 balls"), then today's matches and results | Login walls, app-install prompts, empty pages, numbers without words |

---

## 2. Release scope for tomorrow (MoSCoW)

Legend: **Must** = release blocked without it. **Should** = build today right after the Musts; ships if green by cut-off, otherwise
hidden. **Could** = only if everything else is done and tested. **Won't** = not for this release.
Where the brief says *how* to build something (Mongo, polling, outbox, React Flow), that is fixed; this table only decides *when*.

### 2.1 Must (release blockers)

| # | Area | Capability | Notes / acceptance |
|---|---|---|---|
| M1 | Auth | `/login` with username + password, 30-day session, logout | Wrong password says "Wrong username or password". Rate limit per brief |
| M2 | Auth | Super user `admin` seeded from env, cannot be deleted | Idempotent seed in `db:auto` |
| M3 | Auth | **Create admin directly** (username + temporary password) | Fastest way to set up scorers tonight. Organiser sends details on WhatsApp |
| M4 | Auth | **Change my password** (any admin, incl. super user) | The default super password is written in repo docs. Change it tonight |
| M5 | Auth | Every admin action/route checks the session on the server; guests are read-only | Tester must try an admin action with no cookie |
| M6 | Teams | Seeded teams + players from the posters (9 teams, 3 leagues) | Idempotent, no duplicates on re-run |
| M7 | Teams | Add/rename team; add/rename/remove player; move player to another team (one team per player) | One text field per form |
| M8 | Teams | **Add a guest player on the day** from the match setup screen | Typed name → joins that team's squad |
| M9 | Leagues | Create/edit league: name, overs per innings, players per side, max overs per bowler, wide/no-ball run value, free hit on/off, last batter bats alone on/off, points (win 2 / tie 1 / no result 1) | Defaults pre-filled from `domain/defaults.ts`; most leagues need no change |
| M10 | Matches | **Add match by hand**: round label (Group A, Group B, Semi Final, Final, or own text), Team A v Team B, optional time and ground | Edit/delete only while not started |
| M11 | Matches | For a later round, admin **picks the two teams by hand** once winners are known | Covers knockout without "Winner of Match N" logic |
| M12 | Scoring | Start match: toss winner + bat/bowl, pick playing players (squad pre-ticked), openers and bowler | Reuse `match-setup.tsx` |
| M13 | Scoring | Ball-by-ball pad (layout in §4.5), wicket sheet, extras sheet, **Undo last ball**, swap batters, change bowler (incl. mid-over), retired hurt / batter returns | Reuse `live-scoring.tsx` |
| M14 | Scoring | Over limit per bowler, no consecutive overs, end of innings, target, auto result (won by runs / wickets) | Reuse `domain/scoring.ts` |
| M15 | Scoring | **Optimistic save + outbox** in `localStorage`, ordered, retried; idempotent ball id + sequence check on server | Tap → screen updates in < 100 ms, no spinner on the pad |
| M16 | Scoring | Save status always visible to scorer (§4.6) | |
| M17 | Scoring | **Continue on another phone**: any admin opens the match and carries on from the last saved ball | Second phone sees exact server state |
| M18 | Scoring | **Two scorers protection**: the server rejects out-of-order balls; the losing phone shows a clear message and reloads | No double counting, ever |
| M19 | Results | **Set result by hand** (escape hatch): Team A won / Team B won / Tie / No result (abandoned) / Walkover to X, + short note ("Rain", "Won on super over", "Kings didn't turn up") | Covers tie decider, rain, walkover, any rule dispute |
| M20 | Guests | `/` home: **Live now** cards, today's matches, results, leagues | Works with zero login |
| M21 | Guests | `/m/[id]`: live score, this over, batters and bowler, need X from Y, result; full scorecard below | Polls every ~3 s while visible (per brief) |
| M22 | Guests | `/t/[id]`: **Matches** tab (grouped by round) and **Table** tab (P, W, L, T, NR, Pts, NRR) | |
| M23 | Platform | Mobile layout at 360 px, `noindex`, production build on Vercel `bom1`, DB indexes | |

### 2.2 Should (build today, release does not wait)

| # | Capability | Why not Must | Fallback if missing |
|---|---|---|---|
| S1 | **Invite link** (7 days, single use) + `/invite/[token]` page | Owner's chosen approach, but M3 covers tomorrow | Organiser creates scorers directly (M3) |
| S2 | List admins, remove/disable an admin | Rarely needed in one day | Change the shared temp password |
| S3 | **React Flow bracket** tab (read-only, derived from matches) | New library, mobile pan/zoom risk; not needed to run a match | Matches tab grouped by round shows the same thing |
| S4 | "Winner/Loser of Match N" as a side of a match, filled in automatically | Logic + edge cases (ties, walkovers) | M11: admin picks teams by hand |
| S5 | **Stats** tab on league: most runs, most wickets, best bowling, highest score, most 4s/6s, best strike rate | Derived; v1 code exists but needs porting | Scorecards show the numbers |
| S6 | `/players/[id]` player page (runs, wickets, matches) | Nice for kids, not needed to run the day | — |
| S7 | `/teams` and `/teams/[id]` public squads + team results | Guests can ask at the ground | — |
| S8 | Reduced overs mid-match + **target set by hand** (rain/time) | Needs care in the chase maths | M19: set result by hand with note |
| S9 | "Create all group matches" button (round-robin pairs inside a group) | Max 6 matches per group; typing by hand takes 2 minutes | Add by hand (M10) |
| S10 | Player of the match (pick one player after the result) | Fun, not essential | Announce at the ground |
| S11 | Guest "Updated 5 s ago" / "Not updating – check your signal" line | Polish | Pull-to-refresh |

### 2.3 Could (only if everything above is tested)

| # | Capability |
|---|---|
| C1 | Super over scored in the app (ball by ball) — Must uses manual tie result instead |
| C2 | Retire at N runs, automatic (kids) — scorer can tap **Retired** by hand today |
| C3 | Share button on match page (WhatsApp text: "Kings 84/3 (8.2) need 23 from 10") |
| C4 | JSON export of all data for the super user (Atlas already keeps the data) |
| C5 | Worm / Manhattan charts, run-rate graph |
| C6 | Team colours/badges on guest pages (if v1 team design ports cleanly) |

### 2.4 Won't (this release)

Email/SMTP, Google login, password reset by email, push notifications, websockets/SSE, PWA install / full offline guest pages,
DLS, automatic draws/seeding, drag-and-drop draw board (retire `draw-board.tsx`), comments/chat, photos/avatars upload,
multi-language UI, quick friendly matches outside a league, CSV export, old v1 Settings page.

---

## 3. Information architecture and navigation

### 3.1 Navigation rules

- **Guest bottom nav (3 items):** `Home` (`/`) · `Leagues` (`/t`) · `Teams` (`/teams`). Signed-in admins see a 4th item: **`Admin`** (`/admin`). Never more than 4.
- **Inside a league** (`/t/[id]`): top tabs **Matches | Table | Bracket | Stats** (Bracket/Stats appear only when S3/S5 ship). Default tab = Matches.
- **One "Score this match" path:** any match page `/m/[id]`, when an admin is signed in, shows a full-width sticky button **"Score this match"** → `/admin/m/[id]`. The admin home lists today's matches with the same button. There is no other way in, and no other name for it.
- **Admin tools live under `/admin`** only. Guest pages never show edit controls except that one button and a small "Edit" link for admins.
- **Login is never forced on guests.** A small "Admin sign in" link sits at the bottom of `/` only.
- Old v1 routes (`/tournaments`, `/matches`, `/players`, `/stats`, `/settings`) redirect to the nearest new page or are removed.

### 3.2 Page list

| Route | Who | Single main purpose | Primary action |
|---|---|---|---|
| `/` | Everyone | **What's happening now**: Live now cards → Today's matches (time order) → Recent results → Leagues | Tap a live card |
| `/t` | Everyone | List the leagues (Fathers, Mothers, Kids) with live count | Open a league |
| `/t/[id]` | Everyone | One league: Matches (by round) \| Table \| Bracket \| Stats | Open a match |
| `/m/[id]` | Everyone | Live score, then scorecard; result when finished | (Admin: **Score this match**) |
| `/teams` | Everyone | All teams grouped by league | Open a team |
| `/teams/[id]` | Everyone | Squad + this team's matches and results | Open a player |
| `/players/[id]` | Everyone | One player's runs, wickets, matches | — |
| `/login` | Admins | Sign in | **Sign in** |
| `/invite/[token]` | Invitee | Choose username + password from an invite link | **Create my account** |
| `/admin` | Admins | **Today**: matches needing a scorer, live matches, next up | **Score** on a match row |
| `/admin/m/[id]` | Admins | Run one match: setup (toss, players) → scoring pad → result. Menu: Set result by hand, Edit match | **The pad** |
| `/admin/t` | Admins | Leagues list | **New league** |
| `/admin/t/[id]` | Admins | League rules + list of matches + add match | **Add match** |
| `/admin/teams` | Admins | Teams list | **Add team** |
| `/admin/teams/[id]` | Admins | Rename team, add/edit/move players | **Add player** |
| `/admin/people` | Admins | Admins list: create admin, invite link, remove | **Add a scorer** |
| `/admin/account` | Admins | Change my password, sign out | **Save password** |

---

## 4. UX rules for non-IT users (testable)

### 4.1 Layout and touch

| Rule | Test |
|---|---|
| Every tap target ≥ **48 × 48 px**; scoring pad keys ≥ **64 px** tall; ≥ 8 px gap between keys | Measure in DevTools at 360 px |
| **No horizontal scroll** at 360 px width on any page (scorecard tables scroll inside their own box only) | Open every route at 360 × 740 |
| **One primary button per screen**, filled colour, bottom of the screen within thumb reach; everything else is secondary/outline | Count filled buttons per screen = 1 |
| Base font ≥ **16 px**; live score ≥ **40 px**; no grey-on-grey text | Visual check |
| Contrast ≥ **7:1** for score, pad keys and save status (sunlight); ≥ 4.5:1 for everything else. Light theme is default on match pages | Contrast checker |
| Forms: one or two fields per screen; numbers use steppers (− 6 +) not keyboards | Review each form |
| Lists in time order; live items first, always | Review `/` and `/admin` |

### 4.2 Confirmations

- **Confirm only destructive or irreversible actions**: delete team/player/match, remove admin, set result by hand, end innings early, abandon match. Confirm button repeats the action ("Delete match", not "OK").
- **Never confirm** a ball. Undo is the safety net, always one tap away.
- After save: a short toast ("Match added"), no dialog.

### 4.3 Plain words

| Don't show | Show instead |
|---|---|
| Tournament (in nav) / division / competition | **League** (e.g. "SR League - Kids") |
| Fixture | **Match** |
| Seed, classification, draw (as a verb) | Don't show |
| Playing XI | **Playing players** |
| Innings | **Batting** ("Kings batting") ; "Innings break" is OK |
| Wd / Nb / Lb / B | **Wide / No ball / Leg bye / Bye** |
| W / Dismissal | **OUT** / "How out?" |
| Striker / Non-striker | **On strike** ● / **Other batter** |
| CRR / RRR | **Run rate** / "Need 23 from 14 balls" (sentence form first) |
| NRR | Keep **NRR**, with a one-line note under the table: "NRR = run rate scored minus run rate conceded. Used when points are equal." |
| Abandoned / No result | **No result** (with reason note) |
| Walkover / Forfeit | **Walkover** ("Kings win – Legends didn't play") |
| Sync, queue, outbox, conflict, 409 | **Saved / Saving / No signal / Someone else is scoring** |
| Auth, session, token, credentials | **Sign in / Sign out / Invite link** |

### 4.4 Loading, empty and error wording

| State | Wording / behaviour |
|---|---|
| Loading | Skeleton shapes, no spinner text. Never a blank white page |
| Empty: no live match | "No match is live right now. Next: Kings v Legends at 10:30." (or "Check back soon.") |
| Empty: league has no matches | Guest: "Matches will appear here soon." Admin: **Add match** button |
| Empty: no stats yet | "Stats appear after the first ball is bowled." |
| Guest poll failing > 15 s | Thin amber bar: "Not updating – check your signal." Clears by itself |
| Page error | "Something went wrong. **Try again**" (button reloads). No stack traces, no codes |
| Login error | "Wrong username or password." / "Too many tries. Wait 10 minutes." |
| Invite expired/used | "This invite link has expired or was already used. Ask the organiser for a new one." |

### 4.5 Scoring pad (scorer screen, top to bottom)

1. **Save status pill** (top right, always visible; §4.6) and **⋮ More** menu (top left).
2. **Score**: `Kings 84/3` (≥ 40 px), `8.2 overs`, and when chasing "Need 23 from 10 balls".
3. **This over**: ball chips (`1 · 4 · Wd · 0 · OUT`).
4. **Batters** (on strike marked ●, runs/balls) and **Bowler** (overs-runs-wickets). Tapping a name opens "Change batter/bowler".
5. **Pad** (4 columns, sticky at bottom, thumb zone):

| Row | Col 1 | Col 2 | Col 3 | Col 4 |
|---|---|---|---|---|
| 1 | **0** | **1** | **2** | **3** |
| 2 | **4** (green) | **6** (gold) | **OUT** (red, spans 2 columns) | |
| 3 | Wide | No ball | Bye | Leg bye |
| 4 | **↶ Undo last ball** (spans 2) | Swap batters | More… (5 runs, retired, change bowler, end batting, set result) |

- One tap = one ball for runs 0–6. OUT and the extras open a bottom sheet with big choices (how out → who → fielder; extras → runs 0–6). Sheet has **Save ball** as its single primary button.
- After an over: the pad is replaced by "Choose the next bowler" (big name tiles; bowlers over their limit or who bowled the last over are greyed with the reason).
- After a wicket: "Who comes in?" (big name tiles), then the pad returns.
- **Undo last ball** always works, including across over/innings boundaries, and shows a toast: "Removed: 4 runs to Kasun".
- Haptic tick (where supported) on every saved tap.

### 4.6 Save status shown to the scorer

| State | Pill | Extra |
|---|---|---|
| All balls on the server | **✓ Saved** (green) | — |
| Sending (< 3 s) | **Saving…** (grey) | Pad stays usable; never blocks |
| No signal / retrying | **No signal – 3 balls will send** (amber, count updates) | Keep scoring. Banner: "Keep scoring. Balls send when signal returns." |
| Pending > 2 min | Amber pill pulses | "Don't close this page until it says Saved." |
| Server rejected (someone else scored) | **Someone else is scoring** (red) | Sheet: "Another phone is scoring this match. **Use the latest score**" (reloads from server) |
| Leaving page with unsent balls | Browser "leave page?" prompt | — |

---

## 5. Tournament-day runbook (organiser)

### 5.1 Tonight (2026-12-12)

| # | Step | Done when |
|---|---|---|
| 1 | Open the production link, sign in as `admin`, **change the password** (`/admin/account`) | New password works; old one fails |
| 2 | Check each team and squad against the posters (`/admin/teams`). Fix spellings, add missing players | 9 teams, every poster name present once |
| 3 | Check each league's rules (overs, players per side, max overs per bowler, wide value, last batter alone) | Fathers, Mothers, Kids rules agreed with captains |
| 4 | Add group matches for each league (`/admin/t/[id]` → **Add match**), with times and ground | Every first-round match listed in time order |
| 5 | Create scorer accounts (`/admin/people` → **Add a scorer**, or invite link if S1 ships). Send each parent their login on WhatsApp | Each scorer has signed in once on their own phone |
| 6 | Practice: one scorer scores 1 test over on a **"Test" league**, tries Undo, turns mobile data off and on. Delete the test league after | Scorer saw "No signal – will send" turn into "Saved" |
| 7 | Post the home link in the parents' WhatsApp group: "Live scores for tomorrow: <link>. No login needed." | Link opens on an old phone |
| 8 | Print or write a **paper tally sheet** per match (runs per over) as a backup | One sheet per match |

### 5.2 Tomorrow morning and during the day

| When | What |
|---|---|
| Before the first match | Open `/admin`. Assign a scorer to each match (tell them on WhatsApp: "You score Kings v Legends, Ground 1"). Scorer opens the match → **Score this match** → toss → players |
| Each match | Scorer keeps the phone on charge if possible, screen brightness up. Second person keeps the paper tally per over |
| After a group round | Check the **Table** tab. Organiser decides who goes through, then **Add match** for Semi Final / Final and picks the two teams |
| End of day | Check every match shows a result. Post the league table screenshots on WhatsApp |

### 5.3 When things go wrong

| Problem | What to do |
|---|---|
| **Phone dies / battery** | Another admin signs in on their phone, opens the same match → **Score this match**. It continues from the last saved ball. Compare with the paper tally and re-enter any missing balls |
| **Network drops** | Keep scoring. The pill says "No signal – N balls will send". **Don't close the page or clear the browser.** Balls send when the signal returns |
| **Wrong ball entered** | Tap **Undo last ball** (repeat to go back further), then enter the right ball |
| **Wrong batter/bowler** | Tap the name → choose the right player |
| **Two people scoring the same match** | The second phone shows "Someone else is scoring". Agree who scores; the other closes the page |
| **Player missing from squad** | Match setup → **Add guest player** (name only) |
| **Rain / short of time** | Before it starts: edit the match overs. During: if S8 shipped, change overs and set the target; otherwise finish with **Set result by hand** + note ("Rain – Kings won on run rate") |
| **Tie** | Play a super over at the ground, then **Set result by hand** → winner + note "Won super over" (or "Tie" if the organiser says so) |
| **Team doesn't turn up** | **Set result by hand** → Walkover to the other team |
| **Match abandoned** | **Set result by hand** → No result + reason |
| **App/server down** | Score on paper. After it's back, enter the result by hand (M19) so the table stays correct. Call the developer |
| **Forgot password** | Super admin sets a new temporary password for that scorer (or creates a new scorer) |

---

## 6. Success criteria for tomorrow (measurable)

| # | Criterion | Target | How measured |
|---|---|---|---|
| 1 | Matches with a result recorded in the app | **100 %** of matches played | `/t/[id]` lists no unfinished matches at end of day |
| 2 | Matches scored ball by ball in the app (not just result by hand) | **≥ 80 %** | Count matches with balls vs manual results |
| 3 | Balls lost or double counted | **0** | Final scores match paper tallies |
| 4 | Scorer tap → screen updated | **< 100 ms**, no spinner on pad | Manual test on a mid-range Android |
| 5 | Ball reaches server on 4G (p95) | **< 2 s** | Vercel logs / outbox timestamps |
| 6 | Guest sees a ball after it's saved | **≤ 10 s** | Two phones side by side |
| 7 | Guest home page first load on 4G | **< 3 s** | Lighthouse mobile / real phone |
| 8 | Viewers without errors | 300 concurrent, no 5xx | Vercel dashboard; Atlas M0 stays under connection limit |
| 9 | New scorer can score an over after a 2-minute briefing | **≥ 4 of 5** scorers need no further help | Ask scorers at lunch |
| 10 | Organiser adds a match | **< 60 s** | Stopwatch tonight |
| 11 | Developer interventions needed during the day | **0** data fixes in the database | Incident notes |
| 12 | Security | No guest can perform any admin action; super password changed before the day | Tester check (M5) + runbook step 1 |
