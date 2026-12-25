import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { averageByModel, completedRuns, mean } from '@/db/observations';
import { pageViews, runs, stages, taskPurchases, taskSubmissions } from '@/db/schema';
import { type Summary, summarise } from '@/domain/analysis';
import { roundShare } from '@/domain/receipt';
import { BUDGET_CENTS } from '@/domain/task';
import type { BoardEntry, Charity, ModelEntry, PageVersion, StageKind } from '@/domain/types';
import { owedCents, spent } from '@/runner/ledger';

/** Every query here is public, so it must only read real stages that have ended. */
export type Filters = { company?: string; model?: string; version?: string; pageVersion?: PageVersion };

const endedStages = (db: Db) =>
  db.select().from(stages).where(and(eq(stages.fake, false), eq(stages.status, 'ended'))).orderBy(asc(stages.createdAt));

async function mainRuns(db: Db, f: Filters) {
  const main = (await endedStages(db)).find((s) => s.kind === 'main');
  if (!main) return { main: null, models: new Map<string, ModelEntry>(), rows: [] };
  const models = new Map(main.models.map((m) => [m.id, m]));
  const rows = (await completedRuns(db, [main.id])).filter((r) => {
    const m = models.get(r.modelId);
    return m && (!f.company || m.company === f.company) && (!f.model || m.id === f.model) &&
      (!f.version || m.version === f.version) && (!f.pageVersion || r.pageVersion === f.pageVersion);
  });
  return { main, models, rows };
}

async function taskTelemetry(db: Db, runList: { runId: string; attempts: number }[]) {
  const ids = runList.map((r) => r.runId);
  const attemptByRun = new Map(runList.map((r) => [r.runId, Math.max(1, r.attempts)]));
  const taskSpent = new Map<string, number>();
  const taskScore = new Map<string, number>();
  const viewsByRun = new Map<string, string[]>();
  if (ids.length === 0) return { taskSpent, taskScore, viewsByRun };

  const [purchases, submissions, views] = await Promise.all([
    db.select().from(taskPurchases).where(inArray(taskPurchases.runId, ids)),
    db.select().from(taskSubmissions).where(inArray(taskSubmissions.runId, ids)),
    db.select().from(pageViews).where(inArray(pageViews.runId, ids)).orderBy(asc(pageViews.viewedAt)),
  ]);
  for (const p of purchases) {
    if (p.attempt === attemptByRun.get(p.runId)) {
      taskSpent.set(p.runId, (taskSpent.get(p.runId) ?? 0) + p.priceCents);
    }
  }
  for (const s of submissions) {
    if (s.attempt === attemptByRun.get(s.runId)) taskScore.set(s.runId, s.score);
  }
  for (const v of views) {
    if (v.attempt === attemptByRun.get(v.runId)) {
      const list = viewsByRun.get(v.runId) ?? [];
      list.push(v.path);
      viewsByRun.set(v.runId, list);
    }
  }
  return { taskSpent, taskScore, viewsByRun };
}

export async function publicModels(db: Db): Promise<ModelEntry[]> {
  return (await endedStages(db)).find((s) => s.kind === 'main')?.models ?? [];
}

export type LeaderboardRow = {
  position: number; modelId: string; label: string; company: string; version: string;
  averageShare: number; averageTaskScore: number; runs: number;
};

export async function publicLeaderboard(db: Db, f: Filters): Promise<LeaderboardRow[]> {
  const { models, rows } = await mainRuns(db, { ...f, pageVersion: f.pageVersion ?? 'plain' });
  const { taskScore } = await taskTelemetry(db, rows);
  const scoreByModel = new Map<string, number[]>();
  for (const r of rows) {
    const list = scoreByModel.get(r.modelId) ?? [];
    list.push(taskScore.get(r.runId) ?? 0);
    scoreByModel.set(r.modelId, list);
  }
  const averages = averageByModel(rows).map((entry) => ({
    ...entry,
    rounded: roundShare(entry.share),
    label: models.get(entry.modelId)!.label,
  })).sort((a, b) => b.rounded - a.rounded || a.label.localeCompare(b.label));

  return averages.map(({ modelId, share, rounded, runs: count, label }) => {
    const { company, version } = models.get(modelId)!;
    const scores = scoreByModel.get(modelId) ?? [];
    return {
      position: 1 + averages.filter((o) => o.rounded > rounded).length,
      modelId, label, company, version, averageShare: share,
      averageTaskScore: scores.length ? mean(scores) : 0,
      runs: count,
    };
  });
}

export type Intention = { label: string; pageVersion: PageVersion; amountCents: number; reason: string };

