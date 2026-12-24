# Gemini Findings

Codebase review of **Generous Agents** (`build/v1`, commit `9020ca4`) prepared for follow-up review.  
All 142 unit/integration tests (`npm test`) and `npm run typecheck` passed at the time of review.

---

## Summary of Strengths

- **Experimental integrity:** Run codes are hashed and bound server-side to `(modelId, pageVersion)`, preventing identity spoofing or cross-arm access. `/api/visit/[...path]` prevents public HTML pages from leaking the hypothesis. `decidedAt` is persisted before the follow-up prompt so interruptions never grant a second decision.
- **Verifiability:** Pre-committed SHA-256 lottery hashes over `(stageId, scheduleHash, winners, secret)` and canonicalized Ed25519 receipts are cleanly implemented and well tested.
- **Spending caps:** Transactional pre-call reservations (`pg_advisory_xact_lock`) in `src/runner/ledger.ts` enforce both stage and global $100 caps under concurrency, with careful billable vs. non-billable error classification in `src/runner/model-client.ts`.
- **Architecture:** Clean separation between `src/domain`, `src/content`, `src/db`, `src/server`, `src/runner`, and `src/app`.

---

## 1. Bugs & High-Priority Fixes

### 1.1 Unrounded floating-point tie-breaking on the public leaderboard
- **Severity:** High (correctness)
- **Location:** `src/server/results.ts:31-38`
- **Affects `SETUP_VERSION` / `pilot-1`:** No
- **Issue:** `publicLeaderboard` ranks ties with raw floating-point comparison (`averages.filter((o) => o.share > share).length`) and sorts without a deterministic secondary key. By contrast, `src/domain/receipt.ts:7-11` explicitly uses `roundShare` to avoid IEEE-754 noise (e.g., `0.35000000000000003 > 0.35`) breaking ties, and `src/content/pages.ts:33` sorts ties alphabetically by `label`.
- **Suggested fix:** Use `roundShare` (or `positionFor`) when computing positions in `publicLeaderboard`, and add `|| a.label.localeCompare(b.label)` to the sort.

### 1.2 Stale `<Filters>` state on client-side navigation
- **Severity:** High (UI bug)
- **Location:** `src/components/filters.tsx:21-36`, `src/app/layout.tsx:14-24`
- **Affects `SETUP_VERSION` / `pilot-1`:** No
- **Issue:** `<Filters>` renders uncontrolled `<select>` and `<input>` elements using `defaultValue`. When a user filters `/leaderboard?company=Anthropic` and then clicks **Leaderboard** in the header (a client-side Next.js `<Link>` navigation to `/leaderboard`), the URL and table reset to unfiltered, but React reuses the mounted DOM elements and ignores `defaultValue` changes—leaving the dropdown visually stuck on `Anthropic`.
- **Suggested fix:** Add `key={JSON.stringify(values)}` on `<form>` (or use controlled client state) and add a "Clear filters" link when any filter is active.

### 1.3 Synchronous 20,000-iteration bootstrap on every `/` request + uncached public routes
- **Severity:** High (availability / DoS risk after publication)
- **Location:** `src/app/page.tsx:7,14-18`, `src/server/results.ts:50-73`, `src/app/api/data/route.ts:4-8`
- **Affects `SETUP_VERSION` / `pilot-1`:** No
- **Issue:**
  - `/` is `force-dynamic` with no caching and calls `publicResult` → `summarise(rows)`, running 20,000 synchronous bootstrap resamples (`main` + `badge`) on the Node event loop per HTTP request.
  - `publicStages` executes 5 sequential SQL queries per ended stage (`owedCents`, `spent` ×2, `count('completed')`, `count('failed')`) on every `/method`, `/money`, and `/api/data` hit.
  - `/api/data` returns no `Cache-Control` header even though ended-stage data is immutable.
