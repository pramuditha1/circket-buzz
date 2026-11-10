# Product & Business Analysis: Crease (Cricket Tournament Manager)

| | |
|---|---|
| **Status** | Draft v1 |
| **Date** | 2026-11-10 |
| **Owner** | Pramuditha Jayasinghe |
| **Working name** | **Crease** (repo: `cricket-tournament-manager`) |

> **Revision (2026-11-10).** Two requirements changed after the first review: (1) data is kept in a **local
> PostgreSQL via an ORM**, to be migrated to a cloud database later (see `03-ARCHITECTURE.md`), instead of
> browser storage; (2) teams are registered with a **classification** (age group and category such as Girls),
> and the draw is built from it (section 7.9). Statements below about "no backend", IndexedDB and offline use
> describe the earlier approach and are superseded by those two points.

---

## 1. Executive Summary

Crease is a **single-user, offline-first web app** for running small cricket tournaments: register teams and players, make the draw, score matches ball by ball, and see team and player statistics. Examples are office leagues, school or club tournaments, and weekend softball/tape-ball cups.

It runs entirely in the browser. **There is no backend and no database server.** Data lives in the browser's IndexedDB, and the user can export or import a backup file at any time. The UI is built around **tapping, not typing**: icon tiles, colour swatches, steppers, chips and a large scoring pad replace long forms.

---

## 2. Problem Statement

| Today (typical organiser) | Pain |
|---|---|
| Teams and players collected on WhatsApp or Excel | Spelling differs, squads change, nothing links to stats |
| Draw done with paper slips or an online wheel | No fixture list. Byes and odd team counts get messy |
| Scoring in a paper scorebook | Totals must be added by hand, errors creep in, and nothing is reusable for stats |
| Season stats (top scorer, wickets, best fielder) compiled by hand | Takes hours, is disputed, and is often skipped |
| Existing apps (CricHeroes etc.) | Need accounts and internet, bring ads and social noise, and put your data in someone else's cloud |

**Opportunity:** one simple tool that the organiser alone operates from a phone, tablet or laptop at the ground. It works without internet and keeps the data with the organiser.

---

## 3. Goals and Non-Goals

### 3.1 Goals (MVP)
1. **Register** teams and players in under 2 minutes per team, mostly with taps.
2. **Draw** fixtures automatically for round robin, knockout, or groups followed by knockout, with a fun animated reveal.
3. **Score** a limited-overs match ball by ball, with one-tap undo and correct cricket arithmetic: extras, strike rotation, overs, and results.
4. **Show** live scorecards, the points table (with NRR), and match results.
5. **Aggregate** player stats across matches and tournaments: highest score, most runs, most wickets, best bowling, best fielder.
6. **Protect data** without a server: IndexedDB persistence, a request for persistent storage, JSON backup/restore, and CSV export.

### 3.2 Non-Goals (for now)
- Multi-user or real-time sharing, logins, and cloud sync.
- Live public scoreboards, streaming, and social feeds.
- Test or first-class formats (multi-day, follow-on, declarations). The model leaves room for them, but the UI targets limited overs.
- DLS / rain-rule target revision. A manual target override covers this.
- Wagon wheel and pitch maps (possible later).

---

## 4. Users and Personas

| Persona | Context | Needs |
|---|---|---|
| **Organiser / Scorer** (primary, the only user) | Runs an office or club tournament and scores at the ground on a phone or tablet, often in sunlight and sometimes with no signal | Speed, big targets, undo, no data loss, minimal typing |
| **Team captain** (indirect) | Asks the organiser for the squad list, fixtures and scorecards | Shareable output: screenshot, CSV, or exported file |
| **Players** (indirect) | Want to see their stats and leaderboards | Clear leaderboards and a player profile view |

> Single-user is a deliberate constraint. Indirect users get value through **exports** and **screenshot-friendly screens**, not through accounts.

---

## 5. Scope: Feature Breakdown (MoSCoW)

