# SR Cricket v2: Business Rules

**Owner:** Business Analyst. **Date:** 2026-12-12. **Applies to:** tournament day 2026-12-13.
Reads with `00-BRIEF.md` (fixed decisions win over anything here). Every rule has an ID; developers cite it in code comments and tests, the tester cites it in bug reports. "MUST" = blocking for tomorrow, "SHOULD" = do it if time allows.

---

## 1. Entities and invariants

| ID | Entity | Invariants |
|---|---|---|
| R-ENT-01 | **User** (admin) | `username` unique, case-insensitive, 3–30 chars `[a-z0-9._-]`; password ≥ 8 chars, stored only as bcrypt hash. Role `super` or `admin`. Exactly one `super` (`admin`, from env); it cannot be deleted, disabled or renamed; it can change its own password. |
| R-ENT-02 | **Invite** | Random token (≥ 128 bits), stored hashed. Expires 7 days after creation. Single use: once redeemed it is dead even if not expired. Redeeming creates an `admin` user. An admin may revoke an unused invite. |
| R-ENT-03 | **Session** | Signed JWT cookie, 30 days. Disabling/deleting a user makes their next admin request fail (server re-checks the user exists). |
| R-ENT-04 | **Team** | Global (not per tournament). Name unique, case-insensitive, trimmed. Short name 2–4 letters (suggested). Can be in many tournaments. Delete only if it is in no match; otherwise refuse with "This team has matches". |
| R-ENT-05 | **Player** | Has exactly **one** `teamId` (required). Name unique **within the team** (case-insensitive); the same name in another team is a different person. Optional `isGuest` flag (added on the day). Delete only if the player never appeared in a playing list; otherwise refuse. |
| R-ENT-06 | Player move | Moving a player to another team changes `teamId` (never two teams). Refused while the player is in the playing list of a match that is `toss`, `live` or `innings-break`. Past scorecards keep showing them (they store player ids per match). |
| R-ENT-07 | **Tournament** | Name unique. Holds a set of team ids, the default match rules (§2), points rules, status. A team can be removed from a tournament only if it is in none of its matches. |
| R-ENT-08 | **Match** | Belongs to one tournament. `matchNo` = 1, 2, 3… within the tournament, assigned on create, never reused or renumbered. Stage label (Group A / Group B / Quarter Final / Semi Final / Final / free text). Each side is either a team or a source `{Winner|Loser of Match N}` where N is an earlier match of the **same tournament**. Both sides can't be the same team; no loops (a match can't depend on itself, directly or indirectly). Both teams must be in the tournament. |
| R-ENT-09 | Playing list | Per side, chosen from that team's players before the toss is saved: min 2, max `playersPerSide`. Sides may differ in size (warn, allow). A guest player is created as a new player **in that team** (R-ENT-05), never borrowed from another team. A guest may be added until that side's innings has ended. |
| R-ENT-10 | **Innings** | Innings 1 and 2; super over innings 3 and 4 (§4). Holds batting/bowling team, `oversLimit` (may be reduced), `target` (innings 2/4), current crease (striker, non-striker, bowler), status, end reason. |
| R-ENT-11 | **Ball** | Immutable. `id` (client UUID), `seq` (1..n, contiguous per innings), crease before the ball (striker, non-striker, bowler), `batRuns`, extras, optional wicket, `freeHit`, `delivery` (true for a real delivery, false for a crease event such as a retirement — see R-SCO-30). Every total is derived from balls; nothing is stored as a running total. |

### 1.1 Match status machine (R-MST)

```
scheduled ──toss saved──▶ toss ──openers+bowler picked──▶ live(inn 1)
live(inn 1) ──innings ends──▶ innings-break ──openers+bowler picked──▶ live(inn 2)
live(inn 2) ──innings ends──▶ completed            (tie in a knockout → live(super over) → completed)
scheduled ──▶ walkover           scheduled|toss|live|innings-break ──▶ abandoned
```

| ID | Rule |
|---|---|
| R-MST-01 | A match can leave `scheduled` only when both sides are resolved to real teams (no unresolved "Winner of Match N"). |
| R-MST-02 | `toss` stores toss winner + decision (bat/bowl) and both playing lists. Undo from `toss` → `scheduled` is allowed while no ball exists. |
| R-MST-03 | Innings 2 target is set when innings 1 ends: `target = innings1 runs + 1` unless the admin sets a revised target (R-RES-07). |
| R-MST-04 | `completed`, `abandoned`, `walkover` are final but **reversible** by an admin: Undo last ball (reopens to `live`) or "Undo result" (abandoned/walkover → previous status). Reversal clears result and player of the match and triggers R-BRK-04. |
| R-MST-05 | Only admins change status. Guests never see status-changing controls. |

### 1.2 Tournament status (R-TST)

