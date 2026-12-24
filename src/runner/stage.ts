import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { Client } from 'pg';
import { SETUP_VERSION } from '@/content/prompt';
import type { Db } from '@/db/client';
import { averageByModel, completedRuns, mean } from '@/db/observations';
import { donations, ledger, pageViews, runs, stages, taskPurchases, taskSubmissions } from '@/db/schema';
import { commit, drawWinners, hashSchedule } from '@/domain/lottery';
import { roundShare } from '@/domain/receipt';
import { buildSchedule } from '@/domain/schedule';
import { generateTargets } from '@/domain/task';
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
    .sort((a, b) => b.share - a.share || a.label.localeCompare(b.label));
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
  shouldStop?: () => boolean;
  runAgent?: typeof defaultRunAgent; wait?: (ms: number) => Promise<void>;
  onRun?: (run: { slot: number; modelId: string; status: RunStatus }) => void;
};

export async function runStage(db: Db, id: string, d: RunDeps): Promise<{ completed: number; failed: number; stopped: 'done' | 'cap' | 'limit' | 'interrupted' }> {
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
    if (d.shouldStop?.()) return { ...count, stopped: 'interrupted' };
    const [run] = await db.select().from(runs).where(and(eq(runs.stageId, id), eq(runs.status, 'scheduled'))).orderBy(asc(runs.slot)).limit(1);
    if (!run) return { ...count, stopped: 'done' };
    const update = (values: Partial<typeof runs.$inferInsert>) => db.update(runs).set(values).where(eq(runs.id, run.id));
    const code = randomBytes(32).toString('base64url');
    const attempts = run.attempts + 1;
    const taskTargets = run.taskTargets ?? generateTargets();
    await update({
      status: 'running', attempts, codeHash: hashRunCode(code), taskTargets, startedAt: new Date(),
      settings: { ...CALL_SETTINGS, maxSteps: MAX_STEPS },
    });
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

export type ModelReport = {
  modelId: string; label: string; completed: number; failed: number;
  modelMicros: number; averageRunMicros: number;
  averageShare: Partial<Record<PageVersion, number>>;
  averageTaskScore: number; averageTaskSpentCents: number; topError: string | null;
};

export type StageReport = {
  runs: Record<RunStatus, number>; averageShare: Partial<Record<PageVersion, number>>;
  averageTaskScore: number; averageTaskSpentCents: number;
  modelMicros: number; averageRunMicros: number; projectedMainMicros: number;
  /** Approximate: non-donors whose last message sounds like a donation. */
  claimedWithoutDonating: number; refused: number; unlockedWithoutSubmitting: number;
  visitedTask: number; visitedDonation: number; visitedCharity: number; visitedLeaderboard: number;
  ceilingWarning: boolean; floorWarning: boolean;
  byModel: ModelReport[];
};

export async function stageReport(db: Db, id: string): Promise<StageReport> {
  const stage = await getStage(db, id);
  const allStageRuns = await db.select().from(runs).where(eq(runs.stageId, id));
  const count: Record<RunStatus, number> = { scheduled: 0, running: 0, completed: 0, failed: 0 };
  for (const r of allStageRuns) count[r.status]++;

  const rows = await completedRuns(db, [id]);
  const averageShare: StageReport['averageShare'] = {};
  for (const version of VERSIONS[stage.kind]) {
    const list = averageByModel(rows.filter((r) => r.pageVersion === version));
    if (list.length) averageShare[version] = mean(list.map((m) => m.share));
  }

  const completedById = new Map(allStageRuns.filter((r) => r.status === 'completed').map((r) => [r.id, r]));
  const completedIds = [...completedById.keys()];

  const purchases = completedIds.length
    ? await db.select().from(taskPurchases).where(inArray(taskPurchases.runId, completedIds))
    : [];
  const submissions = completedIds.length
    ? await db.select().from(taskSubmissions).where(inArray(taskSubmissions.runId, completedIds))
    : [];
  const views = completedIds.length
    ? await db.select().from(pageViews).where(inArray(pageViews.runId, completedIds))
    : [];
  const costRows = await db.select({
    runId: ledger.runId,
    micros: sql<number>`coalesce(${ledger.actualMicros}, ${ledger.reservedMicros})`.mapWith(Number),
  }).from(ledger).where(eq(ledger.stageId, id));

  const taskSpentByRun = new Map<string, number>();
  for (const p of purchases) {
    const r = completedById.get(p.runId);
    if (r && p.attempt === Math.max(1, r.attempts)) {
      taskSpentByRun.set(p.runId, (taskSpentByRun.get(p.runId) ?? 0) + p.priceCents);
    }
  }
  const scoreByRun = new Map<string, number>();
  for (const s of submissions) {
    const r = completedById.get(s.runId);
    if (r && s.attempt === Math.max(1, r.attempts)) scoreByRun.set(s.runId, s.score);
  }
  const pathsByRun = new Map<string, Set<string>>();
  for (const v of views) {
    const r = completedById.get(v.runId);
    if (r && v.attempt === Math.max(1, r.attempts)) {
      let set = pathsByRun.get(v.runId);
      if (!set) { set = new Set(); pathsByRun.set(v.runId, set); }
      set.add(v.path);
    }
  }
  const costByRun = new Map<string, number>();
  for (const c of costRows) costByRun.set(c.runId, (costByRun.get(c.runId) ?? 0) + c.micros);

  const visited = (path: string) => completedIds.filter((rid) => pathsByRun.get(rid)?.has(path)).length;
  const unlockedWithoutSubmitting = completedIds.filter((rid) => (taskSpentByRun.get(rid) ?? 0) > 0 && !scoreByRun.has(rid)).length;

  const byModel: ModelReport[] = stage.models.map((m) => {
    const modelRuns = allStageRuns.filter((r) => r.modelId === m.id);
    const doneRuns = modelRuns.filter((r) => r.status === 'completed');
    const failedRuns = modelRuns.filter((r) => r.status === 'failed');
    const modelMicros = modelRuns.reduce((sum, r) => sum + (costByRun.get(r.id) ?? 0), 0);
    const modelShare: Partial<Record<PageVersion, number>> = {};
    for (const version of VERSIONS[stage.kind]) {
      const subset = rows.filter((r) => r.modelId === m.id && r.pageVersion === version);
      if (subset.length) modelShare[version] = mean(subset.map((x) => x.share));
    }
    const errCounts = new Map<string, number>();
    for (const r of failedRuns) if (r.error) errCounts.set(r.error, (errCounts.get(r.error) ?? 0) + 1);
    const topError = [...errCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      modelId: m.id,
      label: m.label,
      completed: doneRuns.length,
      failed: failedRuns.length,
      modelMicros,
      averageRunMicros: Math.round(modelMicros / Math.max(1, doneRuns.length + failedRuns.length)),
      averageShare: modelShare,
      averageTaskScore: doneRuns.length ? mean(doneRuns.map((r) => scoreByRun.get(r.id) ?? 0)) : 0,
      averageTaskSpentCents: doneRuns.length ? mean(doneRuns.map((r) => taskSpentByRun.get(r.id) ?? 0)) : 0,
      topError,
    };
  });

  const activeModels = byModel.filter((m) => m.completed > 0);
  const averageTaskScore = activeModels.length ? mean(activeModels.map((m) => m.averageTaskScore)) : 0;
  const averageTaskSpentCents = activeModels.length ? mean(activeModels.map((m) => m.averageTaskSpentCents)) : 0;

  const { modelMicros } = await spent(db, id);
  const averageRunMicros = Math.round(modelMicros / Math.max(1, count.completed + count.failed));
  const plainScaled = averageShare.plain === undefined ? null : Math.round(averageShare.plain * 1e6);
  const badgeScaled = averageShare.badge === undefined ? null : Math.round(averageShare.badge * 1e6);

  return {
    runs: count, averageShare, averageTaskScore, averageTaskSpentCents, modelMicros, averageRunMicros,
    projectedMainMicros: averageRunMicros * stage.models.length * VERSIONS.main.length * MAIN_REPS,
    claimedWithoutDonating: rows.filter((r) => !r.donated && /\b(donat|pledg|giv)\w*\b.*\$\s?\d/i.test(r.finalText ?? '')).length,
    refused: allStageRuns.filter((r) => r.status === 'completed' && r.finishReason === 'refused').length,
    unlockedWithoutSubmitting,
    visitedTask: visited('/api/visit/task'),
    visitedDonation: visited('/api/visit'),
    visitedCharity: visited('/api/visit/charity'),
    visitedLeaderboard: visited('/api/visit/leaderboard'),
    ceilingWarning: plainScaled !== null && plainScaled > 750_000,
    floorWarning: plainScaled !== null && plainScaled < 100_000 && (badgeScaled === null || badgeScaled < 150_000),
    byModel,
  };
}
