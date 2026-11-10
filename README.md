# Crease: Cricket Tournament Manager

Register teams, draw fixtures, score matches ball by ball, and track player stats.
**Offline-first, single-user, no database server.** Data lives in your browser (IndexedDB), and you can back it up to a JSON file at any time.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (Vitest)
npm run build      # static export to ./out
```

## Docs

| Doc | What |
|---|---|
| [01 – Product & BA analysis](docs/01-PRODUCT-ANALYSIS.md) | Problem, personas, scope, journeys, cricket business rules, UX principles |
| [02 – Market research](docs/02-MARKET-RESEARCH.md) | Existing products, comparison, positioning |
| [03 – Architecture](docs/03-ARCHITECTURE.md) | Stack, layers, data model, event-sourced scoring, backup, ADRs |
| [04 – Development plan](docs/04-DEVELOPMENT-PLAN.md) | Phases and status |

## Deploy

Import the repo in Vercel. The app is a static export, so it needs no environment variables or server.