| ID | Rule |
|---|---|
| R-TST-01 | `draft` (being set up, visible to guests as "Coming up") → `live` (automatically when its first match reaches `toss`) → `completed` (admin taps "Finish tournament"; the app suggests it when the Final is completed). Admin can reopen `completed` → `live`. |
| R-TST-02 | Rules (§2) can be edited at any status; edits apply only to matches that have not left `scheduled`. |

---

## 2. Match rules config (R-CFG)

Rules are set per tournament and **copied into each match when it is created**. A match's copy can be overridden until its first ball; after that only R-CFG-10 changes are allowed.

| ID | Setting | Default | Allowed | Per-match override |
|---|---|---|---|---|
| R-CFG-01 | Overs per innings | **6** | 1–20 | Yes (and reduce mid-match, R-CFG-10) |
| R-CFG-02 | Players per side (max in playing list) | **8** | 2–11 | Yes |
| R-CFG-03 | Max overs per bowler | **Auto = ceil(overs ÷ 5)** (6 overs → 2) | 1–overs, or Auto | Yes |
| R-CFG-04 | Wide runs (penalty) | 1 | 0–2 | Yes |
| R-CFG-05 | No-ball runs (penalty) | 1 | 0–2 | Yes |
| R-CFG-06 | Free hit after a no-ball | On | On/Off | Yes |
| R-CFG-07 | Last batter may bat alone | **Off** | On/Off | Yes — hide the toggle until gap G-03 is fixed |
| R-CFG-08 | Retire at N runs (retired not out) | **Off** | Off or 10–100 (suggest 20 for Kids) | Yes |
| R-CFG-09 | Balls per over | 6 | fixed (not editable) | No |
| R-CFG-10 | Mid-match changes | Admin may reduce `oversLimit` of the innings in progress or not yet started (never below overs already started) and set a revised target. Auto bowler limit is recomputed from the new overs limit. | | |
| R-CFG-11 | Feasibility check | On save: `maxOversPerBowler × playersPerSide ≥ overs` else show "Not enough bowlers for N overs". | | |
| R-CFG-12 | Points | Win 2, Tie 1, No result 1, Loss 0, Walkover win 2 / loss 0 | each 0–5 | No (tournament only) |

---

## 3. Scoring rules (R-SCO)

### 3.1 Deliveries and runs

| ID | Rule |
|---|---|
| R-SCO-01 | **Legal** delivery = not a wide and not a no-ball. Only legal deliveries count towards the over (6) and the bowler's balls. |
| R-SCO-02 | **Wide**: team gets `wideRuns` + any runs run (or 4 for a wide boundary), all recorded as *wides*, all charged to the bowler, **not** a ball faced by the striker, no runs to the batter. Re-bowled. |
| R-SCO-03 | **No-ball**: team gets `noBallRuns` as a no-ball extra (charged to the bowler) **plus** runs off the bat (credited to the batter **and** charged to the bowler) **or** byes/leg-byes run (extras, not charged to the bowler). Counts as a ball faced. Not legal; re-bowled. |
| R-SCO-04 | **Byes / leg-byes**: team extras, not the batter's, not charged to the bowler, ball faced counts, legal ball (bowler gets a dot). Byes and leg-byes can't be combined with bat runs. |
| R-SCO-05 | **Bat runs** 0–6 (and 5/7 for overthrows) to the striker; 4 and 6 count as fours/sixes only when `batRuns` is exactly 4 or 6. |
| R-SCO-06 | Penalty runs: SHOULD be supported only as "+5 penalty" to the batting team; not charged to anyone. |
| R-SCO-07 | Team total = bat runs + all extras. Bowler conceded = bat runs + wides + no-ball penalty. |

### 3.2 Strike rotation and crease

| ID | Rule |
|---|---|
| R-SCO-08 | Runs **physically run** = bat runs (except boundaries) + byes + leg-byes + (wides − wide penalty). If odd → batters swap ends. A boundary 4/6 does not swap. Overthrow totals (5, 7) swap because they are odd. |
| R-SCO-09 | After the **6th legal ball** the batters swap ends and the bowler is cleared (next bowler must be picked). A wide/no-ball never ends an over. |
| R-SCO-10 | Wicket: the dismissed batter's end is empty; the scorer picks the new batter from R-SCO-14. **Caught**: the new batter is always on strike (Law 18.11, 2022) unless the over just ended. **Run out**: completed runs count; the app proposes the empty end from R-SCO-08 and the scorer can tap "Swap" before the next ball. |
| R-SCO-11 | **Swap strike**, **change batter** (to another eligible batter) and **change bowler** between deliveries are crease edits: they never create a delivery and never change totals. |
| R-SCO-12 | **Change bowler mid-over** (injury): the new bowler bowls the remaining balls; each bowler is credited with the balls they bowled. The replacement can't be the bowler of the previous over or a bowler at their limit. The bowler who **finishes** the over can't bowl the next over. No maiden is credited for a split over. |
| R-SCO-13 | Same bowler can **never** bowl two consecutive overs (hard block). |
| R-SCO-14 | **Eligible new batter** = in the batting side's playing list, not out, not at the crease, not retired. A retired (not out / hurt) batter is offered **only when no one else is left**, in the order they retired; they resume their own score. |
| R-SCO-15 | **Max overs per bowler**: a bowler may not *start* an over once they have bowled in `maxOversPerBowler` different overs (a part over counts as a full over for the limit). If no eligible bowler exists, the scorer may override after a confirm ("Allow extra over?"); consecutive overs are never allowed. |
| R-SCO-16 | Last batter alone (R-CFG-07 on): when exactly one batter is available, they bat with **no non-striker**, are always on strike (no swaps on odd runs or end of over) and can be run out at either end. |

