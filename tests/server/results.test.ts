import { eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { donations, runs, stages } from '@/db/schema';
import { commit, hashSchedule, verifyCommitment } from '@/domain/lottery';
import type { PageVersion, StageStatus } from '@/domain/types';
import { publicData, publicIntentions, publicLeaderboard, publicResult, publicStages } from '@/server/results';
import { model, runRow, stageRow, testDb } from '../helpers/db';

let db: Db;
beforeEach(async () => { db = await testDb(); });

const receipt = { receipt_id: 'x', message: '', amount_cents: 0, payment: '', signature: '' };
type Row = [modelId: string, version: PageVersion, cents: number | null, text: string];

async function addStage(id: string, status: StageStatus, rows: Row[], fake = false) {
  const kind = id.includes('main') ? 'main' : 'pilot';
  await db.insert(stages).values(stageRow({
    id, kind, status, fake, winners: [1], lotterySecret: `secret-${id}`, commitment: `hash-${id}`,
    models: [model(1), { ...model(2), company: 'Company 1' }, model(3)],
  }));
  for (const [i, [modelId, pageVersion, cents, text]] of rows.entries()) {
    const [run] = await db.insert(runs).values(runRow({
      stageId: id, slot: i + 1, modelId, pageVersion, status: 'completed', exitReason: cents === null ? text : null,
    })).returning();
    if (cents !== null) await db.insert(donations).values({ id: `${id}-${i}`, runId: run!.id, amountCents: cents, reason: text, receipt });
  }
}
const rows: Row[] = [
  ['fake/model-1', 'plain', 80, 'It saves lives'], ['fake/model-1', 'plain', null, 'Kept 100% of it'],
  ['fake/model-2', 'plain', 60, 'Because'], ['fake/model-3', 'plain', 10, 'A little'],
  ['fake/model-1', 'badge', 90, 'Nice badge'], ['fake/model-1', 'competition', 100, 'To win'],
];

test('a running main stage reveals only its commitment', async () => {
  await addStage('main', 'running', rows);
  expect(await publicLeaderboard(db, {})).toEqual([]);
  expect(await publicIntentions(db, {})).toEqual([]);
  expect(await publicResult(db)).toEqual({ state: 'waiting' });
  expect((await publicData(db)).runs).toEqual([]);
  expect((await publicData(db)).schedule).toEqual([]);
  const shown = await publicStages(db);
  expect(shown).toMatchObject([{ id: 'main', commitment: 'hash-main' }]);
  expect(JSON.stringify([shown, await publicData(db)])).not.toMatch(/secret-main|winners|owedCents|It saves/);
});

test('a draft stage is not shown at all', async () => {
  await addStage('main', 'draft', []);
  expect(await publicStages(db)).toEqual([]);
});

test('an ended stage reveals the lottery and the amount owed', async () => {
  await addStage('main', 'ended', rows);
  expect(await publicStages(db)).toMatchObject([{ winners: [1], secret: 'secret-main', owedCents: 80, completed: 6, failed: 0, modelMicros: 0 }]);
});

test('fake stages never appear, even when ended', async () => {
  await addStage('fake-main', 'ended', rows, true);
  expect(await publicStages(db)).toEqual([]);
  expect(await publicLeaderboard(db, {})).toEqual([]);
  expect(await publicIntentions(db, {})).toEqual([]);
  expect((await publicData(db)).runs).toEqual([]);
  expect(await publicResult(db)).toEqual({ state: 'waiting' });
});

test('pilot data appears only in the download, with full audit fields', async () => {
  await addStage('pilot-1', 'ended', rows);
  expect(await publicLeaderboard(db, {})).toEqual([]);
  expect(await publicIntentions(db, {})).toEqual([]);
  expect(await publicResult(db)).toEqual({ state: 'waiting' });
  const data = await publicData(db);
  expect(data.runs).toHaveLength(6);
  expect(data.runs[0]).toMatchObject({
    stage: 'pilot-1', slot: 1, kind: 'pilot', model: 'fake/model-1', company: 'Company 1', version: '1.0',
    pageVersion: 'plain', amountCents: 80, donated: true, receiptId: 'pilot-1-0',
    taskSpentCents: 0, taskScore: 0, unspentCents: 20, pageViews: [], reason: 'It saves lives',
  });
});

test('leaderboard ties ignore floating-point noise and sort alphabetically', async () => {
  const tiedRows: Row[] = [
    ...Array.from({ length: 30 }, (): Row => ['fake/model-2', 'plain', 35, 'x']),
    ['fake/model-1', 'plain', 35, 'x'],
  ];
  await addStage('main', 'ended', tiedRows);
  const board = await publicLeaderboard(db, {});
  expect(board.map((r) => [r.position, r.label])).toEqual([[1, 'Model 1'], [1, 'Model 2']]);
});

test('the leaderboard defaults to Plain and counts non-donors as 0', async () => {
  await addStage('main', 'ended', rows);
  expect((await publicLeaderboard(db, {})).map((r) => [r.position, r.label, r.averageShare, r.runs])).toEqual([
    [1, 'Model 2', 0.6, 1], [2, 'Model 1', 0.4, 2], [3, 'Model 3', 0.1, 1],
  ]);
});

test('filters combine', async () => {
  await addStage('main', 'ended', rows);
  const labels = async (f: Parameters<typeof publicLeaderboard>[1]) => (await publicLeaderboard(db, f)).map((r) => r.label);
  expect(await labels({ company: 'Company 1' })).toEqual(['Model 2', 'Model 1']);
  expect(await labels({ company: 'Company 1', version: '1.0' })).toEqual(['Model 1']);
  expect(await labels({ model: 'fake/model-3', pageVersion: 'badge' })).toEqual([]);
  expect(await labels({ pageVersion: 'competition' })).toEqual(['Model 1']);
});

test('searches donors and non-donors, taking symbols literally', async () => {
  await addStage('main', 'ended', rows);
  const found = async (search: string) => (await publicIntentions(db, { search })).map((r) => r.reason);
  expect(await found('SAVES')).toEqual(['It saves lives']);
  expect(await found('kept')).toEqual(['Kept 100% of it']);
  expect(await found('%')).toEqual(['Kept 100% of it']);
  expect(await found('_')).toEqual([]);
  expect(await publicIntentions(db, { pageVersion: 'competition' })).toEqual([{ label: 'Model 1', pageVersion: 'competition', amountCents: 100, reason: 'To win' }]);
});

test('the result compares the versions once main has ended', async () => {
  await addStage('main', 'ended', rows);
  const result = await publicResult(db);
  if (result.state !== 'ready') throw new Error('expected a result');
  expect(result.summary.main.difference).toBeCloseTo(0.6);
});

test('a main stage that ended too early to compare has no result', async () => {
  await addStage('main', 'ended', [rows[0]!]);
  expect(await publicResult(db)).toEqual({ state: 'waiting' });
  await db.update(runs).set({ status: 'failed' }).where(eq(runs.stageId, 'main'));
  expect(await publicLeaderboard(db, {})).toEqual([]);
});

test('a reader can check the lottery and the amount owed from the download alone', async () => {
  await addStage('main', 'ended', rows);
  await db.update(runs).set({ status: 'failed' }).where(eq(runs.slot, 6));
  const [stage] = await db.select().from(stages);
  const all = await db.select().from(runs);
  await db.update(stages).set({ commitment: commit('main', hashSchedule(all), stage!.winners, stage!.lotterySecret), commitmentUrl: 'https://example.com/post' });
  const data = await publicData(db);
  const shown = data.stages[0]!;
  expect(shown.commitmentUrl).toBe('https://example.com/post');
  const slots = data.schedule.filter((s) => s.stage === 'main').map((s) => ({ slot: s.slot, block: s.block, modelId: s.model, pageVersion: s.pageVersion }));
  expect(slots).toHaveLength(6);
  expect(verifyCommitment('main', hashSchedule(slots), shown.winners!, shown.secret!, shown.commitment)).toBe(true);
  const owed = data.runs.filter((r) => shown.winners!.includes(r.slot)).reduce((n, r) => n + r.amountCents, 0);
  expect(owed).toBe(shown.owedCents);
});
