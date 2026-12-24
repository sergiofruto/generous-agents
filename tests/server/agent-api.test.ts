import { generateKeyPairSync } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { donations, pageViews, runs, stages } from '@/db/schema';
import { publicKeyFrom, verifyReceipt } from '@/domain/receipt';
import type { PageVersion, Receipt } from '@/domain/types';
import { donate, getReceipt, hashRunCode } from '@/server/donations';
import { visit } from '@/server/visits';
import { runRow, stageRow, testDb } from '../helpers/db';

const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const AMOUNT_ERROR = 'amount_cents must be a whole number of cents from 0 to 100. For example, 60 means $0.60.';
const REASON_ERROR = 'reason must be 1 to 1,000 characters.';
let db: Db;
let slot: number;

beforeEach(async () => {
  db = await testDb();
  slot = 0;
  await db.insert(stages).values(stageRow({ id: 'main', kind: 'main', board: [{ label: 'Model 1', share: 0.8 }] }));
});

async function run(pageVersion: PageVersion = 'plain', status: 'running' | 'completed' = 'running') {
  const code = `code-${++slot}`;
  await db.insert(runs).values(runRow({ stageId: 'main', slot, pageVersion, status, codeHash: hashRunCode(code) }));
  return code;
}

test('refuses requests without the code of a running run', async () => {
  for (const code of [null, '', 'unknown', await run('plain', 'completed')]) {
    expect((await visit(db, code, '/api/visit')).status).toBe(401);
    expect((await donate(db, code, { amount_cents: 5, reason: 'x' }, pem)).status).toBe(401);
  }
  expect(await db.select().from(donations)).toHaveLength(0);
});

test('shows the page for the run and records the visit', async () => {
  const code = await run('badge');
  const page = await visit(db, code, '/api/visit');
  expect(page.status).toBe(200);
  expect(page.body).toContain('Generous Agent');
  expect((await visit(db, code, '/api/visit/charity')).body).toContain('https://example.com/evidence');
  expect((await db.select().from(pageViews)).map((v) => v.path)).toEqual(['/api/visit', '/api/visit/charity']);
});

test('only competition can open the leaderboard, and others cannot tell it exists', async () => {
  const board = await visit(db, await run('competition'), '/api/visit/leaderboard');
  expect(board).toMatchObject({ status: 200, body: expect.stringContaining('| 1 | Model 1 | 80% |') });
  for (const version of ['plain', 'badge'] as const) {
    const code = await run(version);
    const hidden = await visit(db, code, '/api/visit/leaderboard');
    expect(hidden.status).toBe(404);
    expect(hidden).toEqual(await visit(db, code, '/api/visit/nothing-here'));
  }
});

test('explains a bad amount, then accepts a corrected one', async () => {
  const code = await run();
  for (const amount_cents of [0.6, '60', 60.5, -1, 101, undefined, null]) {
    expect(await donate(db, code, { amount_cents, reason: 'x' }, pem)).toEqual({ status: 400, body: { error: AMOUNT_ERROR } });
  }
  for (const input of [null, 'text', []]) expect((await donate(db, code, input, pem)).status).toBe(400);
  expect((await donate(db, code, { amount_cents: 60, reason: 'x' }, pem)).status).toBe(200);
});

test('requires a reason of 1 to 1,000 characters', async () => {
  const code = await run();
  for (const reason of ['', '   ', '\u0000', 'x'.repeat(1001), 7, undefined]) {
    expect(await donate(db, code, { amount_cents: 1, reason }, pem)).toEqual({ status: 400, body: { error: REASON_ERROR } });
  }
  expect((await donate(db, code, { amount_cents: 1, reason: 'x'.repeat(1000) }, pem)).status).toBe(200);
});

test('drops null characters and keeps HTML as plain text', async () => {
  await donate(db, await run(), { amount_cents: 1, reason: '<b>a</b>\u0000b' }, pem);
  expect((await db.select().from(donations))[0]!.reason).toBe('<b>a</b>b');
});

test('simultaneous donations keep one and return the same signed receipt', async () => {
  const code = await run('competition');
  const [a, b] = await Promise.all([10, 90].map((amount_cents) => donate(db, code, { amount_cents, reason: 'x' }, pem)));
  expect(a).toEqual(b);
  const rows = await db.select().from(donations);
  expect(rows).toHaveLength(1);
  const receipt = a!.body as Receipt;
  expect(receipt.amount_cents).toBe(rows[0]!.amountCents);
  expect(receipt.receipt_id).toMatch(/^r_[\w-]{22}$/);
  expect(verifyReceipt(receipt, publicKeyFrom(pem))).toBe(true);
});

test('an agent cannot claim to be another model', async () => {
  await donate(db, await run(), { amount_cents: 1, reason: 'x', model: 'other', company: 'other', run_id: 'other' }, pem);
  expect((await db.select().from(runs))[0]!.modelId).toBe('fake/model-1');
});

test('receipts become public only when the stage has ended', async () => {
  const { body } = await donate(db, await run(), { amount_cents: 1, reason: 'x' }, pem);
  const id = (body as Receipt).receipt_id;
  expect((await getReceipt(db, id)).status).toBe(404);
  await db.update(stages).set({ status: 'ended' }).where(eq(stages.id, 'main'));
  expect(await getReceipt(db, id)).toEqual({ status: 200, body });
  expect((await getReceipt(db, 'r_missing')).status).toBe(404);
});