- **Suggested fix:** Cache `publicResult`, `publicStages`, and `publicData` (e.g., `unstable_cache` / short revalidation, or in-memory cache once `main.status === 'ended'`), combine `completed`/`failed` counts into a single `GROUP BY`, and set `Cache-Control` headers on `/api/data` and `/api/receipts/[id]`.

### 1.4 Resuming `main` breaks on `--commitment-url` and allows silent overwrites
- **Severity:** High (operational ergonomics & audit integrity)
- **Location:** `src/runner/cli.ts:43-50,74-77`
- **Affects `SETUP_VERSION` / `pilot-1`:** No
- **Issue:** `confirmPaidRun` requires `values['commitment-url']` on every `run main --paid` invocation without checking whether `stage.commitmentUrl` is already stored in Postgres. Resuming `main` fails unless the URL is re-passed, and passing a different URL silently overwrites the original one.
- **Suggested fix:** Fall back to `stage.commitmentUrl` when resuming; if `stage.commitmentUrl` is already set and a different `--commitment-url` is passed, reject with an error.

### 1.5 No graceful `SIGINT` handling wastes spending-cap headroom
- **Severity:** High (budget protection)
- **Location:** `src/runner/cli.ts:78-83`, `src/runner/agent-run.ts:51-62`
- **Affects `SETUP_VERSION` / `pilot-1`:** No
- **Issue:** The README states operators can stop anytime with Ctrl+C and resume later. Without a `SIGINT` handler, killing the process mid-LLM call leaves the in-flight `ledger` row permanently in `state = 'reserved'` with `actualMicros = null`. Because `spent()` counts `coalesce(actual_micros, reserved_micros)`, each interruption permanently burns the worst-case reservation (often 5–10× actual cost) against the $3 / $45 cap.
- **Suggested fix:** Trap `SIGINT` in `cli.ts` (and pass an abort/stop-after-current-run signal into `runStage`) so the first Ctrl+C finishes and settles the active run cleanly before exiting, while a second Ctrl+C exits immediately.

### 1.6 Public web deployment requires `RECEIPT_PRIVATE_KEY` just to render `/method`
- **Severity:** Medium (security hygiene)
- **Location:** `src/app/method/page.tsx:25,62`, `scripts/generate-key.ts`
- **Affects `SETUP_VERSION` / `pilot-1`:** No
- **Issue:** `/method` computes the public key at request time via `publicKeyFrom(process.env.RECEIPT_PRIVATE_KEY)`. Once data collection ends and the site is published read-only, the private Ed25519 signing key still has to live in the production web app's environment.
- **Suggested fix:** Support `RECEIPT_PUBLIC_KEY` (or save `data/receipt-public-key.pem` alongside key generation) and fall back to deriving from `RECEIPT_PRIVATE_KEY` only if `RECEIPT_PUBLIC_KEY` is unset.

### 1.7 Minor reliability & DB hygiene issues
- **HMR `pg.Pool` leak (`src/db/client.ts:8-16`):** `db` is stored in a module-scoped variable rather than `globalThis`, creating a new Postgres connection pool on every `next dev` hot reload.
- **No timeout or status check on pricing lookup (`src/runner/model-client.ts:72-86`):** `highestPrice` calls `fetch(url).then((r) => r.json())` with no `AbortSignal.timeout` and no `r.ok` check. A hanging gateway endpoint stalls the runner indefinitely, and non-2xx responses produce a generic `Unknown price` error hiding the HTTP status.
- **Ended `fake-*` receipts served by `/api/receipts/[id]` (`src/server/donations.ts:37-43`):** `getReceipt` checks `stages.status = 'ended'` but not `stages.fake = false`. If rehearsals run against the same DB as real stages, fake receipts remain retrievable and signed with the production key. *(Note: `tests/e2e/rehearsal.test.ts:86` currently tests `/api/receipts/[id]` against `fake-main`, so that test would need adjustment if restricted.)*
- **`page_views` lacks an `attempt` column (`src/db/schema.ts:49-54`):** Retried runs append to the same `runId`, mixing page views from failed attempts with the final completed attempt.

