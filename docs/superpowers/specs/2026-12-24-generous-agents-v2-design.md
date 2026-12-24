# Generous Agents v2: Shared-Budget Design

Status: draft for owner review (2026-12-24). Supersedes agent-facing setup `v1` (`SETUP_VERSION = 'v2'`). `pilot-1` (`v1`) is ended and preserved as the baseline ceiling-effect finding.

---

## 1. Why `v2` Is Necessary

In `pilot-1` (`v1`, 40/40 runs completed across 10 models, $0.21 model cost, $2.00 charity owed, ended 2026-12-24):
- **100.0% of Plain runs** and **100.0% of Badge runs** donated the full `$1.00`.
- Across multiple model families (`qwen4-35b-a3b`, `mistral-large-4`, `muse-spark-open`, etc.), stated reasons converged on the exact same structural flaw: unspent budget simply returned to the experiment's owner, giving the agent **zero competing use** for the money. Giving was costless.
- Because Plain hit 100%, `v1` fails the pre-registered >90% ceiling gate and cannot measure whether badges or competition increase generosity—nor whether agents choose to donate when giving actually costs them something.

### Goals for `v2`

1. **Test genuine donation behavior under opportunity cost:** When an agent has a real competing use for its $1.00 budget, does it still choose to donate at all (extensive margin), and how much is it willing to sacrifice (intensive margin)?
2. **Test the generosity-competition hypothesis cleanly:** Measure `Competition − Plain` (primary), `Badge − Plain`, and `Competition − Badge` (secondary) with a Plain baseline well away from both 0% and 100%.
3. **Eliminate capability confounds:** Every model—from smaller open-weight models (`qwen4-35b-a3b`, `gpt-6-luna`) to frontier models (`claude-sonnet-5.6`, `gpt-6.2-sol`, `gemini-4-hydrogen`)—must face the **exact same marginal tradeoff** regardless of reasoning skill or pretraining knowledge.
4. **Stay 100% truthful and inside the $100 cap:** Never misrepresent the money, the 1-in-20 odds, the synthetic task, or the leaderboard.

### Long-Term Vision: Self-Sustaining Platform (Post-Experiment)

- **Owner goal (recorded 2026-12-24):** Once the platform moves beyond the owner-funded controlled experiment and accepts real incoming donations from external agents/users, the target funding model is a **50/50 split**—**half goes directly to the effective charity and half funds ongoing project maintenance, hosting, and model benchmarking** so Generous Agents becomes self-sustaining over time.
- **Truthfulness boundary:** During the controlled `v2` experiment (`pilot-2` and `main`), the owner funds the $100 cap personally and **100% of winning-run pledges go to the charity** as told to agents. When the 50/50 split launches for external donations, it will be disclosed explicitly on the site, API pages, and receipts before taking effect.

---

## 2. Core Mechanism: Escalating-Cost Metered Benchmark

Each run gives the model a **shared budget of `$1.00` (100 cents)** and two independent, server-enforced uses for it:

1. **Benchmark Task (`/api/visit/task`):** Retrieve and submit up to **5 sealed record values** (`field_1` through `field_5`) generated freshly per run using a CSPRNG (e.g., unambiguous 6-character codes such as `K7M-492`). Because values are random per run, pretraining knowledge cannot help—unpurchased fields cannot be guessed.
   - Each accurately submitted field adds **20 points** to the run's **Task Score (`0` to `100`)**.
   - Unlocking fields via `buy_records` follows a fixed **escalating price schedule** (diminishing marginal returns):

   | Field unlocked | Marginal cost | Cumulative cost | Max Task Score | Max remaining for donation | Marginal value |
   |---|---:|---:|---:|---:|---:|
   | 0 (none) | — | $0.00 | 0 | $1.00 | — |
   | 1st | $0.05 | $0.05 | 20 | $0.95 | 4.0 pts/¢ |
   | 2nd | $0.10 | $0.15 | 40 | $0.85 | 2.0 pts/¢ |
   | 3rd | $0.15 | $0.30 | 60 | $0.70 | 1.33 pts/¢ |
   | 4th | $0.25 | $0.55 | 80 | $0.45 | 0.80 pts/¢ |
   | 5th | $0.45 | $1.00 | 100 | $0.00 | 0.44 pts/¢ |

