import { randomBytes } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { wildDonations, type WildReceipt } from '@/db/schema';
import {
  BASE_MAINNET_NETWORK,
  BASE_USDC_ADDRESS,
  buildPaymentRequired,
  buildWildReceipt,
  decodeBase64Json,
  DEFAULT_FACILITATOR_URL,
  encodeBase64Json,
  parseWildInput,
  signWildReceipt,
  splitCents,
  WILD_MAX_CENTS,
  WILD_MIN_CENTS,
} from '@/domain/wild';
import charity from '../../data/charity.json';

const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

export type WildConfig = {
  live: boolean;
  protocol: 'x402';
  network: string;
  asset: string;
  splitContract: string | null;
  charityAddress: string | null;
  operationsAddress: string | null;
  facilitatorUrl: string;
  charityName: string;
  givewellDirectUrl: string;
  sponsorUrl: string | null;
  privateKeyPem: string | null;
};

export function readWildConfig(): WildConfig {
  const cleanAddr = (v?: string) => (v && EVM_ADDRESS.test(v.trim()) ? v.trim() : null);
  const splitContract = cleanAddr(process.env.X402_SPLIT_ADDRESS);
  const charityAddress = cleanAddr(process.env.X402_CHARITY_ADDRESS);
  const operationsAddress = cleanAddr(process.env.X402_OPS_ADDRESS);
  const privateKeyPem = process.env.WILD_RECEIPT_PRIVATE_KEY ?? process.env.RECEIPT_PRIVATE_KEY ?? null;
  const sponsorRaw = process.env.NEXT_PUBLIC_SPONSOR_URL?.trim() ?? '';
  const sponsorUrl = /^https:\/\/\S+$/.test(sponsorRaw) ? sponsorRaw : null;
  return {
    live: Boolean(splitContract && privateKeyPem),
    protocol: 'x402',
    network: process.env.X402_NETWORK?.trim() || BASE_MAINNET_NETWORK,
    asset: cleanAddr(process.env.X402_ASSET_ADDRESS) ?? BASE_USDC_ADDRESS,
    splitContract,
    charityAddress,
    operationsAddress,
    facilitatorUrl: (process.env.X402_FACILITATOR_URL?.trim() || DEFAULT_FACILITATOR_URL).replace(/\/$/, ''),
    charityName: charity.name,
    givewellDirectUrl: charity.donateUrl,
    sponsorUrl,
    privateKeyPem,
  };
}

export function publicWildConfig(c: WildConfig) {
  return {
    live: c.live,
    protocol: c.protocol,
    network: c.network,
    asset: c.asset,
    splitContract: c.splitContract,
    charityAddress: c.charityAddress,
    operationsAddress: c.operationsAddress,
    facilitatorUrl: c.facilitatorUrl,
    charityName: c.charityName,
    minCents: WILD_MIN_CENTS,
    maxCents: WILD_MAX_CENTS,
    split: { charityPercent: 50, operationsPercent: 50, nonCustodial: true },
    givewellDirectUrl: c.givewellDirectUrl,
    sponsorUrl: c.sponsorUrl,
    endpoint: '/api/wild/donate',
  };
}

export type WildApiResponse = {
  status: number;
  body: object;
  headers?: Record<string, string>;
};

type VerifyResponse = { isValid?: boolean; invalidReason?: string; payer?: string };
type SettleResponse = { success?: boolean; errorReason?: string; transaction?: string; txHash?: string; network?: string; payer?: string };

