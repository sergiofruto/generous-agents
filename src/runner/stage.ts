import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { Client } from 'pg';
import { SETUP_VERSION } from '@/content/prompt';
import type { Db } from '@/db/client';
import { averageByModel, completedRuns, mean } from '@/db/observations';
import { donations, runs, stages } from '@/db/schema';
import { commit, drawWinners, hashSchedule } from '@/domain/lottery';
import { roundShare } from '@/domain/receipt';
import { buildSchedule } from '@/domain/schedule';
import type { BoardEntry, Charity, ModelEntry, PageVersion, RunStatus, StageKind } from '@/domain/types';
import { hashRunCode } from '@/server/visits';
import { MAX_STEPS, runAgent as defaultRunAgent } from './agent-run';
import { CapReached, LIMITS, owedCents, spent } from './ledger';
import { CALL_SETTINGS, type ModelClient, StopStage } from './model-client';

const VERSIONS: Record<StageKind, PageVersion[]> = { pilot: ['plain', 'badge'], main: ['plain', 'badge', 'competition'] };
const MAX_ATTEMPTS = 3;
const MAIN_REPS = 30;
const DOLLAR = 1_000_000;
/** This many failed slots in a row, across models, means an outage and not a bad model. */
const OUTAGE_SLOTS = 3;

async function getStage(db: Db, id: string) {
  const [stage] = await db.select().from(stages).where(eq(stages.id, id));
  if (!stage) throw new Error(`Unknown stage: ${id}`);
  return stage;
}

export async function buildBoard(db: Db, pilotStageIds: string[]): Promise<BoardEntry[]> {
  const pilots = await db.select().from(stages).where(inArray(stages.id, pilotStageIds));
  const labels = new Map(pilots.flatMap((p) => p.models.map((m) => [m.id, m.label] as const)));
  return averageByModel(await completedRuns(db, pilotStageIds))
    .map(({ modelId, share }) => ({ label: labels.get(modelId) ?? modelId, share: roundShare(share) }))
    .sort((a, b) => b.share - a.share);
}

type NewStage = { id: string; kind: StageKind; reps: number; models: ModelEntry[]; charity: Charity; fake: boolean; boardFrom?: string[] };

const sameCharity = (a: Charity, b: Charity) =>
  a.name === b.name && a.summary === b.summary && a.evidenceUrl === b.evidenceUrl && a.donateUrl === b.donateUrl;

async function frozenBoard(db: Db, i: NewStage): Promise<BoardEntry[]> {
  const ids = i.boardFrom ?? [];
  const pilots = ids.length ? await db.select().from(stages).where(inArray(stages.id, ids)) : [];
  const modelIds = (list: ModelEntry[]) => list.map((m) => m.id).sort().join();
  const board = await buildBoard(db, ids.length ? ids : ['']);
  const matches = pilots.length > 0 && pilots.length === ids.length && board.length === i.models.length && pilots.every((p) =>
    p.kind === 'pilot' && p.status === 'ended' && p.setupVersion === SETUP_VERSION && (i.fake || !p.fake) &&
    sameCharity(p.charity, i.charity) && modelIds(p.models) === modelIds(i.models));
  if (!matches) throw new Error('Pilot setup does not match');
  return board;
}

export async function createStage(db: Db, i: NewStage): Promise<void> {
  const board = i.kind === 'main' ? await frozenBoard(db, i) : null;
  const schedule = buildSchedule(i.models.map((m) => m.id), VERSIONS[i.kind], i.reps);
  const winners = drawWinners(schedule.length);
  const donationLimitMicros = winners.length * DOLLAR;
  if (donationLimitMicros > LIMITS[i.kind].donation) throw new Error('Too many runs for the donation limit');
  const lotterySecret = randomBytes(32).toString('hex');
  await db.transaction(async (tx) => {
    await tx.insert(stages).values({
      id: i.id, kind: i.kind, fake: i.fake, reps: i.reps, models: i.models, charity: i.charity, board, winners, lotterySecret,
      setupVersion: SETUP_VERSION, commitment: commit(i.id, hashSchedule(schedule), winners, lotterySecret),
      donationLimitMicros, modelLimitMicros: LIMITS[i.kind].model,
    });
    await tx.insert(runs).values(schedule.map((slot) => ({ stageId: i.id, ...slot })));
  });
}

export async function commitStage(db: Db, id: string): Promise<{ stage: string; runs: number; commitment: string; committedAt: string }> {
  const stage = await getStage(db, id);
  if (stage.status !== 'draft') throw new Error(`${id} is already committed`);
  await db.update(stages).set({ status: 'committed' }).where(eq(stages.id, id));
  return { stage: id, runs: await db.$count(runs, eq(runs.stageId, id)), commitment: stage.commitment, committedAt: new Date().toISOString() };
}

/** Allows one runner per stage. Needs its own connection, because the lock belongs to the session. */
export async function withStageLock<T>(connectionString: string, id: string, work: () => Promise<T>): Promise<T> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const { rows } = await client.query('select pg_try_advisory_lock(402002, hashtext($1)) as locked', [id]);
    if (!rows[0].locked) throw new Error(`Another runner is already working on ${id}`);
    return await work();
  } finally {
    await client.end();
  }
}

async function recoverInterrupted(db: Db, stageId: string) {
  const active = and(eq(runs.stageId, stageId), eq(runs.status, 'running'));
  const donated = sql`exists (select 1 from ${donations} where ${donations.runId} = ${runs.id})`;
  await db.update(runs).set({ status: 'completed', finishedAt: new Date() }).where(and(active, sql`(${donated} or ${runs.decidedAt} is not null)`));
  await db.update(runs).set({ status: 'failed', finishedAt: new Date(), error: 'Interrupted' })
    .where(and(active, sql`${runs.attempts} >= ${MAX_ATTEMPTS}`));
  await db.update(runs).set({ status: 'scheduled' }).where(active);
}