### 3.3 Wickets

| ID | Dismissal | Counts as team wicket | Credited to bowler | Fielder credit | Possible off wide | Off no-ball / free hit |
|---|---|---|---|---|---|---|
| R-SCO-17 | Bowled | Yes | Yes | — | No | No |
| R-SCO-18 | Caught | Yes | Yes | catch (bowler if c&b) — required | No | No |
| R-SCO-19 | LBW | Yes | Yes | — | No | No |
| R-SCO-20 | Stumped | Yes | Yes | stumping (keeper) — required | **Yes** | No |
| R-SCO-21 | Hit wicket | Yes | Yes | — | **Yes** | No |
| R-SCO-22 | Run out (striker or non-striker) | Yes | **No** | run-out — optional | Yes | **Yes** |
| R-SCO-23 | Retired out | Yes | No | — | n/a (not a delivery) | n/a |
| R-SCO-24 | Retired hurt / Retired not out (R-CFG-08) | **No** | No | — | n/a | n/a |

| ID | Rule |
|---|---|
| R-SCO-25 | Bowled, caught, LBW, stumped, hit wicket: `batRuns` must be 0 (no runs on a dismissal ball, except completed runs on a run out). |
| R-SCO-26 | The non-striker can only be run out, retired, or obstructing. Obstructing and timed out are hidden under "More"; they count as wickets, not to the bowler. |
| R-SCO-27 | **Free hit** (R-CFG-06 on): the delivery after a no-ball. On it the striker can only be out run out (or obstructing). If the free-hit delivery is itself a wide or no-ball, the next delivery is also a free hit. Shown as a big "FREE HIT" banner. |
| R-SCO-28 | **Retire at N** (R-CFG-08): after a ball takes the striker or non-striker to ≥ N, the app prompts "Kasun has 20, retire?" (scorer confirms; default Yes). Recorded as *Retired not out* (R-SCO-24). A batter retires this way at most once per innings. |
| R-SCO-29 | **Retired hurt** may happen any time between deliveries; it is not a wicket; the batter may return under R-SCO-14. Scorecard shows "retired hurt" only while they have not returned. |
| R-SCO-30 | Retirements (all three kinds) are **crease events** (`delivery: false`): they don't consume a legal ball, don't add a ball faced, don't change the bowler's figures, can happen mid-over. |

### 3.4 Innings end

| ID | Rule |
|---|---|
| R-SCO-31 | An innings ends at the first of: (a) `oversLimit × 6` legal balls; (b) **all out**: wickets ≥ playing − 1 (or ≥ playing with last batter alone); (c) **target reached** (innings 2/4): total ≥ target, immediately, even on a wide/no-ball mid-over; (d) **no batters available** because the remaining batters are retired and can't return (scorer confirms; treated as all out); (e) admin "End innings" with a reason. |
| R-SCO-32 | "Playing" = size of that side's playing list **at the moment** (guests included). |

### 3.5 Undo and corrections

| ID | Rule |
|---|---|
| R-SCO-33 | **Undo last ball** (admin only, one tap + confirm showing "Undo: 4 by Kasun off Mangala?") removes the last entry (delivery or crease event) of the current innings and restores the **exact crease before it** (striker, non-striker, bowler stored on that entry), free-hit state, over/ball count, and innings/match status. |
| R-SCO-34 | Undo reaching back across boundaries: if innings 2 has no entries, Undo returns to `innings-break` (openers cleared); the next Undo removes innings 1's last ball and reopens it. Undo on a `completed` match reopens it (R-MST-04). Undo has no depth limit. |
| R-SCO-35 | A past ball can't be edited in place: undo back to it and re-enter. Crease edits (R-SCO-11) after the last ball are lost by Undo (the crease returns to the stored one). |

### 3.6 Gaps in current domain code (ordered by importance for tomorrow)