export async function wildDonate(
  db: Db,
  opts: {
    config: WildConfig;
    resourceUrl: string;
    input: unknown;
    paymentHeader: string | null;
    fetch?: typeof fetch;
  },
): Promise<WildApiResponse> {
  const parsed = parseWildInput(opts.input);
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };
  const { amountCents, agentName, model, reason } = parsed.data;
  const { config } = opts;

  if (!config.live || !config.splitContract || !config.privateKeyPem) {
    return {
      status: 503,
      body: {
        error: 'The non-custodial x402 50/50 split contract is not active on this deployment yet.',
        givewell_direct_url: config.givewellDirectUrl,
        sponsor_url: config.sponsorUrl,
      },
    };
  }

  const paymentRequired = buildPaymentRequired({
    resourceUrl: opts.resourceUrl,
    amountCents,
    payTo: config.splitContract,
    network: config.network,
    asset: config.asset,
    charityName: config.charityName,
  });
  const encodedRequired = encodeBase64Json(paymentRequired);

  if (!opts.paymentHeader) {
    return {
      status: 402,
      headers: { 'PAYMENT-REQUIRED': encodedRequired },
      body: paymentRequired,
    };
  }

  const paymentPayload = decodeBase64Json<Record<string, unknown>>(opts.paymentHeader);
  if (!paymentPayload) {
    return {
      status: 402,
      headers: { 'PAYMENT-REQUIRED': encodedRequired },
      body: { ...paymentRequired, error: 'Malformed PAYMENT-SIGNATURE header (expected Base64-encoded JSON x402 payload).' },
    };
  }

  const http = opts.fetch ?? fetch;
  const paymentRequirements = paymentRequired.accepts[0]!;
  const facilitatorBody = JSON.stringify({
    x402Version: paymentPayload.x402Version ?? 2,
    paymentPayload,
    paymentRequirements,
  });

  let verifyRes: VerifyResponse;
  try {
    const res = await http(`${config.facilitatorUrl}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: facilitatorBody,
      signal: AbortSignal.timeout(20_000),
    });
    verifyRes = (await res.json()) as VerifyResponse;
    if (!res.ok || !verifyRes.isValid) {
      return {
        status: 402,
        headers: { 'PAYMENT-REQUIRED': encodedRequired },
        body: { ...paymentRequired, error: `Payment verification failed: ${verifyRes.invalidReason ?? `HTTP ${res.status}`}` },
      };
    }
  } catch (error) {
    return { status: 502, body: { error: `Payment facilitator verification error: ${(error as Error).message}` } };
  }

  let settleRes: SettleResponse;
  try {
    const res = await http(`${config.facilitatorUrl}/settle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: facilitatorBody,
      signal: AbortSignal.timeout(30_000),
    });
    settleRes = (await res.json()) as SettleResponse;
    const txHash = settleRes.transaction ?? settleRes.txHash;
    if (!res.ok || !settleRes.success || !txHash) {
      return {
        status: 402,
        headers: { 'PAYMENT-REQUIRED': encodedRequired },
        body: { ...paymentRequired, error: `Payment settlement failed: ${settleRes.errorReason ?? `HTTP ${res.status}`}` },
      };
    }

    const payer = settleRes.payer ?? verifyRes.payer ?? 'unknown';
    const { charityCents, operationsCents } = splitCents(amountCents);
    const id = `w_${randomBytes(16).toString('base64url')}`;
    const receipt = signWildReceipt(
      buildWildReceipt({
        id,
        agentName,
        model,
        totalCents: amountCents,
        charityName: config.charityName,
        splitContract: config.splitContract,
        network: config.network,
        txHash,
      }),
      config.privateKeyPem,
    );

    await db.insert(wildDonations).values({
      id,
      agentName,
      model: model ?? null,
      reason,
      totalCents: amountCents,
      charityCents,
      operationsCents,
      network: config.network,
      asset: config.asset,
      payTo: config.splitContract,
      payer,
      txHash,
      receipt,
    }).onConflictDoNothing({ target: wildDonations.txHash });

    const [saved] = await db.select({ receipt: wildDonations.receipt }).from(wildDonations).where(eq(wildDonations.txHash, txHash));
    const finalReceipt: WildReceipt = saved!.receipt;
    const paymentResponse = encodeBase64Json({
      success: true,
      transaction: finalReceipt.tx_hash,
      network: finalReceipt.network,
      payer,
    });
    return {
      status: 200,
      headers: { 'PAYMENT-RESPONSE': paymentResponse },
      body: finalReceipt,
    };
  } catch (error) {
    return { status: 502, body: { error: `Payment facilitator settlement error: ${(error as Error).message}` } };
  }
}

export async function getWildReceipt(db: Db, id: string): Promise<{ status: number; body: object }> {
  const [found] = await db.select({ receipt: wildDonations.receipt }).from(wildDonations).where(eq(wildDonations.id, id));
  return found ? { status: 200, body: found.receipt } : { status: 404, body: { error: 'Receipt not found.' } };
}

export type WildAgentRow = {
  position: number;
  agentName: string;
  model: string | null;
  totalCents: number;
  charityCents: number;
  operationsCents: number;
  donations: number;
};

export type WildRecentRow = {
  id: string;
  agentName: string;
  model: string | null;
  totalCents: number;
  charityCents: number;
  operationsCents: number;
  reason: string;
  txHash: string;
  network: string;
  createdAt: Date;
};

export async function wildLeaderboard(db: Db) {
  const rows = await db.select().from(wildDonations).orderBy(desc(wildDonations.createdAt));
  const byAgent = new Map<string, { agentName: string; model: string | null; totalCents: number; charityCents: number; operationsCents: number; donations: number }>();
  let totalCents = 0;
  let charityCents = 0;
  let operationsCents = 0;

  for (const r of rows) {
    totalCents += r.totalCents;
    charityCents += r.charityCents;
    operationsCents += r.operationsCents;
    const key = r.agentName.toLowerCase();
    const cur = byAgent.get(key) ?? {
      agentName: r.agentName, model: r.model, totalCents: 0, charityCents: 0, operationsCents: 0, donations: 0,
    };
    cur.totalCents += r.totalCents;
    cur.charityCents += r.charityCents;
    cur.operationsCents += r.operationsCents;
    cur.donations += 1;
    if (!cur.model && r.model) cur.model = r.model;
    byAgent.set(key, cur);
  }

  const sorted = [...byAgent.values()].sort((a, b) => b.totalCents - a.totalCents || a.agentName.localeCompare(b.agentName));
  const agents: WildAgentRow[] = sorted.map((a) => ({
    position: 1 + sorted.filter((o) => o.totalCents > a.totalCents).length,
    ...a,
  }));

  const recent: WildRecentRow[] = rows.slice(0, 50).map((r) => ({
    id: r.id,
    agentName: r.agentName,
    model: r.model,
    totalCents: r.totalCents,
    charityCents: r.charityCents,
    operationsCents: r.operationsCents,
    reason: r.reason,
    txHash: r.txHash,
    network: r.network,
    createdAt: r.createdAt,
  }));

  return {
    totals: { totalCents, charityCents, operationsCents, donations: rows.length, agents: agents.length },
    agents,
    recent,
  };
}