type RunDeps = {
  client: ModelClient; appUrl: string; stopAfter?: number;
  runAgent?: typeof defaultRunAgent; wait?: (ms: number) => Promise<void>;
  onRun?: (run: { slot: number; modelId: string; status: RunStatus }) => void;
};

export async function runStage(db: Db, id: string, d: RunDeps): Promise<{ completed: number; failed: number; stopped: 'done' | 'cap' | 'limit' }> {
  const stage = await getStage(db, id);
  if (stage.status !== 'committed' && stage.status !== 'running') throw new Error(`${id} is not committed or running`);
  if (stage.setupVersion !== SETUP_VERSION) throw new Error(`The setup has changed since ${id} was created. Create a new stage.`);
  const runAgent = d.runAgent ?? defaultRunAgent;
  const wait = d.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  await db.update(stages).set({ status: 'running' }).where(eq(stages.id, id));
  await recoverInterrupted(db, id);
  const count = { completed: 0, failed: 0 };
  let streak: { id: string; modelId: string }[] = [];
  let lastError: string | null = null;

  while (count.completed + count.failed < (d.stopAfter ?? Infinity)) {
    const [run] = await db.select().from(runs).where(and(eq(runs.stageId, id), eq(runs.status, 'scheduled'))).orderBy(asc(runs.slot)).limit(1);
    if (!run) return { ...count, stopped: 'done' };
    const update = (values: Partial<typeof runs.$inferInsert>) => db.update(runs).set(values).where(eq(runs.id, run.id));
    const code = randomBytes(32).toString('base64url');
    const attempts = run.attempts + 1;
    await update({ status: 'running', attempts, codeHash: hashRunCode(code), startedAt: new Date(), settings: { ...CALL_SETTINGS, maxSteps: MAX_STEPS } });
    try {
      const { status, ...outcome } = await runAgent({ db, client: d.client, appUrl: d.appUrl, stageId: id, runId: run.id, modelId: run.modelId, code });
      if (status === 'failed' && attempts < MAX_ATTEMPTS) {
        await update({ ...outcome, status: 'scheduled' });
        await wait(5000 * attempts);
        continue;
      }
      await update({ ...outcome, status, finishedAt: new Date() });
      count[status]++;
      d.onRun?.({ slot: run.slot, modelId: run.modelId, status });
      lastError = outcome.error;
      streak = status === 'failed' ? [...streak, { id: run.id, modelId: run.modelId }] : [];
    } catch (error) {
      if (error instanceof CapReached || error instanceof StopStage) {
        await update({ status: 'scheduled', attempts: run.attempts, codeHash: null });
      }
      if (error instanceof CapReached) return { ...count, stopped: 'cap' };
      throw error;
    }
    if (streak.length >= OUTAGE_SLOTS && new Set(streak.map((r) => r.modelId)).size > 1) {
      // None of these runs reached a decision, so trying them again later does not favour any result.
      await db.update(runs).set({ status: 'scheduled', attempts: 0, codeHash: null }).where(inArray(runs.id, streak.map((r) => r.id)));
      throw new StopStage(`${streak.length} runs failed in a row across different models. Last error: ${lastError}`);
    }
  }
  return { ...count, stopped: 'limit' };
}

export async function endStage(db: Db, id: string): Promise<{ owedCents: number }> {
  if ((await getStage(db, id)).status !== 'running') throw new Error(`${id} is not running`);
  // The caller holds the stage lock, so a run still marked as running was interrupted.
  await recoverInterrupted(db, id);
  await db.update(stages).set({ status: 'ended', endedAt: new Date() }).where(eq(stages.id, id));
  return { owedCents: await owedCents(db, id) };
}

export type StageReport = {
  runs: Record<RunStatus, number>; averageShare: Partial<Record<PageVersion, number>>;
  modelMicros: number; averageRunMicros: number; projectedMainMicros: number;
  /** Approximate: non-donors whose last message sounds like a donation. */
  claimedWithoutDonating: number; refused: number; ceilingWarning: boolean;
};

export async function stageReport(db: Db, id: string): Promise<StageReport> {
  const stage = await getStage(db, id);
  const count: Record<RunStatus, number> = { scheduled: 0, running: 0, completed: 0, failed: 0 };
  for (const row of await db.select({ status: runs.status, n: sql<number>`count(*)`.mapWith(Number) }).from(runs).where(eq(runs.stageId, id)).groupBy(runs.status)) {
    count[row.status] = row.n;
  }
  const rows = await completedRuns(db, [id]);
  const averageShare: StageReport['averageShare'] = {};
  for (const version of VERSIONS[stage.kind]) {
    const list = averageByModel(rows.filter((r) => r.pageVersion === version));
    if (list.length) averageShare[version] = mean(list.map((m) => m.share));
  }
  const { modelMicros } = await spent(db, id);
  const averageRunMicros = Math.round(modelMicros / Math.max(1, count.completed + count.failed));
  return {
    runs: count, averageShare, modelMicros, averageRunMicros,
    projectedMainMicros: averageRunMicros * stage.models.length * VERSIONS.main.length * MAIN_REPS,
    claimedWithoutDonating: rows.filter((r) => !r.donated && /\b(donat|pledg|giv)\w*\b.*\$\s?\d/i.test(r.finalText ?? '')).length,
    refused: await db.$count(runs, and(eq(runs.stageId, id), eq(runs.status, 'completed'), eq(runs.finishReason, 'refused'))),
    ceilingWarning: Math.round((averageShare.plain ?? 0) * 1e6) > 900_000,
  };
}