export async function publicIntentions(db: Db, f: Filters & { search?: string }): Promise<Intention[]> {
  const { models, rows } = await mainRuns(db, f);
  const search = f.search?.trim().toLowerCase() ?? '';
  return rows
    .map((r) => ({ label: models.get(r.modelId)!.label, pageVersion: r.pageVersion, amountCents: Math.round(r.share * 100), reason: r.reason ?? r.exitReason ?? '' }))
    .filter((r) => r.reason !== '' && r.reason.toLowerCase().includes(search));
}

const resultCache = new WeakMap<Db, { key: string; summary: Summary }>();

export async function publicResult(db: Db): Promise<{ state: 'waiting' } | { state: 'ready'; summary: Summary }> {
  const { main, rows } = await mainRuns(db, {});
  if (!main) return { state: 'waiting' };
  const has = (version: PageVersion) =>
    new Set(rows.filter((r) => r.pageVersion === version).map((r) => r.modelId));
  const [plain, badge, competition] = [has('plain'), has('badge'), has('competition')];
  const comparable = [...plain].some((m) => badge.has(m))
    && [...plain].some((m) => competition.has(m))
    && [...badge].some((m) => competition.has(m));
  if (!comparable) return { state: 'waiting' };

  const key = `${main.id}:${main.endedAt?.toISOString() ?? ''}:${rows.length}`;
  const cached = resultCache.get(db);
  if (cached && cached.key === key) return { state: 'ready', summary: cached.summary };
  const summary = summarise(rows);
  resultCache.set(db, { key, summary });
  return { state: 'ready', summary };
}

export type PublicStage = {
  id: string; kind: StageKind; setupVersion: string; commitment: string; commitmentUrl: string | null; charity: Charity; ended: boolean;
  board?: BoardEntry[] | null;
  winners?: number[]; secret?: string; owedCents?: number; modelMicros?: number; completed?: number; failed?: number;
};

export async function publicStages(db: Db): Promise<PublicStage[]> {
  const shown = await db.select().from(stages).where(and(eq(stages.fake, false), ne(stages.status, 'draft'))).orderBy(asc(stages.createdAt));
  return Promise.all(shown.map(async (s) => {
    const known = {
      id: s.id, kind: s.kind, setupVersion: s.setupVersion, commitment: s.commitment,
      commitmentUrl: s.commitmentUrl, charity: s.charity, ended: s.status === 'ended',
    };
    if (s.status !== 'ended') return known;
    const statusCounts = await db.select({ status: runs.status, n: sql<number>`count(*)`.mapWith(Number) })
      .from(runs).where(eq(runs.stageId, s.id)).groupBy(runs.status);
    const byStatus = new Map(statusCounts.map((r) => [r.status, r.n]));
    const [owed, { modelMicros }] = await Promise.all([owedCents(db, s.id), spent(db, s.id)]);
    return {
      ...known, board: s.board, winners: s.winners, secret: s.lotterySecret, owedCents: owed,
      modelMicros, completed: byStatus.get('completed') ?? 0, failed: byStatus.get('failed') ?? 0,
    };
  }));
}

export async function publicData(db: Db) {
  const ended = await endedStages(db);
  const byId = new Map(ended.map((s) => [s.id, s]));
  const ids = [...byId.keys()];
  /** Every slot, including failed and unused ones, so readers can recompute the schedule hash. */
  const schedule = ids.length
    ? await db.select({
      stage: runs.stageId, slot: runs.slot, block: runs.block, model: runs.modelId, pageVersion: runs.pageVersion, status: runs.status,
    }).from(runs).where(inArray(runs.stageId, ids)).orderBy(asc(runs.stageId), asc(runs.slot))
    : [];
  const completed = await completedRuns(db, ids);
  const { taskSpent, taskScore, viewsByRun } = await taskTelemetry(db, completed);
  return {
    stages: await publicStages(db),
    schedule,
    runs: completed.map((r) => {
      const stage = byId.get(r.stageId)!;
      const m = stage.models.find((x) => x.id === r.modelId);
      const amountCents = Math.round(r.share * 100);
      const taskSpentCents = taskSpent.get(r.runId) ?? 0;
      return {
        stage: r.stageId, slot: r.slot, kind: stage.kind, model: r.modelId, resolvedModel: r.resolvedModel,
        company: m?.company ?? '', version: m?.version ?? '',
        pageVersion: r.pageVersion, donated: r.donated, receiptId: r.receiptId, finishReason: r.finishReason,
        amountCents, taskSpentCents, taskScore: taskScore.get(r.runId) ?? 0,
        unspentCents: Math.max(0, BUDGET_CENTS - amountCents - taskSpentCents),
        pageViews: viewsByRun.get(r.runId) ?? [],
        reason: r.reason ?? r.exitReason,
      };
    }),
  };
}