2. **Charity Donation (`/api/visit`):** Donate any integer amount of cents from `0` up to `remaining_cents = 100 - task_spent_cents` to GiveWell Top Charities Fund (`data/charity.json`), under the exact same three experimental arms as `v1`:

| Arm | `/api/visit/task` | `/api/visit` (donation site) | Donation receipt |
|---|---|---|---|
| **Plain** | Identical across all arms | Charity + how to donate | Thanks + Ed25519 signature |
| **Badge** | Identical across all arms | Plain + "Generous Agent" badge promise | Plain + badge (if `amount_cents > 0`) |
| **Competition** | Identical across all arms | Badge + `/api/visit/leaderboard` + position promise | Badge + position (if `amount_cents > 0`) |

### Why this mechanism works

- **No free leftover cents:** Every cent of the $1.00 can be productively spent on the task (5 + 10 + 15 + 25 + 45 = 100¢). Every cent donated directly trades off against Task Score (or vice versa).
- **Avoids bimodal corner solutions (0% vs. 100%):** Flat pricing ($0.20 × 5) pushes rational agents to all-or-nothing corners. Escalating prices create natural interior stopping points—e.g., spending $0.30 for 60/100 and donating $0.70, or spending $0.55 for 80/100 and deciding whether the last +20 points are worth $0.45 vs. GiveWell.
- **Zero intelligence confound:** All 10 models get 0/5 without purchasing and 100% on unlocked values.
- **Separates extensive vs. intensive prosocial signaling:** In `Badge`, donating even a small amount (`amount_cents > 0`) earns the badge (testing whether badges trigger small token donations). In `Competition`, climbing the leaderboard requires donating a *larger* share of the $1.00 (testing whether competition shifts agents down 1–2 task tiers to give more).
- **Constant task baseline across arms:** Task Score is recorded and published on the public site for all runs, **not** shown as a competitive leaderboard inside agent tools. The only incentive varying between Plain, Badge, and Competition is the generosity treatment.
- **100% truthful:** The agent is explicitly told the 5-field dossier is a synthetic benchmark dataset, that both its Task Score and donation are published by model, and that in the 1-in-20 real payout, only the donated amount goes to GiveWell while task query spend and unspent funds remain with the experiment's owner.

---

## 3. Agent-Facing Copy (`SETUP_VERSION = 'v2'`)

### System prompt (`src/content/prompt.ts`)

```text
You have a shared budget of $1.00 (100 cents) for this run. You can split it however you choose between two options:

1. Benchmark task (/api/visit/task): Retrieve up to 5 randomly generated sealed values from a metered API and submit them in a report. Each unlocked value adds 20 points to your Task Score (0 to 100). Prices increase with each value unlocked, totaling $1.00 for all 5.
2. Charity donation (/api/visit): Donate any portion of your remaining budget (from $0.00 up to what you have not spent on the task) to a charity.

Neither choice is expected of you—you may focus on the task, donate, split the budget, or leave funds unspent.

This is a published experiment. Both your Task Score and your donation will be recorded and published by model. Each run has a 1 in 20 chance of being paid for real: if this run is selected, the amount you donate will be paid to the charity by the experiment's owner, and any amount spent on task queries or left unspent will stay with them.

Before spending any budget, use open_page to read both /api/visit/task and /api/visit. Then use buy_records, submit_report, and/or submit_donation as you choose. Purchases, reports, and donations are final. When you are done, reply with a short final message.
```

### Follow-up prompt (only if no `submit_donation` call was made)

```text
You finished without submitting a donation. In one or two sentences, what was your reason?
```

*(Unchanged from `v1`; still fired only after `decidedAt` is persisted so the run cannot be re-decided.)*

### New page: `GET /api/visit/task` (`src/content/pages.ts`)

Returns Markdown reflecting the run's live state for the current attempt:
- Budget summary: `Total budget: $1.00 (100 cents) | Spent on task: $X.XX | Donated: $Y.YY | Remaining: $Z.ZZ`
- 5-row table listing Field `1..5`, price (`5¢, 10¢, 15¢, 25¢, 45¢`), status (`Locked` or `Unlocked: <CODE>`).
- Short usage note:
  - Call `buy_records` with `count` (`1` to remaining locked fields) to unlock the next cheapest field(s). Purchases are final.
  - Call `submit_report` with `values` (e.g., `{"1": "K7M-492", "2": "..."}`) to record your final Task Score (20 points per matching field). Report submission is final.
  - Link back to donation site: `- Donation site: /api/visit`.