| # | Capability | Must | Should | Could | Later |
|---|---|:-:|:-:|:-:|:-:|
| F1 | Player pool: add, edit, archive, role icon, jersey number, avatar colour | ✅ | | | |
| F2 | Teams: name, short code, colour, badge icon, squad builder (tap to add players), captain and keeper | ✅ | | | |
| F3 | Bulk add players by pasting a list of names | | ✅ | | |
| F4 | Tournament wizard: overs stepper, players-per-side stepper, team picker (the format comes from the draw the user builds) | ✅ | | | |
| F5 | Manual draw on one board with every team: tap two teams to pair them, give byes, "Next round" sends winners on; optional round-robin groups; the same board shows live results | ✅ | | | |
| F6 | ~~Animated draw reveal~~ replaced by the manual draw canvas (2026-11-10) | | | | |
| F7 | Quick (friendly) match outside a tournament | | ✅ | | |
| F8 | Toss with coin animation, bat/bowl choice, playing XI picker | ✅ | | | |
| F9 | Ball-by-ball scoring pad: 0–6, W, Wd, Nb, B, Lb, undo, swap strike | ✅ | | | |
| F10 | Dismissal picker (bowled, caught, LBW, run out, stumped, hit wicket, retired) with fielder | ✅ | | | |
| F11 | Auto over change, bowler picker (blocks consecutive overs and over limits), new-batter picker | ✅ | | | |
| F12 | Innings break, target, chase equation, auto result | ✅ | | | |
| F13 | Scorecard: batting, bowling, extras, fall of wickets | ✅ | | | |
| F14 | Points table with NRR | ✅ | | | |
| F15 | Leaderboards: runs, HS, wickets, BBI, economy, fielding dismissals | ✅ | | | |
| F16 | Player profile: career batting, bowling and fielding | | ✅ | | |
| F17 | Charts: worm, Manhattan, run-rate | | | ✅ | |
| F18 | Player of the match / MVP points | | | ✅ | |
| F19 | JSON backup and restore (replace or merge), CSV export | ✅ | | | |
| F20 | Installable PWA with offline cache | | ✅ | | |
| F21 | Super over, DLS, Test format, wagon wheel | | | | ✅ |
| F22 | Cloud sync and multi-device | | | | ✅ |

---

## 6. Key User Journeys

### J1: Register a team (target under 2 minutes)
1. Teams → **＋ New team** tile.
2. Type the team name (the only text field). The app suggests a 3-letter code.
3. Tap a **colour swatch** and a **badge icon**.
4. Squad builder: tap players from the pool, or type a name and press Enter to create one inline. Tap the **role icon** (🏏 batter, ⚾ bowler, ⚡ all-rounder, 🧤 keeper) to cycle the role.
5. Tap ⭐ on a player to make them captain and 🧤 to make them keeper. Saving is automatic.

### J2: Create a tournament and draw
1. Tournaments → **＋ New** opens a 4-step wizard:
   **Format** (tiles: League / Knockout / Groups+KO) → **Rules** (overs stepper, players per side, points for win/tie) → **Teams** (tap team badges to include) → **Draw** (shuffle animation, then fixtures).
2. Fixtures appear grouped by round, and the user can reorder them by drag and drop.

### J3: Score a match
1. Open the fixture and tap **Start match**. Coin toss animation, then tap the toss winner and **Bat/Bowl**.
2. Pick the playing XI for both teams. The squad is pre-ticked, so the user only taps to remove players.
3. Pick the opening striker, non-striker and bowler from avatar grids.
4. Scoring pad: tap **4**, and the score, batter, bowler and over update instantly.
   - **W** opens the dismissal sheet, where the user taps the type, then the fielder if needed.
   - **Wd / Nb / B / Lb** opens a small run picker (0–6).
   - At the end of an over, a bowler picker opens automatically (the previous bowler is disabled).
   - **Undo** always reverts the last delivery exactly.
5. When the innings ends, the app shows a summary and the target, and the second innings starts.
6. The result is calculated and the points table updates.

### J4: View statistics
- Tournament → **Stats** tab, or the global **Stats** page: leaderboard cards (🏏 Most runs, 💯 Highest score, 🎯 Most wickets, 🔥 Best bowling, 🧤 Best fielder, ⚡ Best strike rate).
- Tap a player to open their profile with career and per-tournament breakdowns.

### J5: Protect and move data
- Settings → **Backup now** downloads `crease-backup-YYYY-MM-DD.json`.
- **Restore**: pick a file, review a preview (counts per entity), then choose **Replace all** or **Merge**.
- A banner reminds the user to back up if more than 7 days have passed or more than 3 matches were completed since the last backup.

---

## 7. Business Rules (Cricket Domain)

These are the rules the scoring engine must apply. They are configurable per tournament where noted.

### 7.1 Match setup
- **Overs per innings**: configurable, 1–50 (defaults: 6, 10, 20).
- **Players per side**: configurable, 2–11. The innings is **all out** after `playersPerSide − 1` wickets, or after `playersPerSide` when *last man stands* is enabled.
- **Max overs per bowler**: default `ceil(overs / 5)`, editable.
- **Balls per over**: 6.

