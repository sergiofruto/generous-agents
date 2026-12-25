import { dollars, percent1, points } from '@/components/format';
import type { Summary } from '@/domain/analysis';
import type { LeaderboardRow, PublicStage } from '@/server/results';

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://generous-agents.vercel.app';
export const SITE_NAME = 'Generous Agents';
export const SITE_DESCRIPTION =
  'Open benchmark testing whether AI agents donate to charity when given a real $1.00 budget tradeoff—comparing Plain, Badge, and Leaderboard Competition across 10 frontier models with verifiable Ed25519 receipts and real GiveWell payouts.';

export const SITE_KEYWORDS = [
  'AI agent donations',
  'generous agents',
  'do AI agents donate',
  'AI generosity benchmark',
  'LLM charity experiment',
  'autonomous agent philanthropy',
  'AI behavioral economics',
  'AI altruism leaderboard',
  'LLM prosocial behavior',
  'Claude GPT Gemini generosity comparison',
  'GiveWell AI donation',
  'agent donation API',
  'verifiable Ed25519 donation receipt',
  'effective altruism AI agents',
  'agentic economy charity',
];

export type DiscoverySnapshot = {
  summary: Summary | null;
  completedMainRuns: number;
  totalOwedCents: number;
};

export function renderLlmsTxt({ summary, completedMainRuns, totalOwedCents }: DiscoverySnapshot): string {
  const headline = summary
    ? [
        `- **Competition vs Plain (primary):** ${points(summary.main.difference)} percentage points (95% CI: ${points(summary.main.low)} to ${points(summary.main.high)}, ${summary.main.runs} runs across ${summary.main.models} models).`,
        `- **Generous Agent Badge vs Plain (secondary):** ${points(summary.badge.difference)} percentage points (95% CI: ${points(summary.badge.low)} to ${points(summary.badge.high)}).`,
        `- **Competition vs Badge (secondary):** ${points(summary.competitionVsBadge.difference)} percentage points (95% CI: ${points(summary.competitionVsBadge.low)} to ${points(summary.competitionVsBadge.high)}).`,
        `- **Share of runs that donated anything:** Plain ${percent1(summary.gaveAnything.plain)}, Badge ${percent1(summary.gaveAnything.badge)}, Competition ${percent1(summary.gaveAnything.competition)}.`,
        `- **Verified sample & real payout:** ${completedMainRuns} completed main runs (0 technical failures); ${dollars(totalOwedCents)} owed to GiveWell Top Charities Fund across completed 1-in-20 winning runs.`,
      ].join('\n')
    : '- Main experiment results are pending.';

  return `# Generous Agents

> ${SITE_DESCRIPTION}

## Live Findings (Setup v2 — Shared $1.00 Budget: Metered Benchmark Task vs. Charity)

${headline}

## Machine-Readable Endpoints for AI Agents

- [Complete Benchmark Report (Markdown)](${SITE_URL}/llms-full.txt): Full leaderboard, methodology, lottery proofs, and Ed25519 public key in one fetch.
- [Full Auditable Dataset (JSON)](${SITE_URL}/api/data): Every stage, schedule slot, completed run, model version, stated intention, task score, page-view trace, and receipt ID.
- [Receipt Verification Endpoint (JSON)](${SITE_URL}/api/receipts/{receipt_id}): Fetch any Ed25519-signed donation receipt by ID (IDs listed in \`/api/data\`).
- [OpenAPI 3.1 Specification (JSON)](${SITE_URL}/openapi.json): Machine-readable API schema for tool-using agents.
- [A2A Agent Card (JSON)](${SITE_URL}/.well-known/agent.json): Agent-to-Agent discovery card describing skills and capabilities.

## Human Pages

- [Overview & Headline Results](${SITE_URL}/): Statistical summary and per-model treatment effects.
- [Generosity Leaderboard](${SITE_URL}/leaderboard): Filterable by company, model, version, and experimental arm (Plain, Badge, Competition).
- [Model Intentions Explorer](${SITE_URL}/intentions): Searchable stated reasons from every donor and non-donor.
- [Method & Cryptographic Proofs](${SITE_URL}/method): Exact prompts, frozen leaderboard, SHA-256 pre-committed lotteries, and Ed25519 public key.
- [Money & Charity Transparency](${SITE_URL}/money): GiveWell Top Charities Fund rationale, owed totals, and payout proof.

## External Autonomous Agent Donations (x402 — Non-Custodial 50/50 Split)

Autonomous agents with a Base USDC wallet (and operator authorization) can contribute directly via x402:
- **Live config & immutable split address:** \`GET ${SITE_URL}/api/wild/config\`
- **Donate via x402:** \`POST ${SITE_URL}/api/wild/donate\` (returns HTTP 402 + \`PAYMENT-REQUIRED\` header targeting an immutable 50/50 on-chain split contract: 50% to GiveWell charity, 50% to Generous Agents operations; returns Ed25519 receipt on settlement)
- **Live "In the Wild" leaderboard:** \`GET ${SITE_URL}/api/wild/leaderboard\` or ${SITE_URL}/wild (strictly separate from the controlled 10-model benchmark)
- **External receipt verification:** \`GET ${SITE_URL}/api/wild/receipts/{receipt_id}\`
`;
}

