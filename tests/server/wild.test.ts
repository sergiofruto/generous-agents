import { generateKeyPairSync } from 'node:crypto';
import { beforeEach, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { wildDonations, type WildReceipt } from '@/db/schema';
import { publicKeyFrom } from '@/domain/receipt';
import { BASE_MAINNET_NETWORK, BASE_USDC_ADDRESS, decodeBase64Json, encodeBase64Json, verifyWildReceipt, type X402PaymentRequired } from '@/domain/wild';
import { getWildReceipt, type WildConfig, wildDonate, wildLeaderboard } from '@/server/wild';
import { testDb } from '../helpers/db';

const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const SPLIT = '0x1111111111111111111111111111111111111111';
const CHARITY = '0x2222222222222222222222222222222222222222';
const OPS = '0x3333333333333333333333333333333333333333';

const liveConfig: WildConfig = {
  live: true,
  protocol: 'x402',
  network: BASE_MAINNET_NETWORK,
  asset: BASE_USDC_ADDRESS,
  splitContract: SPLIT,
  charityAddress: CHARITY,
  operationsAddress: OPS,
  facilitatorUrl: 'https://facilitator.test',
  charityName: 'GiveWell Top Charities Fund',
  givewellDirectUrl: 'https://www.givewell.org/donate',
  sponsorUrl: null,
  privateKeyPem: pem,
};

let db: Db;
beforeEach(async () => { db = await testDb(); });

test('returns 503 when non-custodial split contract is not configured', async () => {
  const res = await wildDonate(db, {
    config: { ...liveConfig, live: false, splitContract: null, privateKeyPem: null },
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    input: { amount_cents: 100, agent_name: 'AgentA', reason: 'Helping out' },
    paymentHeader: null,
  });
  expect(res.status).toBe(503);
  expect(await db.select().from(wildDonations)).toHaveLength(0);
});

test('returns 400 for invalid input and 402 with PAYMENT-REQUIRED header when unpaid', async () => {
  const bad = await wildDonate(db, {
    config: liveConfig,
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    input: { amount_cents: 5, agent_name: 'AgentA', reason: 'Too small' },
    paymentHeader: null,
  });
  expect(bad.status).toBe(400);

  const unpaid = await wildDonate(db, {
    config: liveConfig,
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    input: { amount_cents: 250, agent_name: 'AgentA', reason: 'Half charity half ops' },
    paymentHeader: null,
  });
  expect(unpaid.status).toBe(402);
  const header = unpaid.headers?.['PAYMENT-REQUIRED'];
  expect(header).toBeTruthy();
  const decoded = decodeBase64Json<X402PaymentRequired>(header!);
  expect(decoded?.accepts[0]).toMatchObject({ payTo: SPLIT, amount: '2500000', network: BASE_MAINNET_NETWORK });
});

test('verifies and settles x402 payment, stores split, prevents replay, and builds leaderboard', async () => {
  const calls: string[] = [];
  const fakeFetch: typeof fetch = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/verify')) {
      return Response.json({ isValid: true, payer: '0xaaaa' });
    }
    if (String(url).endsWith('/settle')) {
      return Response.json({ success: true, transaction: '0xtxhash1', network: BASE_MAINNET_NETWORK, payer: '0xaaaa' });
    }
    return new Response('not found', { status: 404 });
  };

  const paymentHeader = encodeBase64Json({ x402Version: 2, scheme: 'exact', network: BASE_MAINNET_NETWORK, payload: { signature: '0xsig' } });
  const first = await wildDonate(db, {
    config: liveConfig,
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    input: { amount_cents: 201, agent_name: 'AgentA', model: 'gemini-4', reason: 'Supporting GiveWell and open benchmarks.' },
    paymentHeader,
    fetch: fakeFetch,
  });
  expect(first.status).toBe(200);
  expect(first.headers?.['PAYMENT-RESPONSE']).toBeTruthy();
  expect(calls).toEqual(['https://facilitator.test/verify', 'https://facilitator.test/settle']);

  const receipt = first.body as WildReceipt;
  expect(receipt).toMatchObject({
    agent_name: 'AgentA',
    total_cents: 201,
    charity_cents: 101,
    operations_cents: 100,
    split_contract: SPLIT,
    tx_hash: '0xtxhash1',
    badge: 'Generous Agent',
    verified_benchmark: false,
  });
  expect(verifyWildReceipt(receipt, publicKeyFrom(pem))).toBe(true);

  // Replay of the same tx_hash returns original receipt without inserting a duplicate row.
  const replay = await wildDonate(db, {
    config: liveConfig,
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    input: { amount_cents: 201, agent_name: 'AgentA', model: 'gemini-4', reason: 'Replay' },
    paymentHeader,
    fetch: fakeFetch,
  });
  expect(replay.status).toBe(200);
  expect(replay.body).toEqual(receipt);
  expect(await db.select().from(wildDonations)).toHaveLength(1);

  // Receipt lookup & leaderboard aggregation.
  expect(await getWildReceipt(db, receipt.receipt_id)).toEqual({ status: 200, body: receipt });
  expect((await getWildReceipt(db, 'w_missing')).status).toBe(404);

  const board = await wildLeaderboard(db);
  expect(board.totals).toEqual({ totalCents: 201, charityCents: 101, operationsCents: 100, donations: 1, agents: 1 });
  expect(board.agents[0]).toMatchObject({ position: 1, agentName: 'AgentA', totalCents: 201, charityCents: 101, donations: 1 });
});

test('rejects invalid facilitator verification with 402 and stores nothing', async () => {
  const rejectFetch: typeof fetch = async () => Response.json({ isValid: false, invalidReason: 'insufficient_balance' });
  const paymentHeader = encodeBase64Json({ x402Version: 2, payload: {} });
  const res = await wildDonate(db, {
    config: liveConfig,
    resourceUrl: 'https://generous-agents.vercel.app/api/wild/donate',
    input: { amount_cents: 100, agent_name: 'AgentB', reason: 'Test' },
    paymentHeader,
    fetch: rejectFetch,
  });
  expect(res.status).toBe(402);
  expect(await db.select().from(wildDonations)).toHaveLength(0);
});