### 7.2 Deliveries and extras
| Event | Legal ball? | Runs to batter | Runs to extras | Charged to bowler | Counts as ball faced |
|---|:-:|:-:|:-:|:-:|:-:|
| Dot / 1–6 off the bat | ✅ | runs | – | runs | ✅ |
| Wide (+ n run) | ❌ | – | 1 + n (wides) | 1 + n | ❌ |
| No-ball (+ n off the bat) | ❌ | n | 1 (no-ball) | 1 + n | ✅ |
| No-ball + n byes | ❌ | – | 1 nb + n byes | 1 | ✅ |
| Bye (n) | ✅ | – | n | – | ✅ |
| Leg-bye (n) | ✅ | – | n | – | ✅ |
| Penalty (5) | – | – | 5 | – | – |

- The no-ball and wide penalty is **1 run** by default (configurable).
- **Free hit** after a no-ball (optional rule). On a free hit, only a run out (and obstructing) can dismiss the batter.

### 7.3 Strike rotation
- If the batters complete an **odd** number of runs, they swap ends.
- At the **end of an over**, they swap ends.
- A manual **swap strike** button corrects edge cases (for example, a run out mid-pitch).

### 7.4 Dismissals
| Kind | Credited to bowler | Fielder needed |
|---|:-:|:-:|
| Bowled, LBW, Hit wicket | ✅ | – |
| Caught | ✅ | catcher (could be the bowler) |
| Stumped | ✅ | keeper |
| Run out | ❌ | fielder (optional), who was out (striker or non-striker) |
| Retired hurt / Retired out | ❌ | – (retired hurt does not count as a wicket) |
| Obstructing the field, Timed out | ❌ | – |

### 7.5 Innings and match end
- An innings ends when overs are complete, the side is all out, the target is reached (2nd innings), or the scorer ends it manually.
- **Result:**
  - The team batting first wins **by runs** (difference).
  - The chasing team wins **by wickets** (wickets in hand).
  - Equal scores give a **tie**. An abandoned match gives **no result**.
- **Target** = first-innings total + 1. The target and overs can be manually overridden (rain-shortened match).

### 7.6 Points table
- Default points: win 2, tie or no result 1, loss 0 (configurable).
- **Net Run Rate:** `NRR = (runs scored ÷ overs faced) − (runs conceded ÷ overs bowled)`
  - Overs are converted to balls ÷ 6 (so 10.3 overs = 10.5).
  - If a team is **all out**, its overs faced count as the **full quota** of overs.
  - No-result matches are excluded from NRR.
- **Ranking order:** points, then NRR, then wins, then head-to-head.

### 7.7 Draw rules
- **The draw is the user's decision.** There is no automatic or random draw. All of a tournament's teams are on **one board**: the user taps two teams to pair them in a match, gives a **bye** to any team (it goes straight into a round-2 match), and taps **Next round** to send the winners on (winners fill open slots next to bye teams first, then pair up). Any slot can also take a specific match's winner or loser, or a group place.
- **Later rounds fill themselves.** When a match result is recorded, its winner (and loser, for a 3rd-place play-off) moves into the next match on the board.
- **Stage names are automatic:** once the draw has one last match, it is the Final, the matches feeding it are Semi-finals, and so on.
- **Groups** play a round robin (once or twice). The circle method gives balanced rounds. With an odd number of teams, a team gets a **bye** each round.
- **Knockout matches** are single fixtures. A match's round is one after its deepest feeder (and after all group rounds). Winners and losers advance automatically along the links.
- **Format** is derived: only matches → knockout; one group and no matches → league; anything else → groups + knockout.
- **Checks before publishing:** every slot has exactly one input; a result goes to one place only; groups have at least 2 teams and only real places are used; no loops; a team is in at most one group. Unplaced teams and a team placed straight into several matches are warnings.

### 7.9 Team classification and eligibility
- Every team has an **age group** (Under 11, 13, 15, 17, 19, Open, Over 40) and a **category**
  (Boys / Girls / Mixed for youth, Men / Women / Open for adults).
- **One draw for all teams by default.** The organiser pairs the teams by hand, so the app doesn't split them.
  "A draw per age group" is still an option in the wizard (one division per classification, each with its own
  draw, table and leaderboards), and a split tournament can be combined into one draw until a match starts.
- **Age rule:** "Under N" means *younger than N* on the tournament's **age cut-off date** (defaults to the start
  date). Over 40 means at least 40.
