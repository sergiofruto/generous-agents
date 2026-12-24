import { beforeEach, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { donations, runs, stages } from '@/db/schema';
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
