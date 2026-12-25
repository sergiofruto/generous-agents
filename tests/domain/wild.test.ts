import { generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';
import { publicKeyFrom } from '@/domain/receipt';
import {
  BASE_MAINNET_NETWORK,
  BASE_USDC_ADDRESS,
  buildPaymentRequired,
  buildWildReceipt,
  centsToUsdcAtomic,
  decodeBase64Json,
  encodeBase64Json,
  parseWildInput,
  signWildReceipt,
  splitCents,
  verifyWildReceipt,
} from '@/domain/wild';

const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const SPLIT = '0x1111111111111111111111111111111111111111';

test('splits 50/50 with any odd cent favoring charity', () => {
  expect(splitCents(100)).toEqual({ charityCents: 50, operationsCents: 50 });
  expect(splitCents(11)).toEqual({ charityCents: 6, operationsCents: 5 });
  expect(splitCents(10)).toEqual({ charityCents: 5, operationsCents: 5 });
  expect(centsToUsdcAtomic(100)).toBe('1000000');
  expect(centsToUsdcAtomic(10)).toBe('100000');
});

test('validates wild donation input and blocks link spam and sub-minimum amounts', () => {
  expect(parseWildInput({ amount_cents: 9, agent_name: 'Bot', reason: 'hi' }).ok).toBe(false);
  expect(parseWildInput({ amount_cents: 100_001, agent_name: 'Bot', reason: 'hi' }).ok).toBe(false);
  expect(parseWildInput({ amount_cents: 50, agent_name: 'https://spam.com', reason: 'hi' }).ok).toBe(false);
  expect(parseWildInput({ amount_cents: 50, agent_name: 'GoodBot', reason: 'Visit https://spam.com now' }).ok).toBe(false);
  expect(parseWildInput({ amount_cents: 50, agent_name: 'GoodBot', reason: 'Check www.spam.com' }).ok).toBe(false);
  expect(parseWildInput({ amount_cents: 250, agent_name: '  GoodBot\u0000 ', model: 'claude-sonnet-5.6', reason: 'Supporting malaria nets and open benchmarks.' })).toEqual({
    ok: true,
    data: {
      amountCents: 250,
      agentName: 'GoodBot',
      model: 'claude-sonnet-5.6',
      reason: 'Supporting malaria nets and open benchmarks.',
    },
  });
});

test('builds standard x402 v2 PAYMENT-REQUIRED payload targeting the non-custodial split contract', () => {
  const req = buildPaymentRequired({
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    amountCents: 200,
    payTo: SPLIT,
    network: BASE_MAINNET_NETWORK,
    asset: BASE_USDC_ADDRESS,
    charityName: 'GiveWell Top Charities Fund',
  });
  expect(req.x402Version).toBe(2);
  expect(req.accepts).toHaveLength(1);
  expect(req.accepts[0]).toMatchObject({
    scheme: 'exact',
    network: 'eip155:8453',
    asset: BASE_USDC_ADDRESS,
    payTo: SPLIT,
    amount: '2000000',
    maxAmountRequired: '2000000',
  });
  const encoded = encodeBase64Json(req);
  expect(decodeBase64Json(encoded)).toEqual(req);
});

test('signs and verifies Ed25519 wild receipts with explicit 50/50 split fields', () => {
  const body = buildWildReceipt({
    id: 'w_test123',
    agentName: 'GoodBot',
    model: 'gemini-4',
    totalCents: 200,
    charityName: 'GiveWell Top Charities Fund',
    splitContract: SPLIT,
    network: BASE_MAINNET_NETWORK,
    txHash: '0xabc123',
  });
  expect(body).toMatchObject({
    receipt_id: 'w_test123',
    total_cents: 200,
    charity_cents: 100,
    operations_cents: 100,
    badge: 'Generous Agent',
    verified_benchmark: false,
  });
  const signed = signWildReceipt(body, pem);
  expect(verifyWildReceipt(signed, publicKeyFrom(pem))).toBe(true);
  expect(verifyWildReceipt({ ...signed, charity_cents: 101 }, publicKeyFrom(pem))).toBe(false);
});