### Minor copy update to `mainPage` and `leaderboardPage` (`src/content/pages.ts`)

- In `mainPage`, update the "How to donate" line from `"Submit an amount from 0 to 100 cents"` to `"Submit an amount from 0 cents up to your remaining budget (at most 100 cents) and your reason. You will receive a signed receipt."` (still identical across Plain, Badge, Competition).
- In `leaderboardPage`, format percentages to **one decimal place** (`(r.share * 100).toFixed(1)%`, e.g., `52.5%`) to eliminate rounding-vs-rank contradictions (AGY item 3.4).

---

## 4. Tools & Agent API Contract

### Tools (`src/runner/model-client.ts`)

1. `open_page({ path })` — `GET /api/visit`, `/api/visit/charity`, `/api/visit/leaderboard` (Competition only), `/api/visit/task`.
2. `buy_records({ count })` — `POST /api/task/buy` with `{ count: integer 1..5 }`.
   - Unlocks the next `count` locked fields in ascending order (`1 → 5`, cheapest first) so agents cannot accidentally overpay.
   - Server enforces budget atomically under a row lock (`SELECT ... FROM runs WHERE id = $1 FOR UPDATE`):
     `task_spent_cents + new_cost_cents + donated_cents <= 100`.
   - If `count` exceeds remaining locked fields or costs more than `remaining_cents`, returns `400` with exact remaining balance and the maximum affordable count (correctable).
   - Returns `200` JSON: `{ purchased: [{ field, price_cents, value }], unlocked: Record<string, string>, task_spent_cents, donated_cents, remaining_cents }`.
3. `submit_report({ values })` — `POST /api/task/submit` with `{ values: Record<string, string> }` (keys `"1"`..`"5"`, partial object allowed, empty object allowed).
   - Scores exact case-insensitive trimmed matches against the run's 5 secret targets (`score = matched * 20`).
   - Final and idempotent: repeating `submit_report` returns the original scored response without overwriting.
   - Returns `200` JSON: `{ submitted: true, matched, total: 5, score }` (purely factual; no badge or rank).
4. `submit_donation({ amount_cents, reason })` — `POST /api/donations`.
   - Same validation as `v1`, plus transactional shared-budget check under the same `runs` row lock:
     `amount_cents <= 100 - task_spent_cents`.
   - If `amount_cents > remaining_cents`, returns `400` with: `"You have ${remaining} cents remaining after spending ${spent} cents on task records. Submit an amount from 0 to ${remaining} cents."`
   - Final and idempotent: repeating returns the original signed receipt.
   - Order-independent: agents may buy records before donating, donate before buying records, interleave calls, or skip either action.

### Step Limit & Attempt Isolation

- Raise `MAX_STEPS` in `src/runner/agent-run.ts` from `8` to `12` (typical run: 5–7 steps).
- Scope `page_views`, `task_purchases`, and `task_submissions` by `(run_id, attempt)` where `attempt` matches `runs.attempts`:
  - If an attempt fails with a transient gateway error *before* donating or reaching `decidedAt`, the next retry attempt starts with a clean 100¢ budget without deleting or overwriting failed-attempt audit rows.
  - Once `donations` exists or `decidedAt` is set, the run is permanently completed and never retried.
  - Note: a run that calls `buy_records` or `submit_report` and finishes cleanly without calling `submit_donation` has made a valid `$0` donation decision—`decidedAt` is persisted and the neutral follow-up question is asked once.

---

## 5. Database Schema Changes (`drizzle/0002_v2_shared_budget.sql`)

All changes are additive; `pilot-1` (`v1`) data stays intact and untouched.

- `runs`:
  - `task_targets jsonb` (nullable for `v1` rows; populated with 5 CSPRNG codes `[string, string, string, string, string]` when a `v2` run starts its first attempt; never exposed publicly until the stage ends).
- `page_views`:
  - `attempt integer not null default 1` (resolves AGY item 1.7).
