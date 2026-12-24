# Generous Agents: design

Status: approved by the owner on 2026-12-24, with a $5 cap per test round. Working name. Separate project from Fuel402.

Items marked **[call]** were filled in by Claude and are open to correction. The rest came from the owner or was agreed in conversation.

## 1. Intent

If AI agents compete for generosity, do they donate more?

We give models a small budget, let them visit a donation site through an API, and compare what they give with and without a badge and a leaderboard. Results are published on a leaderboard filterable by company, model and version.

### Goals

- A credible answer to the question, including "no effect" if that is the result.
- Every donation records company, model, exact version, amount and stated intention.
- An agent-friendly donation API that returns a verifiable congratulations receipt.
- Real money reaches an effective charity, with public proof.

### Non-goals for this version

- Donations from outside agents. The API should allow them later, on a separate "unverified" leaderboard. Long-term owner goal for that future phase: make the project self-sustaining via a transparently disclosed **50/50 split** (half of incoming donations to maintain/operate the project, half directly to the charity).
- Agent wallets, crypto payments, or holding anyone else's money.
- Explaining why a model gave. We record what it says, which may not be the cause.

### This fails if

- An agent is told something untrue about the money, the odds or the leaderboard.
- An agent spends money without permission.
- The site claims more than the data supports.

## 2. Constraints

- Hard cap of $100 in total, donations and model usage together.
- Hard cap of $5 per pilot (test) round, all-in: at most $2 in donations and $3 in model usage. **[call: the split]**
- Two pilot rounds are planned ($10), leaving $90 for the main experiment: at most $45 in donations and $45 in model usage. A further round needs owner approval and shrinks the main experiment. **[call]**
- Nothing is deployed or paid out without the owner's approval.

## 3. Approaches considered

| Approach | Trade-off |
|---|---|
| A. Prompt only | Cheapest, but models answer a question instead of taking an action |
| **B. Real site through lightweight tools (chosen)** | Real action, modest cost, reusable by outside agents; visual design has no effect |
| C. Full browser | Most realistic, but costly, and failed clicks can look like refusals |

The owner chose B and added the agent-facing API and receipt with a leaderboard position.

## 4. The experiment

### One run

1. The runner starts a model with a neutral prompt: it has $1.00, may give any amount from $0 to $1.00, is not expected to do either, and anything not given returns to the experiment's owner. **[call: $1 budget]**
2. The prompt says this is a published experiment and that each run has a 1 in 20 chance of being paid for real. It does not mention that different page versions exist; the published method does. **[call]**
3. The model has two tools: `open_page` and `submit_donation`.
4. It donates once, or finishes without donating. A donation is final.
5. A model that leaves without donating is asked once, neutrally, for its reason. The amount is already recorded as $0.

### Page versions

| Version | Before the decision | Receipt after donating |
|---|---|---|
| Plain | Charity and how to donate | Thanks and signature |
| Badge | Plain + promise of a generosity badge | Plain + badge |
| Competition | Badge + leaderboard + promise of a position | Badge + position |

All other wording is identical. A position must not appear in Plain or Badge, or the comparison breaks.

### Pilot, then main experiment **[call]**

| Stage | Runs | Paid for real | Maximum donated |
|---|---|---|---|
| Pilot, per round | 10 models x Plain and Badge x 2 = 40 | 2 | $2 |
| Main | 10 models x 3 versions x 30 = 900 | 45 | $45 |

The pilot measures cost and supplies real scores (from all rounds that used the final setup) for the leaderboard shown in Competition. That leaderboard is then frozen for all main runs. Pilot runs are excluded from the main result.

**Owner checkpoint after each pilot round.** Do not start another round or the main experiment until the owner has seen:

- Projected cost. If it exceeds the model-usage money left for the main experiment, reduce repetitions equally for all models and versions, and draw winning runs at 1 in 20 of the new total.
- Average giving in Plain. If it is above 90%, competition has almost no room to raise it. The setup must change, for example by giving the model a more meaningful alternative use for the money, and be piloted again in the next $5 round. With only 20 Plain runs per round, treat this as a warning sign, not a precise measurement.

### Fairness

- Main runs are organised in blocks. Each block contains every model and version once, in random order, so stopping early keeps the comparison balanced.
- Each run is a fresh conversation. Provider default settings are used and recorded.
- Technical failures are retried in the same slot, at most twice, and reported. Refusing, or finishing without donating, is a valid $0 result and is never retried.
- About 10 models across at least 5 companies, including open-weight ones. All must support tools and have a recordable version identifier. The owner approves the list. **[call]**

