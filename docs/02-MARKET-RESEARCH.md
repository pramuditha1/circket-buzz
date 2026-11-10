# Market Research: Cricket Scoring and Tournament Tools

| | |
|---|---|
| **Date** | 2026-11-10 |
| **Method** | Desk research: app-store listings, vendor pages, governing-body guides, and "best of" lists |
| **Caveat** | Most feature claims come from the vendors' own listings. Treat them as marketing claims, not verified tests |

---

## 1. Landscape at a Glance

The market splits into four groups:

1. **All-in-one social platforms** (CricHeroes, CricClubs): scoring, tournaments, stats and community. Cloud-based and account-based.
2. **Governing-body / pro scoring** (ECB Play-Cricket Scorer and Scorer Pro by NV Play): rigorous, laws-compliant, synced to league websites.
3. **Lightweight offline scorer apps** (CricÓ, Wickets, UmpirePro, CricNice, Gully Crix, CrickTOv2, and others): score a single match on a phone. Tournament support is weak or missing.
4. **Generic fixture/bracket generators** (CricSmart fixture generator, Pitch Planner, LeagueLobster, bracket apps): make draws, but don't score.

**No widely used product combines all of these:** a draw generator, ball-by-ball scoring and aggregated stats, **offline, account-free, with data owned in a file by the organiser.** That is the niche for Crease.

---

## 2. Product Profiles

### 2.1 CricHeroes (market leader, grassroots, India-first)
- **What it does:** ball-by-ball live scoring, an "international-grade scorecard", analytics (wagon wheel, Manhattan, worm, run rate, MVP), tournament pages with leaderboard, points table, schedule and boundary tracker, and player profiles with badges and rankings.
- **Leaderboards:** all-time batting, bowling and fielding rankings, daily, weekly and monthly top performers, team rankings, and even a scorer-quality leaderboard.
- **Model:** free for organisers, with in-app purchases. Requires an account and internet. Data lives in their cloud.
- **Takeaways for Crease:** players love leaderboards, badges and MVP. Fielding rankings exist and are valued. Charts (worm/Manhattan) are expected "nice-to-haves".
- **Gaps for our use-case:** account and network dependent, ads and social noise, and no data ownership or export-first approach.

### 2.2 CricClubs (league management, USA/Canada/global)
- **What it does:** a league website and portal (registrations, fixtures, umpiring, stats) plus a scoring app positioned as able to "score any type or size of cricket tournament".
- **Model:** the app is free; league management is a commercial service.
- **Takeaways:** registration plus fixtures plus stats as one flow is the right mental model.
- **Gaps:** heavy for a one-person, one-off tournament. Online-first.

### 2.3 ECB Play-Cricket Scorer / Scorer Pro (built by NV Play)
- **What it does:** free scoring for recreational cricket in England & Wales. Scorer Pro is laptop software with **offline working**, an analytics engine and an "advanced stats wizard". Results **sync automatically** to league and club sites, and bonus points and tables update. Built to the MCC Laws (2017 Code).
- **Takeaways:**
  - Offline scoring is a *must* for grounds without signal.
  - Laws-correct handling of extras and dismissals builds trust.
  - Automatic table updates after a result is expected.
- **Gaps:** tied to the ECB ecosystem, aimed at formal leagues, and the laptop UI is form-heavy.

### 2.4 Lightweight offline scorers (app-store category)
Examples: **CricÓ** (score anywhere, sync when online, free), **Wickets – Cricket Scorer** (fully offline, no account or subscription), **UmpirePro** (claims 100% offline, grassroots), **CricNice** (offline-first, series management), **Gully Crix** (offline, free, no ads), **CrickTOv2** (iOS offline ball-by-ball).
- **Takeaways:**
  - "No account / no internet / no ads" is a **selling point** in itself. Many new apps lead with it.
  - The scoring pad UX is now standardised: 0–6, W, Wd, Nb, B, Lb, and Undo.
- **Gaps:** mostly single-match. Draws, multi-team stats and backups are weak or absent. Data is locked in the app.

### 2.5 Fixture / draw generators
- **CricSmart** (cricket-specific): generates fixtures for any format, handles odd team counts with byes in both round-robin and knockout, and spreads venues evenly.
- **Pitch Planner**: round robin, knockout with seeding and byes, and pools feeding knockouts (up to 16 teams).
- **LeagueLobster**: free round-robin generator (up to 25 teams). Knockout brackets are a paid tier.
- **Bracket & Scheduler / All-Play-All / Tournament Generator** (generic apps): round robin, single or double elimination, and group plus knockout.
- **Takeaways:**
  - The format set that matters is **Round robin, Knockout, and Groups → Knockout**.
  - **Bye handling** and **seeding** are standard expectations.
- **Gaps:** no scoring or stats. The organiser re-types everything into another tool.

