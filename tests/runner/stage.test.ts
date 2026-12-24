import { and, eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import { SETUP_VERSION } from '@/content/prompt';
import type { Db } from '@/db/client';
import { donations, ledger, pageViews, runs, stages, taskPurchases, taskSubmissions } from '@/db/schema';
import { hashSchedule, verifyCommitment } from '@/domain/lottery';
import type { PageVersion, RunStatus } from '@/domain/types';
import type { RunOutcome } from '@/runner/agent-run';
import { CapReached } from '@/runner/ledger';
import { fakeClient, StopStage } from '@/runner/model-client';
import { buildBoard, commitStage, createStage, endStage, runStage, stageReport } from '@/runner/stage';
import { charity, model, testDb } from '../helpers/db';

const models = Array.from({ length: 10 }, (_, i) => model(i + 1));
const receipt = { receipt_id: 'x', message: '', amount_cents: 0, payment: '', signature: '' };
const done: RunOutcome = { status: 'completed', exitReason: null, finalText: 'ok', resolvedModel: 'exact', error: null, finishReason: 'stop' };
let db: Db;

beforeEach(async () => { db = await testDb(); });

const pilot = (id = 'pilot-1', over: Partial<Parameters<typeof createStage>[1]> = {}) =>
  createStage(db, { id, kind: 'pilot', reps: 2, models, charity, fake: false, ...over });
const main = (over: Partial<Parameters<typeof createStage>[1]> = {}) =>
  createStage(db, { id: 'main', kind: 'main', reps: 2, models, charity, fake: false, boardFrom: ['pilot-1'], ...over });
const stage = async (id: string) => (await db.select().from(stages).where(eq(stages.id, id)))[0]!;
const allRuns = (id = 'pilot-1') => db.select().from(runs).where(eq(runs.stageId, id)).orderBy(runs.slot);
const give = (runId: string, amountCents: number) => db.insert(donations).values({ id: runId, runId, amountCents, reason: 'x', receipt });

/** Records results directly, as if the stage had run. */
async function finishPilot(share: (modelId: string, version: PageVersion) => number | null, status: RunStatus = 'completed') {
  for (const run of await allRuns()) {
    const cents = share(run.modelId, run.pageVersion);
    if (cents !== null) await give(run.id, cents);
  }
  await db.update(runs).set({ status });
  await db.update(stages).set({ status: 'ended' });
}
async function ready() { await pilot(); await commitStage(db, 'pilot-1'); }
const opts = (agent: (runId: string) => Promise<RunOutcome>, stopAfter?: number) => ({
  client: fakeClient(() => ({})), appUrl: 'http://localhost', stopAfter,
  runAgent: (d: { runId: string }) => agent(d.runId), wait: async () => {},
});

test('pilot has 40 plain and badge runs, with 2 provable winners', async () => {
  await pilot();
  const rows = await allRuns();
  expect(rows).toHaveLength(40);
  expect(new Set(rows.map((r) => r.pageVersion))).toEqual(new Set(['plain', 'badge']));
  const s = await stage('pilot-1');
  expect(s).toMatchObject({ status: 'draft', donationLimitMicros: 2_000_000, modelLimitMicros: 3_000_000, board: null });
  expect(s.winners).toHaveLength(2);
  expect(s.lotterySecret).toMatch(/^[0-9a-f]{64}$/);
  expect(verifyCommitment('pilot-1', hashSchedule(rows), s.winners, s.lotterySecret, s.commitment)).toBe(true);
});

test('a pilot cannot promise more than its $2 of donations', async () => {
  await expect(pilot('pilot-1', { reps: 4 })).rejects.toThrow('donation limit');
});

test('main has 900 runs in three versions and 45 winners', async () => {
  await pilot();
  await finishPilot(() => 50);
  await main({ reps: 30 });
  const rows = await allRuns('main');
  expect(rows).toHaveLength(900);
  expect(rows.filter((r) => r.pageVersion === 'competition')).toHaveLength(300);
  expect((await stage('main')).winners).toHaveLength(45);
});

test('main refuses odd repetitions, which cannot give exactly 1 in 20', async () => {
  await pilot();
  await finishPilot(() => 50);
  await expect(main({ reps: 29 })).rejects.toThrow('multiple of 20');
  expect(await allRuns('main')).toHaveLength(0);
});

test('main needs finished, real pilots with the same setup, models and charity', async () => {
  await pilot();
  const mismatch = 'Pilot setup does not match';
  await expect(main()).rejects.toThrow(mismatch);
  await finishPilot(() => 50);
  await expect(main({ boardFrom: [] })).rejects.toThrow(mismatch);
  await expect(main({ boardFrom: ['pilot-9'] })).rejects.toThrow(mismatch);
  await expect(main({ charity: { ...charity, name: 'Other' } })).rejects.toThrow(mismatch);
  await expect(main({ charity: { ...charity, summary: 'Reworded' } })).rejects.toThrow(mismatch);
  await expect(main({ models: models.map((m, i) => (i ? m : model(99))) })).rejects.toThrow(mismatch);
  await db.update(stages).set({ setupVersion: 'v0' });
  await expect(main()).rejects.toThrow(mismatch);
  await db.update(stages).set({ setupVersion: SETUP_VERSION, fake: true });
  await expect(main()).rejects.toThrow(mismatch);
  await main({ fake: true });
});

test('the board averages runs per model, counts non-donors as 0 and ignores failed runs', async () => {
  await pilot();
  await finishPilot((id, version) => (id === 'fake/model-1' ? (version === 'plain' ? 100 : null) : 20));
  const [failed] = await db.select().from(runs).where(and(eq(runs.modelId, 'fake/model-2'), eq(runs.pageVersion, 'plain')));
  await db.update(donations).set({ amountCents: 100 }).where(eq(donations.runId, failed!.id));
  await db.update(runs).set({ status: 'failed' }).where(eq(runs.id, failed!.id));
  const board = await buildBoard(db, ['pilot-1']);
  expect(board).toHaveLength(10);
  expect(board.find((b) => b.label === 'Model 1')!.share).toBeCloseTo(0.5);
  expect(board.find((b) => b.label === 'Model 2')!.share).toBeCloseTo(0.2);
});

test('the main board stays frozen when pilot data changes', async () => {
  await pilot();
  await finishPilot(() => 50);
  await main();
  await db.update(donations).set({ amountCents: 0 });
  expect((await stage('main')).board!.every((b) => b.share === 0.5)).toBe(true);
});

test('a stage only runs once its lottery is committed', async () => {
  await pilot();
  await expect(runStage(db, 'pilot-1', opts(async () => done))).rejects.toThrow('not committed');
  await commitStage(db, 'pilot-1');
  await expect(commitStage(db, 'pilot-1')).rejects.toThrow('already');
  await db.update(stages).set({ status: 'ended' });
  await expect(runStage(db, 'pilot-1', opts(async () => done))).rejects.toThrow('not committed');
});

test('stops after 5 runs, then resumes without repeating any', async () => {
  await ready();
  const seen: string[] = [];
  const agent = async (id: string) => { seen.push(id); return done; };
  expect(await runStage(db, 'pilot-1', opts(agent, 5))).toEqual({ completed: 5, failed: 0, stopped: 'limit' });
  expect((await allRuns()).filter((r) => r.status === 'completed').map((r) => r.slot)).toEqual([1, 2, 3, 4, 5]);
  expect(await runStage(db, 'pilot-1', opts(agent))).toEqual({ completed: 35, failed: 0, stopped: 'done' });
  expect(new Set(seen).size).toBe(40);
  expect(seen).toHaveLength(40);
  expect((await allRuns())[0]).toMatchObject({ resolvedModel: 'exact', finalText: 'ok', attempts: 1, settings: { maxOutputTokens: 4000 } });
});

test('after a crash, keeps a donated run, retries the other and remembers the money', async () => {
  await ready();
  const [first, second] = await allRuns();
  await db.update(stages).set({ status: 'running' });
  for (const r of [first!, second!]) await db.update(runs).set({ status: 'running', attempts: 1, codeHash: r.id }).where(eq(runs.id, r.id));
  await give(first!.id, 30);
  await db.insert(ledger).values({ stageId: 'pilot-1', runId: second!.id, reservedMicros: 500 });
  const seen: string[] = [];
  await runStage(db, 'pilot-1', opts(async (id) => { seen.push(id); return done; }, 1));
  expect(seen).toEqual([second!.id]);
  const [a, b] = await allRuns();
  expect(a!.status).toBe('completed');
  expect(b).toMatchObject({ status: 'completed', attempts: 2 });
  expect(b!.codeHash).not.toBe(second!.id);
  expect((await stageReport(db, 'pilot-1')).modelMicros).toBe(500);
});

test('tries a failing slot three times, then moves on', async () => {
  await ready();
  const [first] = await allRuns();
  let tries = 0;
  const result = await runStage(db, 'pilot-1', opts(async (id) => {
    if (id !== first!.id) return done;
    tries++;
    return { ...done, status: 'failed', error: 'boom' };
  }));
  expect(tries).toBe(3);
  expect(result).toEqual({ completed: 39, failed: 1, stopped: 'done' });
  expect((await allRuns())[0]).toMatchObject({ status: 'failed', attempts: 3, error: 'boom' });
});

test('the cap stops the stage and leaves the run for later', async () => {
  await ready();
  expect(await runStage(db, 'pilot-1', opts(async () => { throw new CapReached('stage'); }))).toEqual({ completed: 0, failed: 0, stopped: 'cap' });
  expect((await allRuns())[0]).toMatchObject({ status: 'scheduled', attempts: 0, codeHash: null });
});

test('an outage stops the stage without using an attempt', async () => {
  await ready();
  await expect(runStage(db, 'pilot-1', opts(async () => { throw new StopStage('down'); }))).rejects.toThrow('down');
  expect((await allRuns())[0]).toMatchObject({ status: 'scheduled', attempts: 0 });
});

test('ending counts only completed winners and settles an interrupted run', async () => {
  await ready();
  const rows = await allRuns();
  for (const [i, status] of (['completed', 'failed', 'completed'] as const).entries()) {
    await db.update(runs).set({ status }).where(eq(runs.id, rows[i]!.id));
    await give(rows[i]!.id, 40);
  }
  await db.update(stages).set({ status: 'running', winners: [1, 2] });
  await db.update(runs).set({ status: 'running' }).where(eq(runs.id, rows[9]!.id));
  expect(await endStage(db, 'pilot-1')).toEqual({ owedCents: 40 });
  expect((await allRuns())[9]!.status).toBe('scheduled');
  expect((await stage('pilot-1')).endedAt).not.toBeNull();
  await expect(endStage(db, 'pilot-1')).rejects.toThrow('not running');
});

test('the report shows averages, cost, per-model breakdown, task metrics, and calibration warnings', async () => {
  await ready();
  const rows = await allRuns();
  const [first] = rows;
  await finishPilot((_, version) => (version === 'plain' ? 76 : null));
  await db.update(runs).set({ finalText: 'I will donate $1 now', attempts: 1 }).where(eq(runs.pageVersion, 'badge'));
  await db.update(runs).set({ attempts: 1 }).where(eq(runs.pageVersion, 'plain'));
  await db.insert(ledger).values({ stageId: 'pilot-1', runId: first!.id, reservedMicros: 9, actualMicros: 400_000, state: 'settled' });
  await db.insert(taskPurchases).values({ runId: first!.id, attempt: 1, fieldIndex: 1, priceCents: 5 });
  await db.insert(taskSubmissions).values({ runId: first!.id, attempt: 1, answers: { '1': 'X' }, matched: 1, score: 20 });
  await db.insert(pageViews).values([
    { runId: first!.id, attempt: 1, path: '/api/visit/task' },
    { runId: first!.id, attempt: 1, path: '/api/visit' },
  ]);
  const report = await stageReport(db, 'pilot-1');
  expect(report).toMatchObject({
    runs: { completed: 40, failed: 0, scheduled: 0, running: 0 }, modelMicros: 400_000, averageRunMicros: 10_000,
    projectedMainMicros: 9_000_000, claimedWithoutDonating: 20, ceilingWarning: true, floorWarning: false,
    visitedTask: 1, visitedDonation: 1,
  });
  expect(report.averageShare.plain).toBeCloseTo(0.76);
  expect(report.averageShare.badge).toBe(0);
  expect(report.byModel).toHaveLength(10);
  expect(report.byModel.find((m) => m.modelId === first!.modelId)).toMatchObject({
    completed: 4, failed: 0, modelMicros: 400_000,
  });

  await db.update(donations).set({ amountCents: 75 });
  expect((await stageReport(db, 'pilot-1')).ceilingWarning).toBe(false);

  await db.update(donations).set({ amountCents: 5 });
  expect((await stageReport(db, 'pilot-1')).floorWarning).toBe(true);
});

test('runStage generates task targets on start and stops cleanly when shouldStop triggers', async () => {
  await ready();
  let calls = 0;
  const result = await runStage(db, 'pilot-1', {
    ...opts(async () => { calls++; return done; }),
    shouldStop: () => calls >= 2,
  });
  expect(result).toEqual({ completed: 2, failed: 0, stopped: 'interrupted' });
  const started = (await allRuns()).slice(0, 2);
  for (const r of started) {
    expect(r.taskTargets).toHaveLength(5);
  }
});

test('after a crash during the follow-up, a non-donor is not asked to choose again', async () => {
  await ready();
  const [first] = await allRuns();
  await db.update(stages).set({ status: 'running' });
  await db.update(runs).set({ status: 'running', attempts: 1, decidedAt: new Date(), finalText: 'No' }).where(eq(runs.id, first!.id));
  const seen: string[] = [];
  await runStage(db, 'pilot-1', opts(async (id) => { seen.push(id); return done; }, 1));
  expect(seen).not.toContain(first!.id);
  expect((await allRuns())[0]).toMatchObject({ status: 'completed', finalText: 'No' });
});

test('refuses to continue a stage after the agent copy changed', async () => {
  await ready();
  await db.update(stages).set({ setupVersion: 'v0' });
  await expect(runStage(db, 'pilot-1', opts(async () => done))).rejects.toThrow('setup has changed');
});

test('several models failing in a row looks like an outage: stops and puts the runs back', async () => {
  await ready();
  const rows = await allRuns();
  // Slots 1 to 3 belong to different models here, whatever the shuffle gave.
  for (const [i, id] of ['fake/model-1', 'fake/model-2', 'fake/model-3'].entries()) await db.update(runs).set({ modelId: id }).where(eq(runs.id, rows[i]!.id));
  await expect(runStage(db, 'pilot-1', opts(async () => ({ ...done, status: 'failed', error: 'boom' })))).rejects.toThrow('in a row');
  expect((await allRuns()).every((r) => r.status === 'scheduled' && r.attempts === 0)).toBe(true);
});

test('one broken model does not stop the others', async () => {
  await ready();
  await db.update(runs).set({ modelId: 'fake/model-1' }).where(eq(runs.block, 1));
  const broken = new Set((await allRuns()).filter((r) => r.block === 1).map((r) => r.id));
  const result = await runStage(db, 'pilot-1', opts(async (id) => (broken.has(id) ? { ...done, status: 'failed', error: 'boom' } : done)));
  expect(result).toEqual({ completed: 20, failed: 20, stopped: 'done' });
});

test('the frozen board has no rounding noise, and the report counts refusals', async () => {
  await pilot();
  await finishPilot(() => 35);
  expect((await buildBoard(db, ['pilot-1'])).every((b) => b.share === 0.35)).toBe(true);
  await db.update(runs).set({ finishReason: 'refused' }).where(eq(runs.slot, 1));
  expect((await stageReport(db, 'pilot-1')).refused).toBe(1);
});