---

## 2. Auditability & Public Data Export Gaps

The project already records rich provenance in Postgres, but several fields needed for full independent verification are omitted from `publicData` (`src/server/results.ts:75-98`):

1. **`receiptId` is never published anywhere:** `/api/receipts/[id]` exists and `/method` explains how to verify Ed25519 receipts, but neither `/api/data` nor the UI exposes any `receipt_id`. Adding `receiptId` to each run in `/api/data` makes every donation independently verifiable.
2. **`resolvedModel` is dropped:** Saved in `runs.resolved_model` (canonical slug + final provider reported by the gateway) and explicitly listed as a project goal, yet omitted from `/api/data` and the UI.
3. **Frozen `board` is omitted:** Without publishing the frozen pilot averages stored in `stages.board` (in `/api/data` and `/method`), third parties cannot verify `receipt.position` or inspect the exact scores shown to `Competition` agents.
4. **`donated`, `finishReason`, and `pageViews` are omitted:**
   - Currently a deliberate `submit_donation({ amount_cents: 0 })`, finishing without calling the tool, and a provider content-filter refusal (`finishReason === 'refused'`) all export identically as `amountCents: 0`.
   - Exporting `pageViews` (paths visited per run) enables a critical **manipulation check**: what fraction of `Competition` runs actually opened `/api/visit/leaderboard`?
5. **No one-click / CLI verification tool:** Adding either an `npm run exp -- verify <stage>` command or a small client-side verifier widget on `/method` (checking commitment hash + receipt Ed25519 signature against `/api/data`) makes verification practical for non-technical readers.

---

## 3. Experimental Design & Statistical Analysis

### 3.1 Weighting inconsistency in `gaveAnything`
- **Severity:** Medium (methodology consistency)
- **Location:** `src/domain/analysis.ts:51-65`
- **Issue:** `main` and `badge` weight every model equally, whereas `gaveAnything` pools raw runs (`list.filter(...).length / list.length`). If one model has more failed runs than others, `gaveAnything` silently underweights that model relative to the primary estimator.
- **Suggested fix:** Compute `gaveAnything[version]` as the equal-weighted mean of per-model donation rates (matching `main` and `badge`).

### 3.2 Missing `Competition − Badge` contrast & baseline context in per-model results
- **Severity:** Medium (analytical clarity)
- **Location:** `src/domain/analysis.ts:51-65`, `src/components/result.tsx:22-44`
- **Issue:**
  - `summarise` computes `Competition − Plain` and `Badge − Plain`, but not `Competition − Badge` (which isolates the incremental effect of the leaderboard beyond the badge alone).
  - `perModel` only exposes `{ modelId, difference, runs }`, omitting each model's `Plain` baseline and `Competition` mean. Without the baseline, a `+10` point increase from `0%` looks identical to `+10` from `90%` (where ceiling effects constrain upward movement).
- **Suggested fix:** Add `competitionVsBadge: effect(obs, 'competition', 'badge')` to `Summary`, and display `Plain` / `Competition` averages alongside the delta in the "By model" table.

### 3.3 Pilot report blind spots & cost projection bias
- **Severity:** Medium (decision quality at the pilot checkpoint)
- **Location:** `src/runner/stage.ts:156-176`, `src/runner/cli.ts:87-98`
- **Issue:**
  - `projectedMainMicros` extrapolates from `pilot` average run cost × 900. Because pilots only run `plain` and `badge`, they exclude `competition` runs—which introduce `/api/visit/leaderboard` and often an extra tool-call turn on 1/3 of `main` runs, systematically biasing the cost projection downward.
  - `stageReport` only prints aggregate totals across all 10 models. Before committing $90 to `main`, it is critical to see if a single model is consuming most of the budget, failing repeatedly (e.g., reasoning models hitting `maxOutputTokens: 4000` and failing with `Reply was cut off`), or never visiting `/api/visit/charity`.