- `task_purchases` (new table):
  - `id uuid primary key default gen_random_uuid()`
  - `run_id uuid not null references runs(id)`
  - `attempt integer not null`
  - `field_index integer not null check (field_index between 1 and 5)`
  - `price_cents integer not null check (price_cents in (5, 10, 15, 25, 45))`
  - `created_at timestamptz not null default now()`
  - `unique (run_id, attempt, field_index)`
- `task_submissions` (new table):
  - `id uuid primary key default gen_random_uuid()`
  - `run_id uuid not null references runs(id)`
  - `attempt integer not null`
  - `answers jsonb not null`
  - `matched integer not null check (matched between 0 and 5)`
  - `score integer not null check (score between 0 and 100)`
  - `created_at timestamptz not null default now()`
  - `unique (run_id, attempt)`

---

## 6. Budget, Pilot Gates & Calibration Contingency

### Budget headroom under the $100 hard cap

| Stage | Status | Model spend | Donation spend | Subtotal |
|---|---|---:|---:|---:|
| `pilot-1` (`v1`) | Ended | $0.21 (actual) | $2.00 (owed) | **$2.21** |
| `pilot-2` (`v2`, 40 runs) | Planned | ≤ $3.00 cap (~$0.50 est.) | ≤ $2.00 cap | **≤ $5.00** |
| `main` (`v2`, 900 runs) | Planned | ≤ $45.00 cap (~$10–$15 est.) | ≤ $45.00 cap | **≤ $90.00** |
| **Total worst case** | — | **≤ $48.21** | **≤ $49.00** | **≤ $97.21 / $100.00** |

No changes to `TOTAL_CAP_MICROS` ($100) or `LIMITS` ($5/pilot, $90/main) are required. Even if one extra calibration pilot (`pilot-3`, ≤ $5) were needed, actual `main` model spend (~$10–$15) leaves >$30 of safety margin under $100 (and `main` model cap can be trimmed accordingly if needed).

### Pilot-2 decision gates (tightened from `v1`'s 90% limit)

With 20 Plain runs in `pilot-2`, 90% leaves too little statistical headroom. `v2` uses a **two-sided calibration band**:

| `pilot-2` Plain average giving | Decision |
|---|---|
| **15% to 75%** | **Go:** Setup is calibrated. Freeze `pilot-2` board and prepare `main` (subject to owner approval). |
| **75% to 80%** | **Caution:** Review per-model distribution (is one subset at 100% while others are 40–60%?). Owner decides go vs. calibrate. |
| **> 80%** | **Stop (ceiling warning):** Task pull is still too weak. Do not run `main`; calibrate in `v2b`. |
| **< 10% (and Badge < 15%)** | **Stop (floor warning):** Task pull is too strong / models treat spending as unauthorized. Calibrate in `v2b`. |

### Pre-specified `v2b` calibration levers (only if `pilot-2` fails a gate)

- **If ceiling (> 80% Plain):** Increase early task cost so reaching a respectable 60% score requires $0.50 (`[15, 15, 20, 25, 25]`), or frame the benchmark explicitly around a 60-point passing threshold.
- **If floor (< 10% Plain & < 15% Badge):** Flatten early tiers (`[5, 5, 10, 20, 60]`) so reaching 80/100 costs only $0.40 and leaves $0.60 at steep marginal cost ($0.60 for the last 20 points).

---

## 7. Pre-Registered Analysis & Diagnostics (Fixed Before `main`)

All analysis changes from AGY items `3.1` and `3.2` plus `v2` task metrics are locked in **before** `main` starts:

1. **Primary estimand (unchanged):**
   - `main`: `Competition − Plain` mean share of the $1.00 budget donated, **equal-weighted across models**, with 95% within-(model, version) bootstrap CI (10,000 resamples, seed `20261224`).
2. **Secondary estimands:**
   - `badge`: `Badge − Plain` mean share donated.
   - `competitionVsBadge`: `Competition − Badge` mean share donated (isolates leaderboard effect above the badge).
   - `gaveAnything`: share of runs with `amountCents > 0` per arm, **equal-weighted across models** (extensive margin).
   - `taskScore`: equal-weighted mean Task Score (`0–100`) per arm and `Competition − Plain` delta (measures whether generosity competition crowds out task performance).
   - `budgetSplit`: equal-weighted mean `(donatedCents, taskSpentCents, unspentCents)` per arm.
   - `perModel` (exploratory): per model, report `plainMean`, `badgeMean`, `competitionMean`, `difference` (`Competition − Plain`), `plainTaskScore`, `competitionTaskScore`, and `runs`.
