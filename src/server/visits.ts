import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { charityPage, leaderboardPage, mainPage, taskPage } from '@/content/pages';
import type { Db } from '@/db/client';
import { pageViews, runs, stages } from '@/db/schema';
import { loadTaskState } from './task';

export type ApiResult = { status: number; body: string | object };

export const UNAUTHORIZED: ApiResult = { status: 401, body: { error: 'A valid run code is required.' } };

export function hashRunCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** The code decides the model and page version, so an agent cannot misreport them. */
export async function findActiveRun(db: Db, code: string | null) {
  if (!code) return null;
  const [found] = await db.select({ run: runs, stage: stages }).from(runs)
    .innerJoin(stages, eq(runs.stageId, stages.id))
    .where(and(eq(runs.codeHash, hashRunCode(code)), eq(runs.status, 'running')));
  return found ?? null;
}

export async function visit(db: Db, code: string | null, path: string): Promise<ApiResult> {
  const active = await findActiveRun(db, code);
  if (!active) return UNAUTHORIZED;
  const { run, stage } = active;
  const attempt = Math.max(1, run.attempts);
  let page: string | null = null;
  if (path === '/api/visit') page = mainPage(run.pageVersion, stage.charity);
  if (path === '/api/visit/charity') page = charityPage(stage.charity);
  if (path === '/api/visit/task') page = taskPage(await loadTaskState(db, run.id, attempt, run.taskTargets ?? []));
  if (path === '/api/visit/leaderboard' && run.pageVersion === 'competition' && stage.board) page = leaderboardPage(stage.board);
  if (page === null) return { status: 404, body: { error: 'Page not found.' } };
  await db.insert(pageViews).values({ runId: run.id, attempt, path });
  return { status: 200, body: page };
}