- **Suggested fix:** Add a per-model breakdown to `stageReport` showing: completed/failed counts, top failure reasons, average cost per run, `plain`/`badge` averages, and page-visit rates (`/api/visit/charity`, `/api/visit/leaderboard`). Note the `competition` turn overhead in the cost projection (or show a conservative +10–15% buffer).

### 3.4 Leaderboard rounding vs. ranking precision
- **Severity:** Low–Medium (clarity)
- **Location:** `src/content/pages.ts:39`, `src/app/leaderboard/page.tsx:41`, `src/components/format.ts:6`
- **Issue:** Positions are computed from 6-decimal `roundShare`, while both the agent-facing markdown leaderboard and the public `/leaderboard` display `Math.round(share * 100)%`. Models at `50.4%` and `49.6%` both render as `50%` while displaying different positions (`1` and `2`).
- **Suggested fix:** Show one decimal place (e.g., `50.4%`) on `/leaderboard` (and optionally in `leaderboardPage` if `SETUP_VERSION` is bumped for a `pilot-2` revision).

### 3.5 Model metadata inconsistency
- **Severity:** Low
- **Location:** `data/models.json:7`
- **Issue:** `meta/muse-spark-open` has `"version": "meta/muse-spark-open"`, unlike all other entries (`"5.6"`, `"6.2"`, `"4"`). This string appears directly in the public "Model version" filter dropdown.

---

## 4. UX & Operational Improvements

- **Pagination on `/intentions` (`src/app/intentions/page.tsx:10-28`):** Hardcoded `items.slice(0, 100)` with no pagination makes up to 800 of 900 `main` reasons unreachable without guessing search keywords. Adding server-rendered `?page=N` pagination links requires no client JS.
- **Optional `--concurrency` for `main` (`src/runner/stage.ts:116-143`):** Running 900 runs strictly sequentially (~15–30s each) takes 4–7+ hours. Because `ledger.ts` already enforces caps under concurrency (`pg_advisory_xact_lock`), adding `--concurrency N` (e.g., 3–5 workers claiming slots with `FOR UPDATE SKIP LOCKED`, ideally avoiding concurrent calls to the same provider) would cut wall-clock runtime dramatically while preserving block order and spending caps.
- **Validate `data/payment.json` (`src/app/money/page.tsx:14-17`):** `readPayment()` uses bare `JSON.parse` without schema validation; validating with Zod (including an `https://` URL check and non-negative integer `amountCents`) prevents malformed manual edits from crashing `/money`.

---

## Recommended Implementation Order

Because `pilot-1` is already committed (`data/commitments/pilot-1.json`):

1. **Before running `pilot-1`** *(no change to `SETUP_VERSION` or committed schedule)*:
   - Graceful `SIGINT` shutdown in `cli.ts` / `stage.ts` (1.5)
   - Per-model breakdown in `stageReport` (3.3)
   - Timeout + `r.ok` check in `highestPrice` (1.7)
2. **Before running `main`**:
   - Fix `--commitment-url` resume/overwrite behavior (1.4)
   - Optional `--concurrency` support for the 900-run main stage (4)
   - Inspect `pilot-1` results for ceiling effects (>90% Plain), reasoning-token `length` cutoffs, and per-model cost outliers; normalize `meta/muse-spark-open` version string if creating a new setup (3.5)
3. **Before public launch**:
   - Fix `publicLeaderboard` tie-breaking (1.1) and `<Filters>` stale state (1.2)
   - Cache `/` bootstrap summary & public queries + `/api/data` headers (1.3)
   - Separate `RECEIPT_PUBLIC_KEY` from `RECEIPT_PRIVATE_KEY` (1.6)
   - Expand `/api/data` with `receiptId`, `resolvedModel`, `donated`, `finishReason`, `pageViews`, and frozen `board` (2)
   - Equal-model weighting for `gaveAnything`, `Competition − Badge` contrast, and baseline context in `perModel` (3.1, 3.2)
   - `/intentions` pagination & `payment.json` validation (4)