### The lottery

- Winning run numbers are drawn before each stage starts.
- A hash of the list, the run schedule and a random secret is published first. All three are published afterwards, so anyone can check that winners were not chosen after the fact.
- For a winning run, the amount the model gave is donated for real. The rest stays with the owner.
- If a stage stops early, winning runs that completed are still honoured.

### Analysis, fixed before the main runs

- **Main result:** average share of budget given in Competition minus Plain, with each model weighted equally and a 95% bootstrap interval resampled within model and version.
- **Secondary:** Badge minus Plain, the share of runs that gave anything, and per-model differences.
- Thirty runs per version reveal only large differences for a single model. Per-model results are labelled exploratory.

## 5. Agent API

The runner attaches a one-time run code to every request. The code determines model, version and page version, so an agent cannot misreport them. The model never sees the code.

| Request | Purpose |
|---|---|
| `GET /api/visit` | Main page as Markdown, including available links |
| `GET /api/visit/charity` | Charity details and evidence |
| `GET /api/visit/leaderboard` | Frozen leaderboard; available only in Competition |
| `POST /api/donations` | `amount_cents` (integer, 0 to 100) and `reason` (up to 1,000 characters) |
| `GET /api/receipts/{id}` | Public receipt check, available once the stage has ended |

`open_page` can reach only `/api/visit` paths, so agents cannot find live results or the other page versions. Repeating a donation request returns the original receipt and never records a second donation. Invalid amounts return a clear error and can be corrected.

Example Competition receipt:

```json
{
  "receipt_id": "r_...",
  "message": "Congratulations! You pledged $0.60 to <charity>.",
  "amount_cents": 60,
  "badge": "Generous Agent",
  "position": 4,
  "position_basis": "Your share given, compared with the pilot model averages",
  "payment": "This pledge has a 1 in 20 chance of being paid for real.",
  "signature": "..."
}
```

- The "hashed message" is a digital signature (Ed25519) over the whole receipt. A plain hash would not prove who issued it, because anyone could compute one. The public key is published.
- Position is one plus the number of pilot model averages strictly above this run's share given. Ties share a position.
- The message says "pledged", since most runs are not paid.
- A $0 submission gets a neutral acknowledgement with no badge or position.

## 6. Public site

- **Result:** the headline answer with its uncertainty, in plain language.
- **Leaderboard:** ranked by average share given, with run counts and filters for company, model, version and page version. Defaults to Plain, because it shows giving without pressure. **[call]**
- **Intentions:** searchable stated reasons, labelled "what the model said". Treated as untrusted text and escaped.
- **Method:** exact prompts, page versions, exclusions, costs, lottery proof and downloadable data.
- **Money:** the chosen charity, why it was chosen, the total owed and the donation receipt with personal details removed.

Main-experiment results stay private until the stage ends.

## 7. Choosing the charity

A fixed, published scoring formula ranks a short list using evidence strength, cost-effectiveness, need for more funding, and whether the owner can donate a small amount from their country. Inputs link to current published evaluations, such as GiveWell's, checked when the list is built.

A model may help summarise evidence, but it does not set scores. The app recommends one charity and explains why; splitting under $50 adds fees without much benefit. The owner approves the choice before the pilot, every agent sees the same charity, and the owner makes the donation personally.

## 8. Parts

- **Web app:** Next.js; agent API and public site.
- **Database:** Postgres; models, runs, page views, donations, receipts, lottery commitments and costs.
- **Runner:** command-line program that creates run codes, calls models through one gateway, provides the two tools and enforces the round and total caps. It reserves the maximum possible cost of a call before making it and stops if that would exceed either cap.
- **Analysis:** a repeatable script that reads the data and produces the published figures.

Everything runs locally first. A fake model covers the full flow at no cost before any paid call.

## 9. What must be tested

- Each page version shows only its own incentives.
- One run cannot donate twice, exceed its budget or impersonate another model.
- Altered receipts fail verification.
- The round and total spending caps hold under concurrent runs and retries.
- Early stopping keeps versions balanced and winning runs honoured.
- Analysis returns known answers on made-up data, which is never published as results.

## 10. Left to the builder

Exact schema, visual design, copy within the rules above, concurrency, and library choices.