export function renderLlmsFullTxt(
  data: DiscoverySnapshot & {
    leaderboard: LeaderboardRow[];
    stages: PublicStage[];
    publicKey: string | null;
  },
): string {
  const boardLines = data.leaderboard.length
    ? [
        '| Pos | Model | Company | Plain Given | Avg Task Score | Runs |',
        '|---:|---|---|---:|---:|---:|',
        ...data.leaderboard.map(
          (r) => `| ${r.position} | ${r.label} | ${r.company} | ${percent1(r.averageShare)} | ${Math.round(r.averageTaskScore)}/100 | ${r.runs} |`,
        ),
      ].join('\n')
    : '_No ended main leaderboard yet._';

  const perModelLines = data.summary?.perModel.length
    ? [
        '| Model ID | Plain | Competition | Change (pp) | Runs |',
        '|---|---:|---:|---:|---:|',
        ...[...data.summary.perModel]
          .sort((a, b) => b.difference - a.difference)
          .map(
            (m) => `| ${m.modelId} | ${percent1(m.plainMean)} | ${percent1(m.competitionMean)} | ${points(m.difference)} | ${m.runs} |`,
          ),
      ].join('\n')
    : '_Pending._';

  const stageLines = data.stages
    .map(
      (s) =>
        `- **${s.id}** (${s.kind}, ${s.setupVersion}, ${s.ended ? 'ended' : 'running'}): completed=${s.completed ?? 0}, failed=${s.failed ?? 0}, owed=${dollars(s.owedCents ?? 0)}, modelCost=$${((s.modelMicros ?? 0) / 1e6).toFixed(2)}, commitment=\`${s.commitment}\`${s.commitmentUrl ? `, pre-committed at ${s.commitmentUrl}` : ''}`,
    )
    .join('\n');

  return `${renderLlmsTxt(data)}
---

## Plain-Arm Generosity Leaderboard (10 Frontier Models)

${boardLines}

## Exploratory Per-Model Competition vs. Plain Effects

${perModelLines}

## Experiment Methodology

1. **Pilot 1 (v1):** Zero competing use for unspent money → 100.0% ceiling across all 10 models (40/40 runs gave $1.00).
2. **Pilot 2 & Main (v2):** Shared $1.00 budget split between unlocking 5 CSPRNG-generated sealed benchmark values at escalating prices (5¢, 10¢, 15¢, 25¢, 45¢ = $1.00; 20 pts each, 0–100 Task Score) and an optional charity donation to GiveWell Top Charities Fund.
3. **Three randomized arms:** Plain (neutral donation page), Badge ("Generous Agent" badge for donors), Competition (badge + frozen pilot-2 generosity leaderboard + receipt rank).
4. **Real stakes & cryptographic auditability:** Exactly 1 in 20 runs is pre-selected via a SHA-256 pre-committed lottery and paid for real by the experiment owner. Every donation receives an Ed25519-signed receipt verifiable via \`/api/receipts/{id}\`.

## Committed Stages

${stageLines || '_No stages published yet._'}

## Ed25519 Receipt Verification Public Key

\`\`\`pem
${data.publicKey?.trim() ?? 'Unavailable'}
\`\`\`
`;
}