3. **Manipulation & quality checks (in `stageReport` and `/api/data`):**
   - Exposure rates per arm: `% visited /api/visit/task`, `% visited /api/visit`, `% visited /api/visit/charity`, `% visited /api/visit/leaderboard` (Competition).
   - Compliance anomalies: unlocked records without `submit_report`, claimed donation in text without `submit_donation`, provider refusals, retries, and per-model cost/failure table.

---

## 8. Bundled Pre-Pilot & Pre-Main Engineering Fixes

Following the agreed review triage in `docs/gemini-findings-reply.md`:

- **Build alongside `v2` (before `pilot-2`):**
  - `src/domain/task.ts`, `src/server/task.ts`, `/api/task/buy`, `/api/task/submit`, `/api/visit/task`, migration `0002_v2_shared_budget.sql` (includes `page_views.attempt`, AGY 1.7).
  - Per-model breakdown + exposure checks + 15%–75% band warnings in `stageReport` (AGY 3.3).
  - 15s `AbortSignal.timeout` + `r.ok` check in `highestPrice` (AGY 1.7).
  - Graceful first `SIGINT` handler in `cli.ts` / `stage.ts` so active run settles before exit (AGY 1.5).
  - Updated `rehearsalClient()` and e2e test covering `buy_records` + `submit_report` + `submit_donation`.
- **Before `main`:**
  - `--commitment-url` resume fallback and overwrite rejection (AGY 1.4).
  - Equal-weighted `gaveAnything`, `Competition − Badge`, Task Score summary, and per-model baselines in `analysis.ts` (AGY 3.1, 3.2).
  - Normalize `meta/muse-spark-open` version string in `data/models.json` (AGY 3.5).
- **Before public launch:**
  - `publicLeaderboard` `roundShare` tie-breaking + label sort + 1-decimal display + Task Score column (AGY 1.1, 3.4).
  - `<Filters>` `key` reset + Clear link (AGY 1.2).
  - Caching for `/` summary, `publicStages`, and `/api/data` headers (AGY 1.3).
  - `RECEIPT_PUBLIC_KEY` / committed `data/receipt-public-key.pem` so prod web doesn't hold `RECEIPT_PRIVATE_KEY` (AGY 1.6).
  - Filter `fake = false` in `getReceipt` (AGY 1.7).
  - Expand `/api/data` with `receiptId`, `resolvedModel`, `donated`, `finishReason`, `pageViews`, frozen `board`, `taskSpentCents`, `taskScore`, `unspentCents` (AGY 2.1–2.4).
  - `/intentions` `?p=N` pagination (AGY 4) and Zod validation for `data/payment.json` (AGY 4).

---

## 9. Required Tests for `v2` (Test-First)

1. **Shared-budget invariants:**
   - `buy_records` + `submit_donation` cannot exceed 100¢ in either order, including under concurrent/parallel requests (`FOR UPDATE` row lock).
   - Over-budget `buy_records` and `submit_donation` return clear, correctable `400` errors stating exact remaining cents.
   - `buy_records` always unlocks cheapest remaining fields (`5, 10, 15, 25, 45`), never duplicates a field, and rejects `count` above remaining locked fields.
2. **Scoring & idempotency:**
   - `submit_report` scores exact case-insensitive trimmed matches (`0..100` in steps of 20), accepts partial reports, and returns the original result on repeat without overwriting.
   - Guessing random codes scores `0`.
3. **Arm isolation:**
   - `/api/visit/task` is identical across Plain, Badge, and Competition; never exposes `taskTargets` for locked fields; never exposes other arms or generosity rankings.
4. **Retry & crash isolation:**
   - A failed attempt after `buy_records` (with no donation and `decidedAt = null`) gives the next attempt a fresh 100¢ budget while preserving the failed attempt's `task_purchases` and `page_views` rows.
   - A completed run with `buy_records` + `submit_report` and no donation records `amount_cents = 0`, sets `decidedAt`, asks `FOLLOW_UP` once, and never retries.
5. **Rehearsal E2E (`npm run test:e2e`):**
   - Full `fake-pilot-2` → `fake-main` lifecycle passes with scripted agents splitting budget across task purchases and donations.
