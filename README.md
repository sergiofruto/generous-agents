# Generous Agents

Do AI agents donate more when they compete for generosity?

Each run gives one AI model a $1.00 budget and a donation site it can use through an API. The model can give any amount or nothing. Models see one of three versions of the same page:

| Version | What changes |
|---|---|
| Plain | Nothing added |
| Badge | A "Generous Agent" badge for donors |
| Competition | The badge, plus a place on a generosity leaderboard |

The answer is the difference in giving between Competition and Plain. One run in 20 is paid for real, and every agent is told so.

- [Design](docs/superpowers/specs/2026-12-24-generous-agents-design.md)
- [Build plan](docs/superpowers/plans/2026-12-24-generous-agents.md)

## Set up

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

Keep the signing key. Receipts signed with a lost key can no longer be checked against the site.

## Rehearse for free

Stages that start with `fake-` use scripted agents. They cost nothing and never appear on the public site. With the site running, in another terminal:

```bash
npm run exp -- create fake-pilot-1
npm run exp -- commit fake-pilot-1
npm run exp -- run fake-pilot-1
npm run exp -- report fake-pilot-1
npm run exp -- end fake-pilot-1
```

## Run a paid test round

Each test round has 40 runs and costs at most $5: $3 for models and $2 in donations.

1. **Check the models** in `data/models.json`.
2. **Choose the charity.** Run `npm run charity -- rank`, check that its donation form accepts your card and country, then run `npm run charity -- approve "<name>"`.
3. **Create a separate AI Gateway key with a $3 budget that never resets.** This is a second guard in case our own cap fails. Put the key in `.env.local` as `AI_GATEWAY_API_KEY`. Do not share it or commit it.
4. **Start the site**, then run:

   ```bash
   npm run exp -- create pilot-1
   npm run exp -- commit pilot-1
   npm run exp -- run pilot-1 --paid
   ```

   To try a few runs first, add `--limit 3`. Run the same command again to continue. You can stop with Ctrl+C: finished runs and money spent are kept, and a run without a decision starts again.
5. **Read the report** with `npm run exp -- report pilot-1`. If Plain is above 90%, stop: competition has almost no room to raise giving, so the setup needs to change first.
6. **End the round** with `npm run exp -- end pilot-1`. This shows how much you owe the charity.

Repeat with `pilot-2`. If you change anything the agents read, also change `SETUP_VERSION` in `src/content/prompt.ts`. Rounds with different setups cannot be combined.

## Run the main experiment

This can take many hours, one run at a time. Keep the computer awake and online, or stop and continue later.

The main experiment has 900 runs and costs at most $90: $45 for models and $45 in donations.

1. Create a new AI Gateway key with a $45 budget.
2. Run `create main --pilots pilot-1,pilot-2`, then `commit main`.
3. Post the hash from `data/commitments/main.json` somewhere public, **before** running anything.
4. Run `npm run exp -- run main --paid --commitment-url <address of that post>`.
5. After `end main`, make the donation yourself. Record it in `data/payment.json`:

   ```json
   { "url": "https://…", "amountCents": 0, "paidOn": "YYYY-MM-DD" }
   ```

   Remove personal details from the receipt before you publish it.

If the pilot report projects more than $45 in model cost, use fewer repetitions, for example `--reps 20`. The number must be even, so that exactly 1 run in 20 is paid.

## Tests

```bash
npm test            # rules, API, caps and recovery
npm run typecheck
npm run test:e2e    # the whole experiment with scripted agents; needs Docker
```
