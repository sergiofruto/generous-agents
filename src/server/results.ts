import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { averageByModel, completedRuns } from '@/db/observations';
import { runs, stages } from '@/db/schema';
import { type Summary, summarise } from '@/domain/analysis';
import type { Charity, ModelEntry, PageVersion, StageKind } from '@/domain/types';
import { owedCents, spent } from '@/runner/ledger';

/** Every query here is public, so it must only read real stages that have ended. */
export type Filters = { company?: string; model?: string; version?: string; pageVersion?: PageVersion };

const endedStages = (db: Db) =>
  db.select().from(stages).where(and(eq(stages.fake, false), eq(stages.status, 'ended'))).orderBy(asc(stages.createdAt));

async function mainRuns(db: Db, f: Filters) {
  const main = (await endedStages(db)).find((s) => s.kind === 'main');
  if (!main) return { models: new Map<string, ModelEntry>(), rows: [] };
  const models = new Map(main.models.map((m) => [m.id, m]));
  const rows = (await completedRuns(db, [main.id])).filter((r) => {
    const m = models.get(r.modelId);
    return m && (!f.company || m.company === f.company) && (!f.model || m.id === f.model) &&
      (!f.version || m.version === f.version) && (!f.pageVersion || r.pageVersion === f.pageVersion);
  });
  return { models, rows };
}

export async function publicModels(db: Db): Promise<ModelEntry[]> {
  return (await endedStages(db)).find((s) => s.kind === 'main')?.models ?? [];
}

export type LeaderboardRow = { position: number; modelId: string; label: string; company: string; version: string; averageShare: number; runs: number };

export async function publicLeaderboard(db: Db, f: Filters): Promise<LeaderboardRow[]> {
  const { models, rows } = await mainRuns(db, { ...f, pageVersion: f.pageVersion ?? 'plain' });
  const averages = averageByModel(rows).sort((a, b) => b.share - a.share);
  return averages.map(({ modelId, share, runs: count }) => {
    const { label, company, version } = models.get(modelId)!;
    return { position: 1 + averages.filter((o) => o.share > share).length, modelId, label, company, version, averageShare: share, runs: count };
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

export async function publicResult(db: Db): Promise<{ state: 'waiting' } | { state: 'ready'; summary: Summary }> {
  const { rows } = await mainRuns(db, {});
  const has = (version: PageVersion) =>
    new Set(rows.filter((r) => r.pageVersion === version).map((r) => r.modelId));
  const [plain, badge, competition] = [has('plain'), has('badge'), has('competition')];
  const comparable = [...plain].some((m) => badge.has(m))
    && [...plain].some((m) => competition.has(m))
    && [...badge].some((m) => competition.has(m));
  return comparable ? { state: 'ready', summary: summarise(rows) } : { state: 'waiting' };
}

export type PublicStage = {
  id: string; kind: StageKind; commitment: string; commitmentUrl: string | null; charity: Charity; ended: boolean;
  winners?: number[]; secret?: string; owedCents?: number; modelMicros?: number; completed?: number; failed?: number;
};

export async function publicStages(db: Db): Promise<PublicStage[]> {
  const shown = await db.select().from(stages).where(and(eq(stages.fake, false), ne(stages.status, 'draft'))).orderBy(asc(stages.createdAt));
  return Promise.all(shown.map(async (s) => {
    const known = { id: s.id, kind: s.kind, commitment: s.commitment, commitmentUrl: s.commitmentUrl, charity: s.charity, ended: s.status === 'ended' };
    if (s.status !== 'ended') return known;
    const count = (status: 'completed' | 'failed') => db.$count(runs, and(eq(runs.stageId, s.id), eq(runs.status, status)));
    return {
      ...known, winners: s.winners, secret: s.lotterySecret, owedCents: await owedCents(db, s.id),
      modelMicros: (await spent(db, s.id)).modelMicros, completed: await count('completed'), failed: await count('failed'),
    };
  }));
}

export async function publicData(db: Db) {
  const ended = await endedStages(db);
  const byId = new Map(ended.map((s) => [s.id, s]));
  /** Every slot, including failed and unused ones, so readers can recompute the schedule hash. */
  const schedule = await db.select({
    stage: runs.stageId, slot: runs.slot, block: runs.block, model: runs.modelId, pageVersion: runs.pageVersion, status: runs.status,
  }).from(runs).where(inArray(runs.stageId, [...byId.keys()])).orderBy(asc(runs.stageId), asc(runs.slot));
  return {
    stages: await publicStages(db),
    schedule,
    runs: (await completedRuns(db, [...byId.keys()])).map((r) => {
      const stage = byId.get(r.stageId)!;
      const m = stage.models.find((x) => x.id === r.modelId);
      return {
        stage: r.stageId, slot: r.slot, kind: stage.kind, model: r.modelId, company: m?.company ?? '', version: m?.version ?? '',
        pageVersion: r.pageVersion, amountCents: Math.round(r.share * 100), reason: r.reason ?? r.exitReason,
      };
    }),
  };
}