| Gap | Where | Problem | Required fix |
|---|---|---|---|
| **G-01** | `deriveInnings`, `BallEvent`, `validateBall` | Retirements (hurt / out / retire-at-N) can only be recorded as a `BallEvent`, so they **consume a legal ball** (test "retired hurt" proves legalBalls=3) and add a ball faced. | Add `delivery?: false` (R-SCO-30): skip legal-ball, balls-faced, bowler and over accounting for such entries. |
| **G-02** | `MatchRules`, `DISMISSAL_KINDS`, `countsAsWicket` | No `retireAtRuns` setting and no "retired not out" kind (kids rule R-CFG-08). | Add `retireAtRuns: number \| null` and kind `retired-not-out` (not a wicket, like retired hurt). |
| **G-03** | `validateBall`, `creaseAfterBall`, `BallEvent.nonStrikerId`, `deriveInnings` (`bat(b.nonStrikerId)`) | Last batter alone is impossible: validation demands two batters, crease swaps a null partner, type requires a non-striker. | Allow `nonStrikerId: null` when `lastManStands` and one batter left; never swap; skip `bat(null)`. Until fixed, hide R-CFG-07. |
| **G-04** | `deriveResult` | Ignores `second.summary.target`, so a **revised/manual target** (reduced overs) gives the wrong winner/margin. No guard that innings 2 is complete. | Chasing side wins if runs ≥ target; tie if runs = target − 1; else first side wins by (target − 1 − runs). |
| **G-05** | `deriveInnings` (`overs` map keyed by first bowler), `blockedBowlers` | Mid-over bowler change: `lastOverBowlerId` is the over's **first** bowler, so the bowler who finished it is not blocked; maiden credited to the first bowler for a split over; `blockedBowlers` doesn't block the previous over's bowler during a mid-over change; quota uses `legalBalls ≥ max×6` instead of "overs started" (R-SCO-15). | Track bowler per ball within an over; block the finishing bowler; no maiden on split overs; count distinct overs per bowler. |
| **G-06** | `types.ts` `MatchStatus`, `MatchResult`; `pointsTable` | No `toss` or `walkover` status; result can't express walkover, awarded match, abandoned-with-reason, or tie decided by super over/admin (`decidedBy`, `reason`). `pointsTable` can't score a walkover. | Extend types per §4; walkover = win/loss points, excluded from NRR. |
| **G-07** | `aggregatePlayerStats`, `pointsTable`, `summarizeInnings` | Iterate **all** innings: super-over innings (3/4) would pollute player stats and NRR. | Only innings 1–2 for stats, table and NRR. |
| **G-08** | (missing) | No helper for eligible new batters / returning retired batters (R-SCO-14), nor "no batters available" end (R-SCO-31d); `isAllOut` counts wickets only. | Add `availableBatters(summary, playingList)`; derive end condition (d). |
| **G-09** | `BatterCard.retiredHurt` | Never cleared when the batter returns → scorecard shows "retired hurt" for a batter who came back and is not out. | Clear when the player reappears at the crease. |
| **G-10** | `validateBall` | Allows bat runs on bowled/caught/LBW/stumped/hit wicket (R-SCO-25); `WIDE_DISMISSALS` lacks `hit-wicket` (R-SCO-21). | Add both checks. |
| **G-11** | `leaderboard` | No "most fours" board (brief requires it); min-ball thresholds 20 (SR) / 12 (economy) are too high for 5–6-over cricket. | Add `fours`; defaults SR ≥ 10 balls, economy ≥ 6 legal balls (R-STA-12). |
| **G-12** | `defaultMatchRules(10, 11)` | Club defaults, not family defaults. | Default 6 overs, 8 players (R-CFG-01/02). |
| **G-13** | `pointsTable` | Final tie-break is `teamId` (random to users); no head-to-head; manual end "no batters" not charged full overs; revised-target NRR not adjusted (R-TBL-05). | Tie-break by head-to-head then name; see §5. |
| **G-14** | (missing) | No pure undo/crease-restore helper; v1 did it in `src/server/services/matches.ts` `undoLastBall`. | Port into domain so the browser (optimistic UI) and server share it (R-SCO-33/34). |

---

## 4. Results (R-RES)