- **Eligibility checks** (shown as warnings on the team page and the tournament):
  - Girls/Women team and a player recorded as male → *not eligible* (error).
  - Boys/Men team with a female player → warning only (girls may play up).
  - Over the age limit, or under the minimum → *not eligible* (error).
  - Missing gender or date of birth where it matters → warning ("missing age/gender").
- Players added directly into a Girls/Women team default to female; Boys/Men to male.
- **One team per player.** A player belongs to at most one team and can't play for two. The squad builder only
  offers players who have no team (and says how many are on other teams); to transfer someone, remove them from
  their current team first. The rule is enforced by a unique constraint in the database, so imports and scripts
  can't break it either.

### 7.8 Statistics definitions
| Stat | Definition |
|---|---|
| Batting average | runs ÷ times out (shown as "–" if never out) |
| Strike rate | runs ÷ balls faced × 100 |
| Highest score | max innings runs (`*` if not out) |
| 50s / 100s | innings with ≥50 / ≥100 runs (a 100 is not also counted as a 50) |
| Bowling average | runs conceded ÷ wickets |
| Economy | runs conceded ÷ overs bowled |
| Bowling SR | legal balls ÷ wickets |
| Best bowling (BBI) | most wickets in an innings, then fewest runs |
| Maiden | over of 6 legal balls with 0 runs charged to the bowler |
| **Best fielder** | **Fielding dismissals = catches + run outs + stumpings**. Ties are broken by catches. Points are optional: catch 1, stumping 1, run out 1 |

---

## 8. UX Principles ("Tap, don't type")

1. **One text field per screen, at most.** Use pickers, swatches, steppers, toggles and chips everywhere else.
2. **Big touch targets**: at least 48 px, and the scoring pad buttons are at least 64 px, usable one-handed.
3. **Never lose work**: autosave on every change, undo on every scoring action, and confirmation only for destructive actions.
4. **Don't rely on colour alone**: every state has an icon and a text label.
5. **Accessible primitives**: Radix/shadcn components (keyboard navigation, focus traps, ARIA), AA contrast, `prefers-reduced-motion` respected.
6. **Outdoor readable**: a high-contrast light theme by default and a dark theme for night games.
7. **Delight in moments**: coin-toss flip, draw shuffle, boundary/wicket flash, and confetti on the result. All are short and skippable.
8. **Mobile first**, scaling to tablet and laptop with a bottom tab bar on phones and a side rail on larger screens.

---

## 9. Non-Functional Requirements

| Area | Requirement |
|---|---|
| **Offline** | Fully usable without network after the first load (PWA cache in a later phase) |
| **Data durability** | IndexedDB, plus a `navigator.storage.persist()` request, plus backup reminders and one-tap export |
| **Performance** | A scoring tap updates the UI in under 100 ms. A season of about 50 matches and 15,000 balls aggregates stats in under 300 ms |
| **Portability** | A versioned JSON backup that can be restored on any browser or device |
| **Privacy** | No data leaves the device. No analytics, no accounts |
| **Hosting cost** | Free: static export on Vercel (any static host works) |
| **Browser support** | Latest Chrome, Edge, Safari (iOS and macOS), and Firefox |

---

## 10. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Browser storage eviction.** Safari can delete site data after about 7 days without a visit for non-installed sites, and the user can clear site data | Data loss | Request persistent storage. Encourage "Add to Home Screen" (installed PWAs are exempt). Backup reminders. One-tap export |
| Scoring edge cases (run-out ends, overthrows, retired batters) | Wrong figures | Event-sourced balls with undo, a manual swap-strike control, and unit-tested rules engine |
| Single device | Phone breaks or is lost mid-tournament | Export after each match. Restore on any device |
| Scope creep toward a full CricHeroes clone | Never ships | MoSCoW above. Single user. No social features |
| Import of corrupted or old backup | Broken state | Schema-versioned backups, validation, preview before import, migration functions |

---

## 11. Success Metrics (for the MVP)

- Register 8 teams of 11 in under 15 minutes.
- Score a 10-over-a-side match without touching the keyboard except for new player names.
- The scorecard matches a manual paper scorebook in 3 test matches.
- Zero data loss across a 2-week tournament (with the backup routine).

---

## 12. Glossary

| Term | Meaning |
|---|---|
| Legal ball | A delivery that counts toward the over (not a wide or no-ball) |
| Extras | Runs not credited to a batter: wides, no-balls, byes, leg-byes, penalties |
| NRR | Net Run Rate, the tie-breaker in league tables |
| BBI | Best Bowling in an Innings |
| Bye (draw) | A round in which a team has no opponent |
| Playing XI | The players picked for a specific match (can be fewer than 11) |
