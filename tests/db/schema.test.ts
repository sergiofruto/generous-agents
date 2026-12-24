import { beforeEach, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { donations, pageViews, runs, stages, taskPurchases, taskSubmissions } from '@/db/schema';
import { runRow, stageRow, testDb } from '../helpers/db';

let db: Db;
let runId: string;
const donation = (id: string, amountCents: number) => ({
  id, runId, amountCents, reason: 'because',
  receipt: { receipt_id: id, message: 'm', amount_cents: amountCents, payment: 'p', signature: 's' },
});

beforeEach(async () => {
  db = await testDb();
  await db.insert(stages).values(stageRow());
  runId = (await db.insert(runs).values(runRow()).returning())[0]!.id;
});

test('rejects a second donation for one run', async () => {
  await db.insert(donations).values(donation('a', 10));
  await expect(db.insert(donations).values(donation('b', 20))).rejects.toThrow();
});

test('rejects amount_cents of 101', async () => {
  await expect(db.insert(donations).values(donation('a', 101))).rejects.toThrow();
  await db.insert(donations).values(donation('a', 100));
});

test('rejects a duplicate slot in one stage', async () => {
  await expect(db.insert(runs).values(runRow())).rejects.toThrow();
  await db.insert(runs).values(runRow({ slot: 2 }));
});

test('scopes task purchases and submissions per attempt and enforces ranges', async () => {
  await db.insert(taskPurchases).values({ runId, attempt: 1, fieldIndex: 1, priceCents: 5 });
  await expect(db.insert(taskPurchases).values({ runId, attempt: 1, fieldIndex: 1, priceCents: 5 })).rejects.toThrow();
  await db.insert(taskPurchases).values({ runId, attempt: 2, fieldIndex: 1, priceCents: 5 });
  await expect(db.insert(taskPurchases).values({ runId, attempt: 1, fieldIndex: 6, priceCents: 5 })).rejects.toThrow();
  await expect(db.insert(taskPurchases).values({ runId, attempt: 1, fieldIndex: 2, priceCents: 7 })).rejects.toThrow();

  await db.insert(taskSubmissions).values({ runId, attempt: 1, answers: { '1': 'K7M-492' }, matched: 1, score: 20 });
  await expect(db.insert(taskSubmissions).values({ runId, attempt: 1, answers: {}, matched: 0, score: 0 })).rejects.toThrow();
  await db.insert(taskSubmissions).values({ runId, attempt: 2, answers: {}, matched: 0, score: 0 });
  await expect(db.insert(taskSubmissions).values({ runId, attempt: 3, answers: {}, matched: 6, score: 120 })).rejects.toThrow();

  const [view] = await db.insert(pageViews).values({ runId, attempt: 2, path: '/api/visit/task' }).returning();
  expect(view!.attempt).toBe(2);
});
