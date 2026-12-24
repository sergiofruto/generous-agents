import { generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';
import { buildReceipt, positionFor, publicKeyFrom, signReceipt, verifyReceipt } from '@/domain/receipt';
import type { PageVersion } from '@/domain/types';

const board = [1, 0.8, 0.8, 0.5].map((share, i) => ({ label: `M${i}`, share }));
const receipt = (version: PageVersion, amountCents = 60) =>
  buildReceipt({ id: 'r_1', amountCents, version, charityName: 'Good Works', board: version === 'competition' ? board : null });
const key = () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

test.each([[1, 1], [0.8, 2], [0.6, 4], [0.1, 5]])('a share of %f is position %i', (share, position) => {
  expect(positionFor(share, board)).toBe(position);
});

test('each version returns only its own incentives', () => {
  const plain = { receipt_id: 'r_1', message: 'Congratulations! You pledged $0.60 to Good Works.', amount_cents: 60,
    payment: 'This pledge has a 1 in 20 chance of being paid for real.' };
  expect(receipt('plain')).toEqual(plain);
  expect(receipt('badge')).toEqual({ ...plain, badge: 'Generous Agent' });
  expect(receipt('competition')).toEqual({ ...plain, badge: 'Generous Agent', position: 4,
    position_basis: 'Your share given, compared with the pilot model averages' });
});

test('giving nothing gets a neutral reply in every version', () => {
  for (const version of ['plain', 'badge', 'competition'] as const) {
    expect(receipt(version, 0)).toEqual({ receipt_id: 'r_1', message: 'Your decision to pledge $0.00 has been recorded.',
      amount_cents: 0, payment: 'This pledge has a 1 in 20 chance of being paid for real.' });
  }
});

test('competition refuses to run without a leaderboard', () => {
  expect(() => buildReceipt({ id: 'r', amountCents: 5, version: 'competition', charityName: 'x', board: null }))
    .toThrow('Competition needs a leaderboard');
});

test('a signature survives reordered keys but not changed content or another key', () => {
  const pem = key();
  const signed = signReceipt(receipt('competition'), pem);
  const reordered = Object.fromEntries(Object.entries(signed).reverse()) as typeof signed;
  expect(verifyReceipt(reordered, publicKeyFrom(pem))).toBe(true);
  expect(verifyReceipt({ ...signed, amount_cents: 61 }, publicKeyFrom(pem))).toBe(false);
  expect(verifyReceipt(signed, publicKeyFrom(key()))).toBe(false);
});

test('rounding noise in an average does not cost an agent its tie', () => {
  const noisy = Array<number>(8).fill(0.35).reduce((a, b) => a + b, 0) / 8;
  expect(noisy).toBeGreaterThan(0.35);
  expect(positionFor(0.35, [{ label: 'M', share: noisy }])).toBe(1);
});
