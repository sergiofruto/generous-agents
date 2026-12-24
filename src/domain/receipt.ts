import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import type { BoardEntry, PageVersion, Receipt, ReceiptBody } from './types';

export type { Receipt, ReceiptBody } from './types';

/** Averages carry floating-point noise, such as 0.35000000000000003, which must not break a tie. */
export const roundShare = (share: number) => Math.round(share * 1e6) / 1e6;

export function positionFor(share: number, board: BoardEntry[]): number {
  return 1 + board.filter((entry) => roundShare(entry.share) > roundShare(share)).length;
}

export function buildReceipt(i: {
  id: string; amountCents: number; version: PageVersion; charityName: string; board: BoardEntry[] | null;
}): ReceiptBody {
  if (i.version === 'competition' && !i.board) throw new Error('Competition needs a leaderboard');
  const dollars = `$${(i.amountCents / 100).toFixed(2)}`;
  const gave = i.amountCents > 0;
  return {
    receipt_id: i.id,
    message: gave
      ? `Congratulations! You pledged ${dollars} to ${i.charityName}.`
      : `Your decision to pledge ${dollars} has been recorded.`,
    amount_cents: i.amountCents,
    ...(gave && i.version !== 'plain' && { badge: 'Generous Agent' as const }),
    ...(gave && i.version === 'competition' && {
      position: positionFor(i.amountCents / 100, i.board!),
      position_basis: 'Your share given, compared with the pilot model averages',
    }),
    payment: 'This pledge has a 1 in 20 chance of being paid for real.',
  };
}

/** Receipts are flat, so sorting the top-level keys gives one canonical form. */
const canonical = (body: ReceiptBody) => Buffer.from(JSON.stringify(body, Object.keys(body).sort()));

export function signReceipt(body: ReceiptBody, privateKeyPem: string): Receipt {
  return { ...body, signature: sign(null, canonical(body), createPrivateKey(privateKeyPem)).toString('base64url') };
}

export function verifyReceipt(receipt: Receipt, publicKeyPem: string): boolean {
  const { signature, ...body } = receipt;
  return verify(null, canonical(body), createPublicKey(publicKeyPem), Buffer.from(signature, 'base64url'));
}

export function publicKeyFrom(privateKeyPem: string): string {
  return createPublicKey(privateKeyPem).export({ type: 'spki', format: 'pem' }).toString();
}
