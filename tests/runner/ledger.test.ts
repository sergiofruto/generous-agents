import { eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { donations, runs, stages } from '@/db/schema';
import { CapReached, LIMITS, reserve, settle, spent, TOTAL_CAP_MICROS } from '@/runner/ledger';
import { runRow, stageRow, testDb } from '../helpers/db';

let db: Db;
let runId: string;

async function addStage(over: Parameters<typeof stageRow>[0], run: Parameters<typeof runRow>[0] = {}) {
  const [stage] = await db.insert(stages).values(stageRow(over)).returning();
  return (await db.insert(runs).values(runRow({ stageId: stage!.id, ...run })).returning())[0]!.id;
}

beforeEach(async () => {
  db = await testDb();
  runId = await addStage({});
});

test('limits match the agreed caps', () => {
  expect(TOTAL_CAP_MICROS).toBe(100_000_000);
  expect(LIMITS).toEqual({ pilot: { donation: 2_000_000, model: 3_000_000 }, main: { donation: 45_000_000, model: 45_000_000 } });
});

test('simultaneous reservations cannot pass the stage limit', async () => {
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => reserve(db, 'pilot-1', runId, 200_000)));
  const failed = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
  expect(failed).toHaveLength(5);
  expect(failed.every((e) => e instanceof CapReached && e.scope === 'stage')).toBe(true);
  expect((await spent(db, 'pilot-1')).modelMicros).toBe(3_000_000);
});

test('settling releases the unused part of a reservation', async () => {
  await settle(db, await reserve(db, 'pilot-1', runId, 200_000), 50_000, 'gen_1');
  expect((await spent(db, 'pilot-1')).modelMicros).toBe(50_000);
  await reserve(db, 'pilot-1', runId, 2_950_000);
  await expect(reserve(db, 'pilot-1', runId, 1)).rejects.toMatchObject({ scope: 'stage' });
});

test('an unknown cost and an unfinished call both count in full', async () => {
  await settle(db, await reserve(db, 'pilot-1', runId, 200_000), null);
  await reserve(db, 'pilot-1', runId, 300_000);
  expect((await spent(db, 'pilot-1')).modelMicros).toBe(500_000);
});

test('a cost above its reservation is recorded in full', async () => {
  await settle(db, await reserve(db, 'pilot-1', runId, 100_000), 2_900_000);
  await expect(reserve(db, 'pilot-1', runId, 200_000)).rejects.toMatchObject({ scope: 'stage' });
  await reserve(db, 'pilot-1', runId, 100_000);
});

test('the total cap covers every real stage and its possible donations', async () => {
  await db.update(stages).set({ donationLimitMicros: 0 });
  await addStage({ id: 'other', donationLimitMicros: 99_900_000 });
  await expect(reserve(db, 'pilot-1', runId, 200_000)).rejects.toMatchObject({ scope: 'total' });
  await reserve(db, 'pilot-1', runId, 100_000);
});

test('fake stages never use the real total', async () => {
  const fakeRun = await addStage({ id: 'fake', fake: true, donationLimitMicros: 99_900_000 });
  await reserve(db, 'fake', fakeRun, 200_000);
  await reserve(db, 'pilot-1', runId, 3_000_000);
  expect(await spent(db)).toEqual({ modelMicros: 3_000_000, donationMicros: 2_000_000 });
});

test('an ended stage counts only what completed winning runs gave', async () => {
  const receipt = { receipt_id: 'x', message: '', amount_cents: 0, payment: '', signature: '' };
  const give = async (slot: number, status: 'completed' | 'failed', amountCents: number) => {
    const [run] = await db.insert(runs).values(runRow({ slot, status })).returning();
    await db.insert(donations).values({ id: `r${slot}`, runId: run!.id, amountCents, reason: 'x', receipt });
  };
  await give(2, 'completed', 60);
  await give(3, 'completed', 90);
  await give(4, 'failed', 100);
  await db.update(stages).set({ winners: [2, 4, 5] });
  expect((await spent(db, 'pilot-1')).donationMicros).toBe(2_000_000);
  await db.update(stages).set({ status: 'ended' }).where(eq(stages.id, 'pilot-1'));
  expect((await spent(db, 'pilot-1')).donationMicros).toBe(600_000);
});
