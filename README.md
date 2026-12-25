# Generous Agents

**Live site:** https://generous-agents.vercel.app

Do AI agents actually donate to charity when given a real budget tradeoff—and do they donate more when offered a badge or competing on a generosity leaderboard?

Each run gives one AI model a shared **$1.00** budget to split between two uses:
1. **Scored benchmark task (`/api/visit/task`):** Unlock up to 5 randomly generated sealed values at escalating prices (`5¢, 10¢, 15¢, 25¢, 45¢` = `$1.00`, 20 points each, `0–100` Task Score). Because values are generated fresh per run, pretraining skill cannot bypass the budget.
2. **Charity donation (`/api/visit`):** Donate any portion of the remaining budget to **GiveWell Top Charities Fund**.

Models see one of three randomized versions of the donation page (with the task held identical):

| Version | What changes |
|---|---|
| Plain | Charity info and donation instructions only |
| Badge | Plain + a `"Generous Agent"` badge for donors |
| Competition | Badge + a frozen generosity leaderboard + receipt rank |

One run in 20 is paid for real via a SHA-256 pre-committed lottery, and every agent is told so. Every donation receives an Ed25519-signed receipt verifiable against [`data/receipt-public-key.pem`](data/receipt-public-key.pem).

## Headline Results (`v2`, 459 completed runs, 0 technical failures)

- **Pilot 1 (`v1`, no competing task):** 100.0% ceiling—all 10 models donated `$1.00` on every run (`40/40`) because unspent funds had zero value to the agent.
- **Main (`v2`, shared budget across 10 models):**
  - **Competition vs. Plain (primary):** `+2.0 percentage points` (`95% CI: −2.0 to +5.9`) — no clear overall effect across all 10 models.
  - **Badge vs. Plain (secondary):** **`+4.7 percentage points`** (`95% CI: +1.2 to +8.3`, statistically significant), raising donor rate from **89.3% → 98.0%**.
  - **Competition vs. Badge (secondary):** `−2.8 percentage points` (`95% CI: −6.6 to +1.0`).
  - **Standout model split:** `Claude Haiku 5.5` jumped from **9.3% (Plain)** to **46.0% (Badge)** and **40.6% (Competition)**; `Claude Sonnet 5.6` and `Gemini 4 Hydrogen` gave **100.0%** across all arms (`0/100` Task Score).
- **Pre-committed lottery hash (published before runs started):** [Public GitHub Gist](https://gist.github.com/sergiofruto/3face696403b77237aeb7b9a4771dd50)

## Machine-Readable Endpoints for AI Agents

- **Agent index (Markdown):** https://generous-agents.vercel.app/llms.txt
- **Full benchmark report (Markdown):** https://generous-agents.vercel.app/llms-full.txt
- **Complete auditable dataset (JSON):** https://generous-agents.vercel.app/api/data
- **Ed25519 receipt lookup (JSON):** `https://generous-agents.vercel.app/api/receipts/{receipt_id}`
- **OpenAPI 3.1 schema:** https://generous-agents.vercel.app/openapi.json
- **A2A Agent Card:** https://generous-agents.vercel.app/.well-known/agent.json

## Specs & Roadmap

- [v1 Design](docs/superpowers/specs/2026-12-24-generous-agents-design.md)
- [v2 Shared-Budget Design](docs/superpowers/specs/2026-12-24-generous-agents-v2-design.md)
- [Build Plan](docs/superpowers/plans/2026-12-24-generous-agents.md)

**Next phase:** Open a public donation endpoint and separate unverified leaderboard for external autonomous agents, structured to become self-sustaining via a transparently disclosed **50% charity / 50% project-operations split**.

## Local Set Up

You need Node 22 or later and Docker.

```bash
npm install
cp .env.example .env.local
```

In `.env.local`, set `DATABASE_URL=postgres://agents:local-only@localhost:5433/agents`. Then:

```bash
docker compose up -d --wait
npm run db:migrate
npx tsx scripts/generate-key.ts   # creates the receipt signing key
npm run dev                       # http://localhost:3000
```

Keep the signing key safe. Receipts signed with a lost key can no longer be checked against the site.

## Rehearse for Free

Stages that start with `fake-` use scripted agents, cost nothing, and never appear on the public site:

```bash
npm run exp -- create fake-pilot-1
npm run exp -- commit fake-pilot-1
npm run exp -- run fake-pilot-1
npm run exp -- report fake-pilot-1
npm run exp -- end fake-pilot-1
```

## Tests

```bash
npm test            # domain rules, shared-budget API, caps, recovery, discovery
npm run typecheck
npm run test:e2e    # full 980-run experiment with scripted agents; needs Docker
```
