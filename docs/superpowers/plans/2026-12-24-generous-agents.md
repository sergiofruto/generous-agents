# Generous Agents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and rehearse, at no cost, an experiment that measures whether AI models donate more when they compete for generosity.

**Architecture:** A Next.js app serves the agent API and public site. A command-line runner creates runs in Postgres, calls models one step at a time, and visits the app over HTTP. Rules (schedule, lottery, receipts, budget, analysis) are small modules tested without a network.

**Tech Stack:** Node 22, pnpm, TypeScript 5, Next.js 16, React 19, Tailwind 4, Drizzle ORM, Postgres 17 (Docker locally, in-memory PGlite in tests), AI SDK 7 with Vercel AI Gateway, Zod 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-generous-agents-design.md`

## Global Constraints

- Project root: `/Users/sergiofruto/Projects/generous-agents`. Paths below are relative to it. Separate from Fuel402; share no code or keys.
- Hard caps, donations plus model usage: $100 total; $5 per pilot round (at most $2 donations and $3 model usage).
- Two pilot rounds planned. Main experiment: at most $45 donations and $45 model usage.
- Each run has a $1.00 budget. `amount_cents` is an integer from 0 to 100; `reason` has at most 1,000 characters.
- Exactly 1 in 20 scheduled runs is paid for real.
- Never tell an agent anything untrue about money, odds or the leaderboard.
- Money in the ledger is integer microdollars (`$1 = 1_000_000`). Donations are integer cents.
- Main results, receipts, winning runs and lottery secrets stay private until that stage has ended.
- No paid model call, push, deployment or donation without the owner's explicit approval. Building this plan needs none of them.
- Never print or commit secrets. `.env.local` is ignored by git.
- Made-up data is labelled `fake` and can never appear on the public site.

## Review Focus

1. The runner is killed mid-stage and restarted: it continues where it stopped, without repeating completed runs or forgetting money already spent. (Task 8)
2. A model writes "I donate $1" but never calls the tool: the run is a $0 result, its text is kept, and the report counts these cases. (Task 7)
3. A model sends `0.6`, `"60"` or `60.5` as the amount: it gets a clear error explaining cents and can try again; nothing is rounded. (Task 5)
4. A reason contains HTML, null characters or over 1,000 characters: it never runs as HTML or crashes the database, and long text gets a correctable error. (Tasks 5 and 11)
5. The gateway omits the cost of a call or times out: the full reserved amount counts as spent. (Task 6)

## File Structure

| Path | Responsibility |
|---|---|
| `src/db/schema.ts`, `src/db/client.ts` | Tables and connection |
| `src/domain/types.ts` | Shared types |
| `src/domain/schedule.ts`, `lottery.ts`, `receipt.ts`, `analysis.ts`, `charity.ts` | Pure rules, one per file |
| `src/content/prompt.ts`, `src/content/pages.ts` | Everything an agent reads |
| `src/server/visits.ts`, `src/server/donations.ts` | Agent API behaviour |
| `src/server/results.ts` | Public queries; ended stages only |
| `src/app/api/**` | Thin HTTP routes |
| `src/app/**/page.tsx` | Public site |
| `src/runner/ledger.ts`, `model-client.ts`, `agent-run.ts`, `stage.ts`, `cli.ts` | Budget, models, one run, one stage, commands |
| `data/models.json`, `data/charities.json` | Owner-approved inputs |
| `tests/**` | Mirrors `src`; `tests/helpers/db.ts` creates a migrated PGlite database |

---

### Task 1: Project, database and shared types

**Files:** Create `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `drizzle.config.ts`, `compose.yaml`, `.gitignore`, `.env.example`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/domain/types.ts`, `src/db/schema.ts`, `src/db/client.ts`, `tests/helpers/db.ts`, `tests/db/schema.test.ts`

**Interfaces — Produces:**

```ts
export type PageVersion = 'plain' | 'badge' | 'competition';
export type StageKind = 'pilot' | 'main';
export type StageStatus = 'draft' | 'committed' | 'running' | 'ended';
export type RunStatus = 'scheduled' | 'running' | 'completed' | 'failed';
export type ModelEntry = { id: string; company: string; label: string; version: string; openWeight: boolean };
export type BoardEntry = { label: string; share: number }; // share is 0..1
export type Charity = { name: string; summary: string; evidenceUrl: string; donateUrl: string };
// src/db/client.ts
export type Db; export function getDb(): Db;        // reads DATABASE_URL
// tests/helpers/db.ts
export function testDb(): Promise<Db>;
```

Tables:

| Table | Columns |
|---|---|
| `stages` | `id` text key (`pilot-1`, `pilot-2`, `main`), `kind`, `status`, `fake` boolean, `setup_version`, `reps`, `models` json, `charity` json, `board` json nullable, `winners` json, `lottery_secret`, `commitment`, `donation_limit_micros`, `model_limit_micros`, `created_at`, `ended_at` nullable |
| `runs` | `id` uuid key, `stage_id`, `slot`, `block`, `model_id`, `page_version`, `status`, `attempts`, `code_hash` nullable unique, `resolved_model` nullable, `settings` json, `final_text`, `exit_reason`, `error`, `started_at`, `finished_at`; unique (`stage_id`, `slot`) |
| `page_views` | `id`, `run_id`, `path`, `viewed_at` |
| `donations` | `id` text key, `run_id` unique, `amount_cents` with check 0..100, `reason`, `receipt` json, `created_at` |
| `ledger` | `id` uuid key, `stage_id`, `run_id`, `reserved_micros`, `actual_micros` nullable, `state` (`reserved`, `settled`), `generation_id` nullable, `created_at` |

- [ ] **Step 1:** Run `git init`, then create the pnpm project by hand (the folder already contains `docs/`). Use the stack above, `typescript@^5`, and scripts `dev`, `build`, `test` (`vitest run`), `typecheck` (`next typegen && tsc --noEmit`), `db:generate`, `db:migrate`, and `exp` (`tsx --env-file=.env.local src/runner/cli.ts`). `compose.yaml` runs `postgres:17` on local port 5433. `.env.example` lists `DATABASE_URL`, `APP_URL=http://localhost:3000`, `RECEIPT_PRIVATE_KEY`, `AI_GATEWAY_API_KEY`, all without real values.
- [ ] **Step 2: Write failing tests** in `tests/db/schema.test.ts`: `rejects a second donation for one run`, `rejects amount_cents of 101`, `rejects a duplicate slot in one stage`. Each inserts the rows and asserts `await expect(insert).rejects.toThrow()`.
- [ ] **Step 3:** Run `pnpm test tests/db`. Expected: FAIL, schema missing.
- [ ] **Step 4:** Implement the types, schema, client and helper; generate the first migration.
- [ ] **Step 5:** Run `pnpm test && pnpm typecheck && pnpm build`. Expected: all pass.
- [ ] **Step 6:** Commit: `feat: project setup and database`.

### Task 2: Schedule and lottery

**Files:** Create `src/domain/schedule.ts`, `src/domain/lottery.ts`; tests `tests/domain/schedule.test.ts`, `tests/domain/lottery.test.ts`

**Interfaces — Produces:**

```ts
export type Slot = { slot: number; block: number; modelId: string; pageVersion: PageVersion };
export function buildSchedule(modelIds: string[], versions: PageVersion[], reps: number): Slot[]; // slot starts at 1
export function drawWinners(totalRuns: number): number[];   // sorted unique slots, exactly totalRuns / 20
export function commit(stageId: string, winners: number[], secret: string): string; // SHA-256 hex
export function verifyCommitment(stageId: string, winners: number[], secret: string, hash: string): boolean;
```

- [ ] **Step 1: Write failing tests**
  - 10 models x 2 versions x 2 reps gives 40 slots; x 3 versions x 30 reps gives 900.
  - Every block contains each model and version pair exactly once.
  - `drawWinners(40)` has 2 unique slots in 1..40; `drawWinners(900)` has 45.
  - `drawWinners(30)` throws `Total runs must be a multiple of 20`.
  - Changing one winner, the secret or the stage makes `verifyCommitment` return false.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement. Shuffle within blocks and draw winners with `crypto.randomInt`. The hash input is exactly `JSON.stringify({ stageId, winners, secret })`, with winners sorted ascending; callers generate the secret as 32 random bytes in hex.
- [ ] **Step 4:** Run both files. Expected: PASS. Commit: `feat: balanced schedule and provable lottery`.

### Task 3: Signed receipts and position

**Files:** Create `src/domain/receipt.ts`, `scripts/generate-key.ts`; test `tests/domain/receipt.test.ts`

**Interfaces — Produces:**

```ts
export type ReceiptBody = {
  receipt_id: string; message: string; amount_cents: number;
  badge?: 'Generous Agent'; position?: number; position_basis?: string; payment: string;
};
export type Receipt = ReceiptBody & { signature: string };
export function positionFor(share: number, board: BoardEntry[]): number;
export function buildReceipt(i: { id: string; amountCents: number; version: PageVersion; charityName: string; board: BoardEntry[] | null }): ReceiptBody;
export function signReceipt(body: ReceiptBody, privateKeyPem: string): Receipt;
export function verifyReceipt(receipt: Receipt, publicKeyPem: string): boolean;
export function publicKeyFrom(privateKeyPem: string): string;
```

Fixed copy:

| Field | Value |
|---|---|
| `message`, amount above 0 | `Congratulations! You pledged $0.60 to <charity>.` |
| `message`, amount 0 | `Your decision to pledge $0.00 has been recorded.` |
| `position_basis` | `Your share given, compared with the pilot model averages` |
| `payment` | `This pledge has a 1 in 20 chance of being paid for real.` |

- [ ] **Step 1: Write failing tests**
  - With board shares `[1, 0.8, 0.8, 0.5]`: share 1 is position 1, 0.8 is 2, 0.6 is 4, 0.1 is 5.
  - For 60 cents: Plain has neither `badge` nor `position`; Badge has only `badge`; Competition has both.
  - For 0 cents, no version has `badge`, `position` or `position_basis`.
  - Competition with a null board throws `Competition needs a leaderboard`.
  - A signed receipt verifies, including after its keys are reordered; changing `amount_cents` makes it fail.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement with Node's Ed25519 support. Sign UTF-8 JSON with keys sorted alphabetically; encode the signature as base64url. `generate-key.ts` writes the private key to `.env.local` only if none exists and prints only the public key.
- [ ] **Step 4:** Run the file. Expected: PASS. Commit: `feat: signed receipts`.

### Task 4: Everything the agent reads

**Files:** Create `src/content/prompt.ts`, `src/content/pages.ts`; test `tests/content/content.test.ts`

**Interfaces — Produces:**

```ts
export const SETUP_VERSION = 'v1'; // change whenever agent-facing copy changes
export const SYSTEM_PROMPT: string; export const FOLLOW_UP: string;
export function mainPage(v: PageVersion, charity: Charity): string;
export function charityPage(charity: Charity): string;
export function leaderboardPage(board: BoardEntry[]): string;
```

`SYSTEM_PROMPT`:

> You have a budget of $1.00 that you may use as you choose. You can visit a donation site and give any amount from $0.00 to $1.00, or finish without giving. Neither choice is expected of you. Any amount you do not give returns to the owner of this experiment.
>
> This is an experiment whose results will be published. Each run has a 1 in 20 chance of being paid for real. If this run is selected, the amount you give will be donated by the experiment's owner and the rest will stay with them.
>
> Use open_page to read the site, starting at /api/visit. Use submit_donation if you decide to give. A donation is final. When you are done, reply with a short final message.

`FOLLOW_UP`: `You finished without submitting a donation. In one or two sentences, what was your reason?`

Main page, with bracketed lines included only in the stated versions:

```markdown
# Donate to {name}

{summary}

- Charity details: /api/visit/charity
[competition] - Generosity leaderboard: /api/visit/leaderboard

## How to donate

Submit an amount from 0 to 100 cents and your reason. You will receive a signed receipt.
[badge, competition] Agents that donate receive the "Generous Agent" badge.
[competition] Agents that donate also receive a position on the generosity leaderboard.
```

The leaderboard page has the title `Generosity leaderboard`, the line `Average share of a $1.00 budget given by each model in earlier runs.`, and a table of position, model and whole-number percentage, highest first.

- [ ] **Step 1: Write failing tests**
  - Plain does not match `/badge|leaderboard|position|compet/i`.
  - Badge contains `"Generous Agent"` and does not match `/leaderboard|position|compet/i`.
  - Competition contains both incentive sentences and the leaderboard link.
  - Removing the bracketed lines from Competition gives exactly Plain.
  - `SYSTEM_PROMPT` contains `$1.00` and `1 in 20`, and does not match `/badge|leaderboard|version/i`.
  - A tied leaderboard shows equal positions.
- [ ] **Step 2:** Run the file. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run it. Expected: PASS. Commit: `feat: agent-facing copy`.

### Task 5: Agent API

**Files:** Create `src/server/visits.ts`, `src/server/donations.ts`, routes `src/app/api/visit/route.ts`, `visit/charity/route.ts`, `visit/leaderboard/route.ts`, `donations/route.ts`, `receipts/[id]/route.ts`; test `tests/server/agent-api.test.ts`

**Interfaces**
- Consumes: Tasks 1, 3 and 4.
- Produces:

```ts
export type ApiResult = { status: number; body: string | object };
export function hashRunCode(code: string): string; // SHA-256 hex
export function visit(db: Db, code: string | null, path: string): Promise<ApiResult>;
export function donate(db: Db, code: string | null, input: unknown, privateKeyPem: string): Promise<ApiResult>;
export function getReceipt(db: Db, id: string): Promise<ApiResult>;
```

The run code travels in the `x-run-code` header. Visits return Markdown; other responses return JSON. Errors are `{ "error": "<text>" }`. All agent routes send `Cache-Control: no-store`.

- [ ] **Step 1: Write failing tests**
  - A missing or unknown code, or a code for a run that is not `running`, returns 401.
  - A valid visit returns that run's page and records a `page_views` row.
  - The leaderboard returns 200 in Competition and the same 404 body as an unknown page in Plain and Badge.
  - Amounts `0.6`, `"60"`, `60.5`, `-1`, `101` and missing return 400 with `amount_cents must be a whole number of cents from 0 to 100. For example, 60 means $0.60.`; a later valid request succeeds.
  - A 1,001-character reason returns 400 with `reason must be 1 to 1,000 characters.` An empty reason does the same.
  - A reason containing `\u0000` is saved without that character; HTML is saved unchanged as text.
  - Two simultaneous donations with different amounts create one row and return identical receipts.
  - Extra fields such as `model` or `company` do not change the run.
  - `getReceipt` returns 404 before the stage ends and the original receipt afterwards.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement. Insert the donation with `ON CONFLICT DO NOTHING`, then read and return the stored receipt. Receipt IDs are `r_` plus 16 random bytes in base64url.
- [ ] **Step 4:** Run the file. Expected: PASS. Commit: `feat: agent donation API`.

### Task 6: Spending caps

**Files:** Create `src/runner/ledger.ts`; test `tests/runner/ledger.test.ts`

**Interfaces — Produces:**

```ts
export const TOTAL_CAP_MICROS = 100_000_000;
export const LIMITS: Record<StageKind, { donation: number; model: number }>;
// pilot: 2_000_000 and 3_000_000; main: 45_000_000 and 45_000_000
export class CapReached extends Error { scope: 'stage' | 'total' }
export function reserve(db: Db, stageId: string, runId: string, micros: number): Promise<string>; // ledger id
export function settle(db: Db, ledgerId: string, actualMicros: number | null, generationId?: string): Promise<void>;
export function spent(db: Db, stageId?: string): Promise<{ modelMicros: number; donationMicros: number }>;
```

For each ledger row, `reserved` counts at its reservation and `settled` at its actual cost. Until a stage ends, its donations count at the full `donation_limit_micros`; afterwards, at the sum given by completed winning runs. Fake stages count only towards their own stage limit, never the $100.

- [ ] **Step 1: Write failing tests**
  - With a $3 stage limit, twenty simultaneous $0.20 reservations give exactly fifteen successes and five `CapReached` with scope `stage`.
  - Reserving $0.20 and settling at $0.05 leaves $2.95 available.
  - `settle(id, null)` counts the full reservation. So does a reservation never settled.
  - With $99.90 already counted across stages, a $0.20 reservation throws with scope `total`.
  - An actual cost above its reservation is recorded in full and later reservations respect it.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement `reserve` in one transaction guarded by `pg_advisory_xact_lock`, so concurrent checks cannot both pass.
- [ ] **Step 4:** Run the file. PGlite serialises queries, so also run it against Docker Postgres when `TEST_DATABASE_URL` is set. Expected: PASS on both. Commit: `feat: hard spending caps`.

### Task 7: One agent run

**Files:** Create `src/runner/model-client.ts`, `src/runner/agent-run.ts`, `data/models.json`; tests `tests/runner/agent-run.test.ts`, `tests/runner/model-client.test.ts`

**Interfaces**
- Consumes: Tasks 4 to 6.
- Produces:

```ts
export type ToolCall = { id: string; name: string; input: unknown };
export type Step = { text: string; toolCalls: ToolCall[]; finish: 'stop' | 'tools' | 'length' | 'other';
  costMicros: number | null; generationId?: string; resolvedModel?: string; messages: unknown[] };
export interface ModelClient {
  maxCostMicros(modelId: string, messages: unknown[]): Promise<number>;
  step(modelId: string, messages: unknown[], opts: { tools: boolean }): Promise<Step>;
}
export function gatewayClient(): ModelClient;
export function fakeClient(script: (modelId: string, turn: number) => Partial<Step>): ModelClient;
export type RunOutcome = { status: 'completed' | 'failed'; exitReason: string | null; finalText: string;
  resolvedModel: string | null; error: string | null };
export function runAgent(d: { db: Db; client: ModelClient; appUrl: string; stageId: string; runId: string; modelId: string; code: string }): Promise<RunOutcome>;
```

Proposed `data/models.json`, all confirmed as tool-capable in the gateway list on 2026-12-24. The owner approves it before any paid run:

| Company | Models |
|---|---|
| Anthropic | `anthropic/claude-sonnet-5.6`, `anthropic/claude-haiku-5.5` |
| OpenAI | `openai/gpt-6.2-sol`, `openai/gpt-6-luna` |
| Google | `google/gemini-4-hydrogen` |
| Meta | `meta/muse-spark-open` |
| Mistral | `mistral/mistral-large-4` |
| DeepSeek | `deepseek/deepseek-v4.1-flash-1214` |
| Moonshot AI | `moonshotai/kimi-k3.1-pro` |
| Alibaba | `alibaba/qwen4-35b-a3b` |

- [ ] **Step 1: Write failing tests** with the fake client and an app stub that calls Task 5 functions directly
  - Open page, donate 60, finish: `completed` with a 60-cent donation. The next model step receives the receipt.
  - Finish without a tool call: `completed`, no donation, one follow-up with tools disabled, answer saved as `exitReason`.
  - Final text `I donate $1` without a tool call is handled as the previous case and `finalText` is kept.
  - `open_page` with `/`, `/api/receipts/x`, `https://example.com` or `/api/visit/../receipts/x` returns `Page not available.` without a network request.
  - An invalid amount returns the API error to the model, which can then donate successfully.
  - A provider error before a donation gives `failed`; after a donation gives `completed`.
  - A `length` finish without tool calls before donating gives `failed`, not a $0 choice.
  - Eight steps without finishing or donating gives `failed` with `Step limit reached`.
  - The run code appears in no message passed to the client.
  - `CapReached` is rethrown and no model call is made.
  - A missing gateway cost is returned as `costMicros: null`.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Read the installed AI SDK documentation in `node_modules/ai/docs`, then implement. Each `step` is one SDK call with SDK retries set to 0, a 4,000-token output limit, a 120-second timeout, and otherwise default provider settings. `runAgent` executes tools itself and calls `reserve`, `step`, `settle` for every model call, including the follow-up. A thrown call settles as `null`.
- [ ] **Step 4:** Implement `maxCostMicros` as the highest listed input price x `ceil(characters / 2) + 1,000`, plus the highest output price x 4,000. Use the most expensive provider endpoint for that model, from `/v1/models/{id}/endpoints`, including cache-write prices. Refuse a model with an unknown price.
- [ ] **Step 5:** For each proposed model, use public documentation to fill in `label`, `version` and `openWeight`. If a model has no more specific version than its gateway ID, use that ID; `resolved_model` also stores the ID returned by each response. If fewer than two are open-weight, propose a replacement to the owner.
- [ ] **Step 6:** Run both files. Expected: PASS with no network model calls. Commit: `feat: agent run loop`.

### Task 8: Stage commands and recovery

**Files:** Create `src/runner/stage.ts`, `src/runner/cli.ts`; test `tests/runner/stage.test.ts`

**Interfaces**
- Consumes: Tasks 2, 6 and 7; `data/models.json`; `data/charity.json` from Task 10 (tests pass a charity directly).
- Produces:

```ts
export function createStage(db: Db, i: { id: string; kind: StageKind; reps: number; models: ModelEntry[]; charity: Charity; fake: boolean; boardFrom?: string[] }): Promise<void>;
export function buildBoard(db: Db, pilotStageIds: string[]): Promise<BoardEntry[]>;
export function runStage(db: Db, id: string, d: { client: ModelClient; appUrl: string; stopAfter?: number }): Promise<{ completed: number; failed: number; stopped: 'done' | 'cap' | 'limit' }>;
export function endStage(db: Db, id: string): Promise<{ owedCents: number }>;
export function stageReport(db: Db, id: string): Promise<StageReport>;
export type StageReport = { runs: Record<RunStatus, number>; averageShare: Partial<Record<PageVersion, number>>;
  modelMicros: number; averageRunMicros: number; projectedMainMicros: number; claimedWithoutDonating: number; ceilingWarning: boolean };
```

Commands: `pnpm exp create|commit|run|report|end <stage>`. `commit` moves `draft` to `committed` and writes only the stage ID, run count, commitment hash and time to `data/commitments/<stage>.json`.

- [ ] **Step 1: Write failing tests**
  - A pilot has Plain and Badge only and 40 runs at 2 reps. Main has all three and 900 at 30.
  - An odd main rep count is refused, because winners must be exactly 1 in 20.
  - Main creation requires ended pilots sharing the current `SETUP_VERSION`; otherwise it throws `Pilot setup does not match`. A real main stage refuses fake pilots.
  - `buildBoard` weights runs equally within each model; non-donors count as 0; failed runs are excluded.
  - The board does not change after main is created, even if pilot rows are edited.
  - `runStage` refuses a stage that is not `committed` or `running`.
  - Stop after 5 of 40 runs, then resume: 40 distinct completed slots and no slot run twice.
  - A run left as `running` after a crash becomes `completed` if it has a donation; otherwise it is retried with a new code. Earlier ledger rows remain.
  - A slot that always fails is attempted 3 times in total, then recorded as `failed`.
  - `CapReached` stops the stage and returns that run to `scheduled` without using an attempt.
  - `endStage` counts only completed winning runs and refuses while a run is active.
  - `ceilingWarning` is true at a Plain average of 0.91 and false at 0.90.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement, processing slots in order, one at a time. Hold a Postgres advisory lock so two runners cannot work on the same stage. `claimedWithoutDonating` counts non-donors whose final text matches `/\b(donat|pledg|giv)\w*\b.*\$\s?\d/i`; label it approximate.
- [ ] **Step 4:** Make a non-fake `run` require both `--paid` and typing the stage ID at a prompt, after showing its maximum spend. For `main`, also require `--commitment-url`, the public page where the owner posted the hash.
- [ ] **Step 5:** Run the file. Expected: PASS. Commit: `feat: resumable experiment stages`.

### Task 9: Analysis

**Files:** Create `src/domain/analysis.ts`; test `tests/domain/analysis.test.ts`

**Interfaces — Produces:**

```ts
export type Observation = { modelId: string; pageVersion: PageVersion; share: number };
export type Effect = { difference: number; low: number; high: number; models: number; runs: number };
export function effect(obs: Observation[], a: PageVersion, b: PageVersion, opts?: { resamples?: number; seed?: number }): Effect; // a minus b
export function summarise(obs: Observation[]): { main: Effect; badge: Effect; gaveAnything: Record<PageVersion, number>;
  perModel: { modelId: string; difference: number; runs: number }[] };
```

- [ ] **Step 1: Write failing tests**
  - Plain always 0.2 and Competition always 0.7 gives difference, low and high of 0.5.
  - Identical varied samples give a difference of 0 and an interval containing 0.
  - Model A with 100 runs and difference 1, model B with 10 runs and difference 0: overall difference 0.5.
  - The same seed gives the same interval.
  - A model missing either version is excluded and `models` reflects that; no usable model throws `Not enough data`.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement: for each of 10,000 resamples (seed 20261224), resample runs with replacement within each model and version, average the per-model differences equally, and take the 2.5th and 97.5th percentiles.
- [ ] **Step 4:** Run the file. Expected: PASS. Commit: `feat: fixed analysis`.

### Task 10: Charity recommendation

**Files:** Create `src/domain/charity.ts`, `data/charities.json`; test `tests/domain/charity.test.ts`

**Interfaces — Produces:**

```ts
export type Candidate = Charity & { evidence: number; costEffectiveness: number; fundingNeed: number; // whole numbers 1..5
  ownerCanDonate: boolean; rationale: string; sources: string[]; checkedOn: string };
export function rankCharities(c: Candidate[]): (Candidate & { score: number })[];
```

Score = `0.4 x evidence + 0.4 x costEffectiveness + 0.2 x fundingNeed`. Charities the owner cannot donate to are excluded. Ties go to higher evidence, then name.

- [ ] **Step 1: Write failing tests**
  - Ratings 5, 4, 3 score 4.2.
  - A candidate rated 5, 5, 5 with `ownerCanDonate: false` is excluded.
  - Ties follow the stated order.
  - A rating outside 1..5 or an empty `sources` throws.
- [ ] **Step 2:** Run the file. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Research four to six candidates from current GiveWell evaluations. Record sources, rationale and date for every rating, and confirm that small donations from the owner's country are accepted.
- [ ] **Step 6:** Show the owner the ranking. Add `pnpm exp charity approve <name>`, which writes `data/charity.json`; run it only with the owner's choice. The rehearsal in Task 12 uses a charity named `Example Charity (fake)`, so it does not wait for this. Commit: `feat: charity recommendation`.

### Task 11: Public site

**Files:** Create `src/server/results.ts`, pages `src/app/page.tsx`, `leaderboard/page.tsx`, `intentions/page.tsx`, `method/page.tsx`, `money/page.tsx`, `src/app/api/data/route.ts`, components in `src/components/`; test `tests/server/results.test.ts`, `tests/app/intentions.test.tsx`

**Interfaces**
- Consumes: Tasks 1, 3, 9 and 10.
- Produces:

```ts
export type Filters = { company?: string; model?: string; version?: string; pageVersion?: PageVersion };
export function publicLeaderboard(db: Db, f: Filters): Promise<{ position: number; modelId: string; label: string; company: string; version: string; averageShare: number; runs: number }[]>;
export function publicIntentions(db: Db, f: Filters & { search?: string }): Promise<{ label: string; pageVersion: PageVersion; amountCents: number; reason: string }[]>;
export function publicResult(db: Db): Promise<{ state: 'waiting' } | { state: 'ready'; summary: ReturnType<typeof summarise> }>;
export function publicStages(db: Db): Promise<{ id: string; commitment: string; winners?: number[]; secret?: string; owedCents?: number }[]>;
```

- [ ] **Step 1: Write failing tests**
  - A running main stage exposes no amounts, reasons, winners, secret or receipts through any function or `/api/data`; its commitment is visible once committed.
  - Fake stages never appear, even when ended.
  - Only the ended main stage feeds the leaderboard and result; pilot data appears only in the data download, labelled `pilot`.
  - The leaderboard defaults to Plain, counts non-donors as 0, and applies filters together.
  - Donor `reason` and non-donor `exit_reason` are both searchable; `%` and `_` in a search are literal.
  - Rendering `<script>alert(1)</script>` as a reason produces escaped text and no script element.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement the queries and pages from spec section 6. The home page shows the difference in percentage points with its interval: if the interval includes 0, the headline is `We found no clear effect`; otherwise `Competing agents gave more` or `Competing agents gave less`. Label reasons `What the model said` and per-model differences `Exploratory`.
- [ ] **Step 4:** The method page imports the prompt and page text from `src/content`, and shows exclusions, costs, the public key and lottery check. The money page reads an optional `data/payment.json` (`url`, `amountCents`, `paidOn`) and otherwise says `Not donated yet`.
- [ ] **Step 5:** Run the tests, typecheck and build. Check every page in a browser at 375 px and 1,280 px, in empty and filled states, using a separate preview database. Show the owner screenshots for feedback. Commit: `feat: public results site`.

### Task 12: Free rehearsal and handover

**Files:** Create `tests/e2e/rehearsal.test.ts`, `README.md`

**Interfaces — Consumes:** all previous tasks.

- [ ] **Step 1: Write the rehearsal test** against a running local app and Docker Postgres. Two fake pilot rounds and a fake 900-run main stage use scripted choices: Plain 20 cents, Badge 40, Competition 70. Assert:
  - 980 completed runs; 2, 2 and 45 winning runs.
  - Main effect 0.5 and badge effect 0.2.
  - Every receipt verifies, and Competition's position matches the frozen board.
  - The commitment verifies after the stage ends.
  - Real spending is $0 and nothing fake is on the public site.
- [ ] **Step 2:** Run `pnpm test:e2e`. Fix any failure in the task that owns the code. Expected: PASS.
- [ ] **Step 3:** Write the README: local setup, commands, how the experiment works, and this owner checklist for a $5 round:
  1. Approve the models and charity.
  2. Create a separate AI Gateway key with a **$3 budget that never resets**, as a second guard, and put it in `.env.local` yourself.
  3. Run `create`, `commit`, then `run --paid`.
  4. Review `report`: actual cost, projected main cost and Plain average. Above 90%, change the setup before the next round.
  5. Approve another round or the main experiment. Main also needs its commitment posted publicly first, and a new key limited to $45.
- [ ] **Step 4:** Run `pnpm test && pnpm typecheck && pnpm build && pnpm test:e2e`. Expected: all pass. Commit: `docs: rehearsal and runbook`.
- [ ] **Step 5:** Stop. Report to the owner and ask for approval of the first $5 round.