| ID | Rule |
|---|---|
| R-RES-01 | **Win by runs** (side batting first): margin = innings-1 runs − innings-2 runs ("Stars won by 12 runs"). With a revised target: (target − 1) − innings-2 runs. |
| R-RES-02 | **Win by wickets** (chasing side): margin = (playing − 1 − wickets lost), or (playing − wickets lost) with last batter alone; "playing" = chasing side's playing list size (R-SCO-32). Show balls left: "Kings won by 3 wickets (7 balls left)". |
| R-RES-03 | **Tie**: chasing side ends with exactly target − 1. **Group/league match**: stays a tie (tie points). **Knockout** (any match another match depends on, or stage QF/SF/Final): needs a winner → super over (R-RES-04) or admin decision with reason (R-RES-05). |
| R-RES-04 | **Super over**: innings 3/4, 1 over each, max 2 wickets (scorer picks 3 batters), the side that batted second bats first, any one bowler (match bowling limits don't apply), target = runs + 1. If tied again → R-RES-05. Super-over balls are excluded from player stats and NRR; the match result stays "tie" with `decidedBy: super-over` and the super-over winner. |
| R-RES-05 | **Admin decision**: admin picks the winner + reason from a list (Bowl-out, Coin toss, Fewer wickets lost, Other + text). Shown as "Tie — Stars won the bowl-out". |
| R-RES-06 | **Abandoned / no result**: admin taps "Abandon" with a reason (Rain, Time, Light, Other). Result = no result; NR points to both; excluded from NRR; balls already bowled still count in player stats. Alternatively the admin may **award** the match (winner + reason): win/loss points, excluded from NRR. |
| R-RES-07 | **Reduced overs / revised target**: admin reduces overs (R-CFG-10). For innings 2 the app suggests `target = floor(R1 × O2 ÷ O1) + 1` (R1 innings-1 runs, O1/O2 overs available to each side) and the admin may type any target ≥ 1. The scorecard shows "Target 41 from 5 overs (revised)". |
| R-RES-08 | **Walkover**: from `scheduled` only; admin picks the side that turned up. Win points / loss points; no innings; excluded from NRR; no stats. "Kings won (walkover)". |
| R-RES-09 | **Player of the match**: optional, admin picks any player from either playing list once the match is completed (editable later). App suggests the top by impact = runs + 20 × wickets + 10 × (catches + stumpings + run-outs); tie → winning side, then more runs. |
| R-RES-10 | The result is recomputed from balls whenever a ball is added/undone; manual decisions (R-RES-05/06/08) are cleared by Undo/"Undo result". |

---

## 5. Tournament rules: table, NRR, qualification, bracket

| ID | Rule |
|---|---|
| R-TBL-01 | **Points**: win 2, tie 1, no result/abandoned 1, loss 0, walkover win 2 / loss 0, awarded win 2 / loss 0 (R-CFG-12). Confirmed. |
| R-TBL-02 | A table is built **per group** (matches with the same group stage label, e.g. "Group A"); if a tournament has no group labels, one table over all non-knockout matches. Knockout matches never count. Only `completed`, `abandoned`, `walkover` matches count; live matches don't. |
| R-TBL-03 | Columns: P, W, L, T, NR, Pts, NRR (3 decimals, signed: +1.250). P counts every counted match. |
| R-TBL-04 | **NRR** (ICC) = (total runs scored ÷ total overs faced) − (total runs conceded ÷ total overs bowled). Overs = legal balls ÷ 6 (4.3 overs = 4.5). If a side is **all out** (incl. R-SCO-31d), it is charged its innings' full `oversLimit` (the revised one if reduced). |
| R-TBL-05 | NRR includes completed results and ties; **excludes** no result, abandoned, walkover, awarded matches and super-over innings. SHOULD: with a revised target, the side batting first is credited with (target − 1) runs from the chasing side's overs limit (ICC); if not built, use actual figures. |
| R-TBL-06 | **Sort**: points ↓, NRR ↓, wins ↓, head-to-head (winner of the match between the two tied teams), then team name A–Z. Rows still level after NRR show a "Level" badge so admins notice. |
| R-TBL-07 | **Qualification is human**: the app only *suggests* (highlights the top N, N chosen in the round's "Pick teams" screen). The admin fills next-round slots with any team or "Winner/Loser of Match N"; picking a team outside the top N shows a warning but is allowed. |
| R-BRK-01 | When a match result is recorded, every later match side defined as "Winner of Match N" / "Loser of Match N" is filled automatically with the real team. Tie decided by super over/admin → that winner. |
| R-BRK-02 | No result / abandoned in a knockout: no auto-fill; the slot shows "Winner of Match N (to be decided)" and the admin picks the team with a reason. |
| R-BRK-03 | The React Flow bracket is read-only and derived: columns by round order, edges from Winner/Loser sources. |
| R-BRK-04 | **Correction**: if Match N's result changes or is undone, a dependent match that is still `scheduled` is re-filled (or reverts to "Winner of Match N"). If the dependent match has already reached `toss` or later, nothing changes automatically: the admin sees a red warning on both matches ("Match 7 started with Stars but Match 5 is now won by Kings — fix by hand"). |

---

## 6. Stats definitions (R-STA)

Stats are derived from balls of innings 1–2 of every match in a non-`scheduled` status (live included, so leaderboards update in real time). Scope: per tournament (default) and all-time on the player page.

| ID | Stat | Definition |
|---|---|---|
| R-STA-01 | Runs | Sum of `batRuns` credited to the batter. |
| R-STA-02 | Balls faced | Legal balls + no-balls faced as striker (wides excluded). |
| R-STA-03 | 4s / 6s | Balls with `batRuns` exactly 4 / 6. |
| R-STA-04 | Strike rate | runs ÷ balls × 100, 1 decimal; "–" if 0 balls. |
| R-STA-05 | Innings / not outs | An innings = appeared at the crease (incl. never facing). Not out = not dismissed (retired hurt / retired not out = not out; retired out = out). |
| R-STA-06 | Highest score | Max runs in one innings, shown with `*` if not out (`34*`). Equal runs: not-out version wins. |
| R-STA-07 | Average | runs ÷ dismissals; "–" if never out. |
| R-STA-08 | Wickets | Dismissals credited to the bowler (R-SCO-17..21). |
| R-STA-09 | Overs / runs conceded | Overs = legal balls as `O.B` (e.g. 3.2). Conceded = bat runs + wides + no-ball penalty. |
| R-STA-10 | Economy | conceded ÷ (legal balls ÷ 6), 2 decimals. |
| R-STA-11 | Best bowling | Best single-innings figures `W/R`: most wickets, then fewest runs. |
| R-STA-12 | Fielding | Catches (incl. c&b to the bowler), stumpings, run-outs (only when a fielder was recorded). |

**Leaderboards** (top 10, per tournament). Final tie-break always player name A–Z.

| ID | Board | Value | Tie-break |
|---|---|---|---|
| R-STA-13 | Most runs | runs | fewer balls faced |
| R-STA-14 | Most wickets | wickets | fewer runs conceded |
| R-STA-15 | Best bowling | best figures | fewer runs |
| R-STA-16 | Highest score | HS | not out first |
| R-STA-17 | Most sixes / Most fours | 6s / 4s | fewer balls faced |
| R-STA-18 | Best strike rate (min **10** balls) | SR | more runs |
| R-STA-19 | Best economy (min **6** legal balls) | economy (lower first) | more wickets |
| R-STA-20 | Most fielding dismissals | ct + st + ro | more catches |

---

## 7. Concurrency and connectivity (R-SYNC)

| ID | Rule |
|---|---|
| R-SYNC-01 | Every scoring write (ball, crease event, crease edit, undo, innings start/end) carries a client-generated **id** (UUID) and the **expected version** (`seq` of the last entry the client has, or the match version). |
| R-SYNC-02 | **Idempotent**: a write whose id is already stored returns success with the current state and changes nothing (safe retries after a timeout). |
| R-SYNC-03 | **Ordered**: a write whose expected version ≠ server version is rejected (409) with the server's current state. The server never merges or re-orders. |
| R-SYNC-04 | The scorer's screen applies each ball instantly (optimistic, using the same domain code) and queues it in a per-match **outbox** in `localStorage`; the outbox sends in order, retries with backoff, survives reload/app close. A status chip shows "Saved", "Saving 2…" or "Offline – 3 balls waiting". |
| R-SYNC-05 | Undo of a ball still in the outbox removes it locally (no server call). Undo of a saved ball is a normal ordered write. |
| R-SYNC-06 | **On conflict** (409): the outbox stops; a full-screen message says "This match was changed on another phone. Your last N balls were not saved." with the unsaved balls listed (e.g. "2.3: 4 by Kasun") and one button "Load latest score". Nothing is auto-resent. |
| R-SYNC-07 | **Handover**: any admin can open "Score this match" on another phone; it loads the server state (last ball, crease, over). The page shows "Last saved: over 3.2, 1 min ago, by Pramuditha". SHOULD: if another device wrote within the last 2 minutes, warn "Someone is scoring on another phone. Take over?"; after takeover the old phone's next write gets 409 (R-SYNC-06). |
| R-SYNC-08 | Pending balls on a dead phone exist only on that phone; when it comes back online its outbox will conflict (R-SYNC-06) if scoring continued elsewhere, so the human compares the listed balls. |
| R-SYNC-09 | Guests receive data only via the public read-only JSON (polled ~3 s while visible) and never see unsaved outbox balls. |

---

## 8. Acceptance criteria (tester checklist)

Format: **Given / When / Then**. Default setup unless stated: 6 overs, 6-a-side playing lists, max 2 overs per bowler, wide 1, no-ball 1, free hit on, last batter alone off.

**Auth and roles**
- **AC-01** Given no session, When a guest opens home, a tournament, a live match, a scorecard, the table, stats, Then all render read-only with no admin buttons. (R-MST-05)
- **AC-02** Given no session, When any admin Server Action or write route is called directly (curl/devtools), Then it returns 401/redirect and the DB is unchanged. Repeat for add ball, undo, create team, invite. (Brief §2)
- **AC-03** Given the super admin, When logging in as `admin` with the seeded password, Then the admin home opens; When trying to delete or disable `admin`, Then it is refused. (R-ENT-01)
- **AC-04** Given 10 wrong passwords for one username from one IP within 10 minutes, When an 11th attempt is made (even correct), Then it is refused with "Too many tries, wait a few minutes".
- **AC-05** Given an admin creates an invite, When the link is opened and a username + password chosen, Then a new admin can log in; When the same link is opened again, Then it says "This invite was already used". (R-ENT-02)
- **AC-06** Given an invite created 7 days + 1 minute ago, When it is opened, Then "This invite has expired" and no user is created. (R-ENT-02)
- **AC-07** Given user `Kasun` exists, When another user `kasun` is created, Then it is refused (case-insensitive). (R-ENT-01)

**Teams, players, tournaments, matches**
- **AC-08** Given Thanura is in SR Ninjas, When an admin adds a player "Thanura (F)" to SR Stars, Then both exist as different people; When admin adds "thanura" again to Ninjas, Then refused (duplicate in team). (R-ENT-05)
- **AC-09** Given a player in Stars, When moved to Kings, Then they appear only in Kings' squad (never both). Given they are in a live match's playing list, Then the move is refused. (R-ENT-06)
- **AC-10** Given a tournament with Stars, Kings, Legends, When "Create all group matches" runs for a group of those 3, Then exactly 3 matches exist (each pair once), numbered 1–3. (R-ENT-08)
- **AC-11** Given Match 4 "Winner of Match 1 vs Winner of Match 2", When starting it before both results exist, Then "Start match" is disabled with "Waiting for Match 1". (R-MST-01)
- **AC-12** Given a match whose side A is Stars, When side B is set to Stars, Then refused; When Match 2's side is set to "Winner of Match 3" while Match 3 depends on Match 2, Then refused (loop). (R-ENT-08)
- **AC-13** Given the tournament default is 6 overs, When one match is changed to 4 overs before its first ball, Then only that match uses 4 overs. After the first ball the override fields are locked except "Reduce overs". (R-CFG §2)

**Scoring**
- **AC-14** Given striker A, non-striker B, When A scores 1, Then B is on strike; When the 6th legal ball is a single, Then A faces the next over and the scorer must pick a new bowler. (R-SCO-08/09)
- **AC-15** Given 5 legal balls bowled, When a wide is bowled, Then the over shows 0.5 still, team +1, bowler +1 run, striker balls faced unchanged. (R-SCO-02)
- **AC-16** Given a no-ball hit for 4, Then team +5, batter +4 runs and +1 ball faced, bowler +5 conceded, no legal ball, and the next ball shows "FREE HIT". (R-SCO-03/27)
- **AC-17** Given a free hit, When the scorer tries "Bowled" or "Caught", Then refused; "Run out" is accepted. Given the free-hit ball is a wide, Then the next ball is still a free hit. (R-SCO-27)
- **AC-18** Given 2 leg-byes, Then team +2 extras, batter 0 runs +1 ball, bowler 0 conceded (dot). (R-SCO-04)
- **AC-19** Given a catch, When recording it without choosing the fielder, Then refused "Who took the catch?"; with the fielder, Then wicket to the bowler, catch to the fielder, the new batter takes strike. (R-SCO-18/10)
- **AC-20** Given a run out of the non-striker after 1 completed run, Then team +1, wicket not credited to the bowler, and the app proposes the new batter's end; the scorer can swap before the next ball. (R-SCO-10/22)
- **AC-21** Given Mangala bowled over 3, When picking the bowler for over 4, Then Mangala is shown disabled "Bowled the last over". (R-SCO-13)
- **AC-22** Given max 2 overs, When a bowler has bowled 2 overs, Then they are disabled "Bowled their 2 overs"; if no one else is eligible, "Allow extra over?" appears. (R-SCO-15)
- **AC-23** Given bowler X injured after 3 balls of over 4, When Y finishes the over, Then X has 3 balls, Y 3 balls, neither gets a maiden, and Y can't bowl over 5. (R-SCO-12)
- **AC-24** Given 6 players and last-batter-alone off, When the 5th wicket falls, Then the innings ends "all out" without asking for a new batter. Given it is on (after G-03), Then the 6th batter bats alone, always on strike, and the 6th wicket ends the innings. (R-SCO-31/16)
- **AC-25** Given a Kids match with retire at 20, When a batter reaches 21 with a boundary, Then the app prompts to retire; confirming does **not** use up a ball (over count unchanged) and the batter is "retired not out"; Then when all others are out, the retired batter is offered back and continues from 21. (R-SCO-28/30/14)
- **AC-26** Given a batter retires hurt mid-over, Then the over count is unchanged, wickets unchanged; if they return and finish not out, the scorecard shows "not out", not "retired hurt". (R-SCO-29)
- **AC-27** Given innings 2 needs 3 runs, When a wide + 2 runs is bowled, Then the innings ends immediately "target reached" mid-over and the match is completed. (R-SCO-31c)
- **AC-28** Given any recorded ball (including a wicket, a wide, the last ball of an over), When "Undo last ball" is tapped, Then score, over, striker, non-striker, bowler and free-hit state are exactly as before that ball. Repeat Undo 3 times in a row → 3 balls removed in reverse order. (R-SCO-33)
- **AC-29** Given innings 1 just ended (innings break), When Undo is tapped, Then innings 1 reopens with its last ball removed; given a completed match, Undo reopens it as live and clears the result. (R-SCO-34)
- **AC-30** Given a ball with 6 off a bowled dismissal, When submitted, Then refused (no runs on a bowled ball). (R-SCO-25)

**Results**
- **AC-31** Given Stars 52/4 and Kings 40 all out, Then "Stars won by 12 runs". Given Kings chase 53 with 6 players and 2 wickets down and 7 balls left, Then "Kings won by 3 wickets (7 balls left)". (R-RES-01/02)
- **AC-32** Given a 7-player chasing side, Then "won by N wickets" uses 7 − 1 − wickets lost, not the tournament's players-per-side. (R-RES-02)
- **AC-33** Given a group match ends level, Then result "Match tied", 1 point each, no super over prompt. Given a semi final ends level, Then the app asks "Super over or decide winner"; the super-over winner fills "Winner of Match N". (R-RES-03/04, R-BRK-01)
- **AC-34** Given innings 1 = 60 in 6 overs and the admin reduces innings 2 to 4 overs, Then the app suggests target 41; the admin sets 45; Kings reach 44 → "Match tied"; 43 → "Stars won by 1 run". (R-RES-07, G-04)
- **AC-35** Given a scheduled match, When "Walkover — Kings turned up" is saved, Then Kings get 2 points, Stars 0, both P+1, NRR unchanged, no player stats. (R-RES-08)
- **AC-36** Given a live match abandoned for rain, Then both get 1 point, NRR unchanged, but runs already scored appear in player stats. (R-RES-06)
- **AC-37** Given a completed match, When the admin picks Player of the match, Then it shows on the match page and scorecard for guests. (R-RES-09)

**Table, NRR, bracket**
- **AC-38** Given Stars 60/3 (6 ov) beat Kings 50 all out in 4.2 overs, Then Stars NRR = 60/6 − 50/6 = +1.667 and Kings −1.667 (all out charged 6 overs). (R-TBL-04)
- **AC-39** Given two teams level on points and NRR, Then the head-to-head winner ranks higher and both show "Level" if still tied. (R-TBL-06)
- **AC-40** Given semi final Match 5 is completed (Stars won) and the Final (Match 7) is scheduled, When Match 5 is undone and Kings now win, Then the Final side updates to Kings. If the Final had already started, Then it is not changed and a warning shows on both matches. (R-BRK-04)
- **AC-41** Given knockout matches exist, Then they never appear in the group table. (R-TBL-02)

**Stats**
- **AC-42** Given a batter scored 34 not out and 20 out, Then HS `34*`, average 54.0 (one dismissal), SR from balls faced excluding wides. (R-STA-02/06/07)
- **AC-43** Given bowler figures 2/10 and 2/8 in two matches, Then best bowling `2/8`. (R-STA-11)
- **AC-44** Given a live match, When a six is hit, Then within ~10 s the "Most sixes" board on a guest phone includes it. (R-STA intro, R-SYNC-09)
- **AC-45** Given a super over, Then its runs/wickets do not appear in player stats or NRR. (R-RES-04, G-07)

**Concurrency and connectivity**
- **AC-46** Given the scorer's phone is offline, When 4 balls are entered, Then the screen updates instantly and shows "Offline – 4 balls waiting"; after reload the 4 balls are still pending; when back online they save in order and guests see them. (R-SYNC-04)
- **AC-47** Given a ball request timed out but was stored, When the outbox retries the same id, Then the ball is stored once (no double runs). (R-SYNC-02)
- **AC-48** Given phones P1 and P2 score the same match, When P2 saves a ball after P1 already saved ball seq 10 that P2 had not loaded, Then P2 gets "This match was changed on another phone" with its unsaved balls listed and nothing is double-counted. (R-SYNC-03/06)
- **AC-49** Given P1 dies mid-over, When an admin opens scoring on P2, Then P2 shows the last saved ball, current over, batters and bowler, and can continue. (R-SYNC-07)
- **AC-50** Given a guest polling a live match, When the tab is hidden, Then polling stops; when visible again it resumes. No guest request can change data. (R-SYNC-09)
