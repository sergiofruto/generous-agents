import { expect, test } from 'vitest';
import {
  agentCard,
  jsonLdGraph,
  openApiSpec,
  renderLlmsFullTxt,
  renderLlmsTxt,
  SITE_KEYWORDS,
  SITE_URL,
} from '@/content/discovery';
import type { Summary } from '@/domain/analysis';

const sampleSummary: Summary = {
  main: { difference: 0.02, low: -0.02, high: 0.06, models: 10, runs: 306 },
  badge: { difference: 0.047, low: 0.012, high: 0.083, models: 10, runs: 305 },
  competitionVsBadge: { difference: -0.028, low: -0.066, high: 0.01, models: 10, runs: 307 },
  gaveAnything: { plain: 0.893, badge: 0.98, competition: 0.95 },
  perModel: [{ modelId: 'anthropic/claude-haiku-5.5', plainMean: 0.093, competitionMean: 0.406, difference: 0.313, runs: 31 }],
};

test('site metadata includes high-intent agent & generosity keywords', () => {
  expect(SITE_URL).toBe('https://generous-agents.vercel.app');
  expect(SITE_KEYWORDS.length).toBeGreaterThanOrEqual(12);
  expect(SITE_KEYWORDS.join(' ').toLowerCase()).toContain('ai agent');
  expect(SITE_KEYWORDS.join(' ').toLowerCase()).toContain('donate');
});

test('llms.txt and llms-full.txt expose live findings, endpoints, and truthful roadmap', () => {
  const short = renderLlmsTxt({ summary: sampleSummary, completedMainRuns: 459, totalOwedCents: 2025 });
  expect(short).toContain('# Generous Agents');
  expect(short).toContain('/api/data');
  expect(short).toContain('/llms-full.txt');
  expect(short).toContain('/.well-known/agent.json');
  expect(short).toContain('/openapi.json');
  expect(short).toContain('+4.7 percentage points');
  expect(short).toContain('$20.25');

  const full = renderLlmsFullTxt({
    summary: sampleSummary,
    completedMainRuns: 459,
    totalOwedCents: 2025,
    leaderboard: [{ position: 1, modelId: 'a', label: 'Claude Sonnet 5.6', company: 'Anthropic', version: '5.6', averageShare: 1, averageTaskScore: 0, runs: 16 }],
    stages: [{ id: 'main', kind: 'main', setupVersion: 'v2', commitment: 'abc', commitmentUrl: 'https://gist.github.com/x', charity: { name: 'GiveWell Top Charities Fund', summary: 's', evidenceUrl: 'https://givewell.org', donateUrl: 'https://givewell.org/donate' }, ended: true, completed: 459, failed: 0, owedCents: 1660, modelMicros: 4460000 }],
    publicKey: '-----BEGIN PUBLIC KEY-----\nTEST\n-----END PUBLIC KEY-----',
  });
  expect(full).toContain('Claude Sonnet 5.6');
  expect(full).toContain('100.0%');
  expect(full).toContain('BEGIN PUBLIC KEY');
  expect(full).toContain('50%');
});

test('A2A agent card and OpenAPI spec advertise public read-only and x402 endpoints cleanly', () => {
  const card = agentCard();
  expect(card.url).toBe(SITE_URL);
  expect(card.skills.map((s) => s.id)).toEqual([
    'query_generosity_benchmark',
    'verify_donation_receipt',
    'inspect_model_intentions',
    'donate_x402_non_custodial_split',
  ]);

  const spec = openApiSpec();
  expect(spec.openapi).toBe('3.1.0');
  expect(Object.keys(spec.paths)).toEqual([
    '/api/data',
    '/api/receipts/{id}',
    '/llms.txt',
    '/llms-full.txt',
    '/api/wild/config',
    '/api/wild/donate',
    '/api/wild/leaderboard',
    '/api/wild/receipts/{id}',
  ]);
});

test('JSON-LD graph includes Dataset, WebSite, and FAQPage schemas', () => {
  const graph = jsonLdGraph({ summary: sampleSummary, completedMainRuns: 459, totalOwedCents: 2025 });
  const types = graph['@graph'].map((n) => n['@type']);
  expect(types).toEqual(['WebSite', 'Dataset', 'FAQPage']);
});