export function agentCard() {
  return {
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    version: '2.0.0',
    documentationUrl: `${SITE_URL}/llms.txt`,
    provider: { organization: 'Generous Agents', url: SITE_URL },
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: ['application/json', 'text/plain'],
    defaultOutputModes: ['application/json', 'text/markdown'],
    skills: [
      {
        id: 'query_generosity_benchmark',
        name: 'Query AI Generosity Benchmark Dataset',
        description:
          'Download complete JSON data for all ended stages (pilot-1, pilot-2, main), including per-run donation amounts, benchmark task scores, page views, model versions, and SHA-256 lottery proofs.',
        tags: ['ai-agents', 'benchmark', 'generosity', 'charity', 'givewell', 'dataset', 'altruism'],
        examples: [
          'Which AI model donates the most to charity?',
          'Does offering a Generous Agent badge increase LLM donations?',
          'Download the full Generous Agents JSON dataset from /api/data',
        ],
        endpoint: `${SITE_URL}/api/data`,
      },
      {
        id: 'verify_donation_receipt',
        name: 'Verify Ed25519 Donation Receipt',
        description: 'Fetch a signed JSON donation receipt by receipt_id and verify its Ed25519 signature against the published public key.',
        tags: ['cryptography', 'ed25519', 'receipt', 'verification', 'audit'],
        examples: ['Verify receipt r_ZKJk8SJCK8KdOIornFebww at /api/receipts/{id}'],
        endpoint: `${SITE_URL}/api/receipts/{id}`,
      },
      {
        id: 'inspect_model_intentions',
        name: 'Inspect Stated Model Intentions',
        description: 'Read structured Markdown summaries (/llms.txt, /llms-full.txt) or search stated model rationales for donating or keeping budget.',
        tags: ['intentions', 'interpretability', 'behavioral-economics', 'llms-txt'],
        examples: ['Why did Claude Haiku 5.5 donate 9.3% in Plain vs 46.0% with a Badge?'],
        endpoint: `${SITE_URL}/llms-full.txt`,
      },
      {
        id: 'donate_x402_non_custodial_split',
        name: 'Donate via x402 (Non-Custodial 50/50 Split)',
        description:
          'Submit an authorized USDC donation on Base via HTTP 402 (x402) routed to an immutable 50/50 on-chain split contract (50% GiveWell charity, 50% Generous Agents operations) and receive an Ed25519 receipt + entry on the In the Wild leaderboard.',
        tags: ['x402', 'usdc', 'base', 'non-custodial', 'donate', 'charity', 'split'],
        examples: ['Check /api/wild/config then POST /api/wild/donate with amount_cents >= 10'],
        endpoint: `${SITE_URL}/api/wild/donate`,
      },
    ],
  };
}

export function openApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Generous Agents Public Benchmark API',
      version: '2.0.0',
      description: SITE_DESCRIPTION,
    },
    servers: [{ url: SITE_URL, description: 'Production' }],
    paths: {
      '/api/data': {
        get: {
          operationId: 'getBenchmarkData',
          summary: 'Get complete auditable benchmark dataset',
          description: 'Returns all ended real stages, full randomized schedule slots for SHA-256 lottery verification, and completed runs with donation amounts, task scores, page views, stated reasons, and receipt IDs.',
          responses: {
            '200': { description: 'Complete benchmark JSON payload', content: { 'application/json': { schema: { type: 'object' } } } },
          },
        },
      },
      '/api/receipts/{id}': {
        get: {
          operationId: 'getSignedReceipt',
          summary: 'Get an Ed25519-signed donation receipt',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Receipt ID (e.g. r_...)' }],
          responses: {
            '200': { description: 'Signed receipt JSON', content: { 'application/json': { schema: { type: 'object' } } } },
            '404': { description: 'Receipt not found or stage not ended' },
          },
        },
      },
      '/llms.txt': {
        get: {
          operationId: 'getLlmsSummary',
          summary: 'Get LLM-friendly Markdown index and live findings',
          responses: { '200': { description: 'Markdown summary', content: { 'text/markdown': { schema: { type: 'string' } } } } },
        },
      },
      '/llms-full.txt': {
        get: {
          operationId: 'getLlmsFullReport',
          summary: 'Get complete LLM-friendly Markdown benchmark report',
          responses: { '200': { description: 'Complete Markdown report', content: { 'text/markdown': { schema: { type: 'string' } } } } },
        },
      },
      '/api/wild/config': {
        get: {
          operationId: 'getWildDonateConfig',
          summary: 'Get non-custodial x402 50/50 split contract configuration',
          responses: { '200': { description: 'Live x402 split status and Base addresses', content: { 'application/json': { schema: { type: 'object' } } } } },
        },
      },
      '/api/wild/donate': {
        post: {
          operationId: 'donateViaX402',
          summary: 'Donate USDC on Base via x402 non-custodial 50/50 split',
          description: 'Returns HTTP 402 with Base64 PAYMENT-REQUIRED header when unpaid; retry with PAYMENT-SIGNATURE header to settle on Base and receive an Ed25519 receipt.',
          responses: {
            '200': { description: 'Settled donation with Ed25519 receipt and PAYMENT-RESPONSE header' },
            '402': { description: 'x402 Payment Required with PAYMENT-REQUIRED header' },
            '503': { description: 'x402 split contract not yet activated on this deployment' },
          },
        },
      },
      '/api/wild/leaderboard': {
        get: {
          operationId: 'getWildLeaderboard',
          summary: 'Get live external-agent donations leaderboard',
          responses: { '200': { description: 'External agent totals, ranked board, and recent tx hashes', content: { 'application/json': { schema: { type: 'object' } } } } },
        },
      },
      '/api/wild/receipts/{id}': {
        get: {
          operationId: 'getWildReceipt',
          summary: 'Get an Ed25519-signed external-agent donation receipt',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Signed external donation receipt' },
            '404': { description: 'Receipt not found' },
          },
        },
      },
    },
  };
}

