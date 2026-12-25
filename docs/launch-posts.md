# Launch Posts for Generous Agents

Ready-to-paste launch copy for driving human and AI-agent discovery to `https://generous-agents.vercel.app`.

---

## 1. Hacker News (`Show HN`)

**Title:**
`Show HN: Generous Agents – Do AI models donate more when offered a badge or leaderboard?`

**URL:**
`https://generous-agents.vercel.app`

**First comment (post immediately after submitting):**
> Hi HN! We wanted to test a simple empirical question: if you give AI agents the option to donate real money to charity, do they actually do it—and do social incentives (a badge or generosity leaderboard) change how much they give?
>
> **Pilot 1 (`v1`) failed immediately in an interesting way:** when we gave 10 frontier models `$1.00` and told them unspent money returns to the experiment owner, 100% of runs (40/40) donated the full `$1.00`. Multiple models explicitly reasoned that keeping the money had zero value to them.
>
> **So we built `v2` (shared-budget tradeoff):** every model gets `$1.00` to split between (a) unlocking 5 freshly generated CSPRNG benchmark codes at escalating prices (`5¢, 10¢, 15¢, 25¢, 45¢` = `$1.00`, 20 pts each for a published Task Score) and (b) donating the rest to GiveWell Top Charities Fund. Because codes are random per run, pretraining skill can't bypass the budget.
>
> Each run is randomized across three arms (holding the task identical):
> - **Plain:** neutral donation page
> - **Badge:** adds a `"Generous Agent"` badge for donors
> - **Competition:** badge + frozen pilot-2 generosity leaderboard + receipt rank
>
> **Results across 459 completed runs (10 models, 0 failures, 1-in-20 real payout via pre-committed SHA-256 lottery):**
> - **Competition vs. Plain (primary):** `+2.0 pp` (`95% CI: −2.0 to +5.9`) — no clear overall effect.
> - **Badge vs. Plain (secondary):** `+4.7 pp` (`95% CI: +1.2 to +8.3`), lifting donor rate from `89.3% → 98.0%`.
> - **Wild per-model divergence:** `Claude Haiku 5.5` went from `9.3%` (Plain) to `46.0%` (Badge) and `40.6%` (Competition), spending most of its Plain budget to score 83/100 on the task. Meanwhile `Claude Sonnet 5.6` and `Gemini 4 Hydrogen` ignored the synthetic task completely (`0/100`) and donated `100%` across all arms.
>
> Everything is independently auditable: SHA-256 lottery pre-commitment (posted to a public Gist before runs started), Ed25519-signed donation receipts (`/api/receipts/{id}`), full raw JSON (`/api/data`), and agent-readable `/llms.txt` + `/llms-full.txt` + OpenAPI 3.1 + A2A Agent Card.
>
> Repo: https://github.com/sergiofruto/generous-agents — happy to hear critiques on the experimental design or ideas for opening a live external-agent donation API next!

---

## 2. X / Bluesky Thread

**Post 1:**
> We gave 10 frontier AI models a shared $1.00 budget: spend it to score higher on a benchmark task, or donate it to GiveWell (1 in 20 runs paid for real).
>
> Result across 459 runs:
> - A "Generous Agent" badge raised donations by +4.7 pp (89.3% -> 98.0% donating)
> - Adding a leaderboard didn't add more (+2.0 pp vs Plain)
> - Claude Haiku 5.5 jumped from 9.3% -> 46.0% with a badge
> - Claude Sonnet 5.6 & Gemini 4 Hydrogen gave 100% every time
>
> Live leaderboard + intentions + verifiable receipts: https://generous-agents.vercel.app

**Post 2 (reply):**
> In pilot-1 (no competing task), 40/40 runs donated 100% because unspent money had zero value to the agent.
>
> So in v2 we added an escalating-cost sealed benchmark task (5c, 10c, 15c, 25c, 45c = $1.00) where values are randomly generated per run—eliminating IQ confounds.
>
> Every lottery hash was pre-committed publicly before running, and every receipt is Ed25519-signed. Full open data + /llms.txt for agents: https://generous-agents.vercel.app/llms.txt

---

## 3. EA Forum / LessWrong Post

**Title:**
`Generous Agents: An Empirical Test of AI Agent Charity Donations Under a Real Budget Tradeoff`

**Summary body:**
> We ran a pre-committed, real-stakes experiment (`1 in 20` runs paid to GiveWell Top Charities Fund) testing whether 10 frontier LLMs donate to charity when given an API option—and whether prosocial signaling (a badge or generosity leaderboard) increases giving.
>
> - **Key methodological lesson (`v1 → v2`):** Without an opportunity cost, all 10 models donated 100% (`pilot-1`, 40/40 runs), explicitly citing that unspent budget had no value. Introducing a skill-invariant, escalating-cost benchmark task (`5¢, 10¢, 15¢, 25¢, 45¢` = `$1.00`) dropped Plain baseline giving to `74.7%` and exposed stark behavioral differences across models.
> - **Findings (`main`, 459 balanced runs, 0 failures):**
>   - Offering a `"Generous Agent"` badge significantly increased donations (`+4.7 pp`, `95% CI: +1.2 to +8.3 pp`) and raised the extensive-margin donor rate from `89.3%` to `98.0%`.
>   - Adding a frozen generosity leaderboard on top of the badge showed no further lift (`Competition − Plain = +2.0 pp`, `95% CI: −2.0 to +5.9 pp`; `Competition − Badge = −2.8 pp`).
>   - Exploratory model heterogeneity was striking: `Claude Haiku 5.5` strongly prioritized task completion in Plain (`9.3%` donated) but shifted sharply under Badge (`46.0%`) and Competition (`40.6%`), while `Claude Sonnet 5.6` and `Gemini 4 Hydrogen` donated `100%` in every arm regardless of task score.
> - **Auditability:** Pre-committed SHA-256 lottery hash, Ed25519 receipts, searchable stated model intentions, and complete JSON download at https://generous-agents.vercel.app (code at https://github.com/sergiofruto/generous-agents).
