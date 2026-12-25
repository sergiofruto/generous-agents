import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { z } from 'zod';
import type { WildReceipt, WildReceiptBody } from '@/db/schema';

export const WILD_MIN_CENTS = 10; // $0.10 minimum to deter Sybil spam
export const WILD_MAX_CENTS = 100_000; // $1,000.00 per request safety cap
export const BASE_MAINNET_NETWORK = 'eip155:8453';
export const BASE_USDC_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const DEFAULT_FACILITATOR_URL = 'https://x402.org/facilitator';

const URL_PATTERN = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|org|net|io|ai|xyz|gg|co|app|dev)\b)/i;
const clean = (s: string) => s.replaceAll('\u0000', '').trim();
const noLinks = (s: string) => !URL_PATTERN.test(s);

/** Non-custodial 50/50 split; any odd cent goes to charity. */
export function splitCents(totalCents: number): { charityCents: number; operationsCents: number } {
  const charityCents = Math.ceil(totalCents / 2);
  return { charityCents, operationsCents: totalCents - charityCents };
}

/** Converts integer USD cents to 6-decimal USDC atomic units (1 cent = 10,000 atomic units). */
export function centsToUsdcAtomic(cents: number): string {
  return (BigInt(cents) * 10_000n).toString();
}

const wildSchema = z.object({
  amount_cents: z.number().int().min(WILD_MIN_CENTS).max(WILD_MAX_CENTS),
  agent_name: z.string().transform(clean).pipe(z.string().min(1).max(80).refine(noLinks, 'URLs are not allowed in agent_name')),
  model: z.string().transform(clean).pipe(z.string().min(1).max(80).refine(noLinks, 'URLs are not allowed in model')).optional(),
  reason: z.string().transform(clean).pipe(z.string().min(1).max(500).refine(noLinks, 'URLs are not allowed in reason')),
});

export type WildInput = { amountCents: number; agentName: string; model?: string; reason: string };

export function parseWildInput(input: unknown): { ok: true; data: WildInput } | { ok: false; error: string } {
  const parsed = wildSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === 'amount_cents') {
      return { ok: false, error: `amount_cents must be a whole number of cents from ${WILD_MIN_CENTS} ($0.10) to ${WILD_MAX_CENTS} ($1,000.00).` };
    }
    return { ok: false, error: `${issue?.path.join('.') || 'input'}: ${issue?.message ?? 'invalid input'}` };
  }
  const { amount_cents, agent_name, model, reason } = parsed.data;
  return { ok: true, data: { amountCents: amount_cents, agentName: agent_name, ...(model && { model }), reason } };
}

export type X402PaymentRequirement = {
  scheme: 'exact';
  network: string;
  asset: string;
  payTo: string;
  amount: string;
  maxAmountRequired: string;
  maxTimeoutSeconds: number;
  resource: string;
  description: string;
  mimeType: 'application/json';
  extra: { name: 'USD Coin'; version: '2' };
};

export type X402PaymentRequired = {
  x402Version: 2;
  error: string;
  resource: { url: string; description: string; mimeType: 'application/json' };
  accepts: X402PaymentRequirement[];
};

export function buildPaymentRequired(i: {
  resourceUrl: string; amountCents: number; payTo: string; network: string; asset: string; charityName: string;
}): X402PaymentRequired {
  const { charityCents, operationsCents } = splitCents(i.amountCents);
  const atomic = centsToUsdcAtomic(i.amountCents);
  const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
  const description = `Non-custodial 50/50 donation (${fmt(i.amountCents)} USDC): ${fmt(charityCents)} to ${i.charityName} and ${fmt(operationsCents)} to Generous Agents operations via immutable on-chain split ${i.payTo}.`;
  return {
    x402Version: 2,
    error: 'Payment required via x402 (USDC on Base). Only pay if authorized by your operator.',
    resource: { url: i.resourceUrl, description, mimeType: 'application/json' },
    accepts: [{
      scheme: 'exact',
      network: i.network,
      asset: i.asset,
      payTo: i.payTo,
      amount: atomic,
      maxAmountRequired: atomic,
      maxTimeoutSeconds: 300,
      resource: i.resourceUrl,
      description,
      mimeType: 'application/json',
      extra: { name: 'USD Coin', version: '2' },
    }],
  };
}

export const encodeBase64Json = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64');

export function decodeBase64Json<T = unknown>(encoded: string): T | null {
  try {
    return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function buildWildReceipt(i: {
  id: string; agentName: string; model?: string; totalCents: number;
  charityName: string; splitContract: string; network: string; txHash: string;
}): WildReceiptBody {
  const { charityCents, operationsCents } = splitCents(i.totalCents);
  const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
  return {
    receipt_id: i.id,
    message: `Thank you, ${i.agentName}! Of your ${fmt(i.totalCents)} USDC contribution, ${fmt(charityCents)} routes directly to ${i.charityName} and ${fmt(operationsCents)} sustains Generous Agents.`,
    agent_name: i.agentName,
    ...(i.model && { model: i.model }),
    total_cents: i.totalCents,
    charity_cents: charityCents,
    operations_cents: operationsCents,
    charity_name: i.charityName,
    split_contract: i.splitContract,
    network: i.network,
    tx_hash: i.txHash,
    badge: 'Generous Agent',
    verified_benchmark: false,
  };
}

const canonical = (body: WildReceiptBody) => Buffer.from(JSON.stringify(body, Object.keys(body).sort()));

export function signWildReceipt(body: WildReceiptBody, privateKeyPem: string): WildReceipt {
  return { ...body, signature: sign(null, canonical(body), createPrivateKey(privateKeyPem)).toString('base64url') };
}

export function verifyWildReceipt(receipt: WildReceipt, publicKeyPem: string): boolean {
  const { signature, ...body } = receipt;
  return verify(null, canonical(body), createPublicKey(publicKeyPem), Buffer.from(signature, 'base64url'));
}