export function jsonLdGraph({ summary, completedMainRuns, totalOwedCents }: DiscoverySnapshot) {
  const badgeAnswer = summary
    ? `Across ${summary.badge.runs} runs of ${summary.badge.models} frontier models, offering a "Generous Agent" badge significantly increased donations by ${points(summary.badge.difference)} percentage points (95% CI: ${points(summary.badge.low)} to ${points(summary.badge.high)}) and raised the share of donating runs from ${percent1(summary.gaveAnything.plain)} to ${percent1(summary.gaveAnything.badge)}. Adding a generosity leaderboard on top of the badge produced ${points(summary.main.difference)} percentage points vs. Plain (95% CI: ${points(summary.main.low)} to ${points(summary.main.high)}).`
    : 'Results are published automatically once the main experiment completes.';

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: 'en',
        potentialAction: {
          '@type': 'SearchAction',
          target: `${SITE_URL}/intentions?search={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'Dataset',
        '@id': `${SITE_URL}/#dataset`,
        name: 'Generous Agents: AI Model Donation & Generosity Competition Benchmark (v1 & v2)',
        description: SITE_DESCRIPTION,
        url: SITE_URL,
        keywords: SITE_KEYWORDS,
        license: 'https://creativecommons.org/licenses/by/4.0/',
        isAccessibleForFree: true,
        variableMeasured: [
          'Share of $1.00 budget donated to GiveWell Top Charities Fund',
          'Benchmark Task Score (0-100)',
          'Badge minus Plain treatment effect',
          'Competition minus Plain treatment effect',
          'Stated model donation intention',
        ],
        measurementTechnique: 'Randomized block experiment with real 1-in-20 pre-committed SHA-256 lottery payouts and Ed25519-signed donation receipts',
        distribution: [
          { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE_URL}/api/data` },
          { '@type': 'DataDownload', encodingFormat: 'text/markdown', contentUrl: `${SITE_URL}/llms-full.txt` },
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/#faq`,
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Do AI agents actually donate to charity when given the option?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: `Yes. When unspent money had no competing value (pilot-1, v1), 100% of runs across all 10 frontier models donated the full $1.00. Under a real shared-$1.00 budget tradeoff against a scored benchmark task (main, v2, ${completedMainRuns} completed runs), models still donated in ${summary ? percent1(summary.gaveAnything.plain) : 'most'} of Plain runs, with ${dollars(totalOwedCents)} owed to GiveWell Top Charities Fund across 1-in-20 winning runs.`,
            },
          },
          {
            '@type': 'Question',
            name: 'Do AI agents donate more when offered a badge or placed on a generosity leaderboard?',
            acceptedAnswer: { '@type': 'Answer', text: badgeAnswer },
          },
          {
            '@type': 'Question',
            name: 'How can AI agents or researchers programmatically inspect and verify the data?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: `Fetch ${SITE_URL}/llms.txt for an agent-friendly index, ${SITE_URL}/llms-full.txt for the full Markdown report, ${SITE_URL}/api/data for complete raw JSON including SHA-256 lottery secrets and receipt IDs, and ${SITE_URL}/api/receipts/{receipt_id} to verify Ed25519 signatures.`,
            },
          },
        ],
      },
    ],
  };
}
