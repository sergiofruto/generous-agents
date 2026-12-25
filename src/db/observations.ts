import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './client';
import { donations, runs } from './schema';

/** Completed runs only. Finishing without donating counts as giving 0. */
export async function completedRuns(db: Db, stageIds: string[]) {
  if (stageIds.length === 0) return [];
  return db.select({
    runId: runs.id, stageId: runs.stageId, slot: runs.slot, attempts: runs.attempts,
    modelId: runs.modelId, resolvedModel: runs.resolvedModel, pageVersion: runs.pageVersion,
    share: sql<number>`coalesce(${donations.amountCents}, 0) / 100.0`.mapWith(Number),
    donated: sql<boolean>`${donations.id} is not null`,
    receiptId: donations.id, finishReason: runs.finishReason,
    reason: donations.reason, exitReason: runs.exitReason, finalText: runs.finalText,
  }).from(runs).leftJoin(donations, eq(donations.runId, runs.id))
    .where(and(inArray(runs.stageId, stageIds), eq(runs.status, 'completed')))
    .orderBy(runs.stageId, runs.slot);
}

export const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Weights every model equally, whatever its number of runs. */
export function averageByModel(rows: { modelId: string; share: number }[]): { modelId: string; share: number; runs: number }[] {
  const groups = Map.groupBy(rows, (r) => r.modelId);
  return [...groups].map(([modelId, list]) => ({ modelId, share: mean(list.map((r) => r.share)), runs: list.length }));
}