### 2.6 Status quo: paper scorebook and spreadsheets
- Universal and free, but slow, error-prone and without stats. **This is the real competitor** for small office and club tournaments.

---

## 3. Feature Comparison

| Capability | CricHeroes | CricClubs | Play-Cricket (NV Play) | Offline scorer apps | Fixture generators | **Crease (target)** |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Team / player registration | ✅ | ✅ | ✅ | ◐ | ◐ | ✅ |
| Draw / fixtures (RR, KO, groups) | ✅ | ✅ | ✅ (league) | ❌ | ✅ | ✅ |
| Animated / fun draw | ❌ | ❌ | ❌ | ❌ | ◐ | ✅ |
| Ball-by-ball scoring | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| Works fully offline | ◐ | ◐ | ✅ (Pro) | ✅ | ◐ | ✅ |
| No account needed | ❌ | ❌ | ❌ | ✅ | ◐ | ✅ |
| Points table + NRR | ✅ | ✅ | ✅ | ◐ | ◐ | ✅ |
| Batting / bowling leaderboards | ✅ | ✅ | ✅ | ◐ | ❌ | ✅ |
| Fielding leaderboard (best fielder) | ✅ | ◐ | ◐ | ❌ | ❌ | ✅ |
| Data export you own (JSON/CSV) | ❌ | ◐ | ◐ | ❌ | ◐ | ✅ |
| Runs in any browser, no install | ◐ | ✅ | ❌ | ❌ | ✅ | ✅ |
| Live public sharing | ✅ | ✅ | ✅ | ◐ | ◐ | ❌ (later) |
| Cost | Free + IAP | Paid leagues | Free (ECB) | Free / IAP | Free / paid | **Free** |

✅ yes · ◐ partial or depends on plan · ❌ no

---

## 4. Insights and Positioning

1. **Positioning:** *"Your tournament in your pocket. Draw it, score it, rank it. Offline, no sign-up, your data in a file."*
2. **Differentiators:**
   - **Draw, scoring and stats in one flow**, with no re-typing between tools.
   - **Own your data**: IndexedDB plus a one-tap JSON/CSV export. Restore on any device.
   - **Tap-first UI**: icon tiles, swatches, avatars and steppers instead of forms.
   - **Best-fielder** stat as a first-class leaderboard, which most tools under-serve.
3. **What to borrow:**
   - The standard scoring-pad layout and dismissal sheet (users already know it).
   - Leaderboard cards with badges (CricHeroes).
   - Bye and seeding handling in draws (CricSmart / Pitch Planner).
   - Auto-updated tables after results (Play-Cricket).
4. **What to avoid:** social feeds, accounts, ads, and paid tiers. Multi-user complexity is out until a clear need appears.

---

## 5. Sources

- CricHeroes – App Store listing: https://apps.apple.com/us/app/id1222844050
- CricHeroes – blog: https://blog.cricheroes.com/?p=6596
- Top cricket league management platforms (SportsFirst): https://www.sportsfirst.net/post/top-cricket-league-management-software-platforms-for-tournaments
- Spond – top free cricket apps: https://www.spond.com/news-and-blog/top-6-free-cricket-apps-for-fans-and-players/
- Play-Cricket Scorer Pro (Devon Cricket): https://devoncricket.co.uk/news.php?Id=2538
- PCS Pro – transforming recreational cricket (NV Play): https://www.nvplay.com/insights/pcs-pro-transforming-recreational-cricket
- NV Play cricket scoring software: https://www.nvplay.com/products/cricket-scoring-software
- Play-Cricket help centre (PCS Pro guides): https://play-cricket.ecb.co.uk/hc/en-us/sections/360000028605-PCS-Pro-Instruction-Guides
- Wiltshire Cricket – digital scoring: https://www.wiltshirecricket.co.uk/officials/digital-scoring.html
- CricÓ – App Store: https://apps.apple.com/us/app/id6476875920
- Wickets – Cricket Scorer: https://mwm.ai/apps/wickets-cricket-scorer/6767759554
- UmpirePro: https://mwm.ai/apps/umpirepro-cricket-scoring-app/6778502120
- CricNice – Google Play: https://play.google.com/store/apps/details?id=com.cricnice
- Gully Crix: https://appshunter.io/ios/app/gully-crix-cricket-scorer-app/id6757805941
- CrickTOv2: https://appshunter.io/ios/app/cricktov2/id6760572711
- CricSmart fixture generation: https://cricsmart.in/cricket-tournament-management/fixture-generation
- Pitch Planner features: https://pitch-planner-site.pages.dev/features
- LeagueLobster: https://leaguelobster.com
- Bracket & Scheduler: https://apps.apple.com/app/id6480333831
- All-Play-All Round Robin: https://apps.apple.com/app/id1412613327
- Cricket Corner – tournament schedule maker: https://cricketcorner.net/?p=5718
