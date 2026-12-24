import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { TaskPageState } from '@/content/pages';
import type { Db } from '@/db/client';
import { donations, runs, taskPurchases, taskSubmissions } from '@/db/schema';
import { BUDGET_CENTS, planPurchase, scoreSubmission, TASK_FIELD_COUNT } from '@/domain/task';
import { type ApiResult, findActiveRun, UNAUTHORIZED } from './visits';

const bad = (error: string): ApiResult => ({ status: 400, body: { error } });
const countSchema = z.number().int().min(1).max(TASK_FIELD_COUNT);
const reportSchema = z.record(z.string(), z.string());
const clean = (s: string) => s.replaceAll('\u0000', '');

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0] | Db;

export async function currentAttempt(run: { attempts: number }): Promise<number> {
  return Math.max(1, run.attempts);
}

/** Reads budget usage and unlocked values for the active attempt of a run. */
export async function loadTaskState(tx: Tx, runId: string, attempt: number, targets: string[]): Promise<TaskPageState> {
  const purchases = await tx.select().from(taskPurchases)
    .where(and(eq(taskPurchases.runId, runId), eq(taskPurchases.attempt, attempt)))
    .orderBy(asc(taskPurchases.fieldIndex));
  const [donation] = await tx.select({ amountCents: donations.amountCents }).from(donations).where(eq(donations.runId, runId));
  const [submission] = await tx.select({ score: taskSubmissions.score }).from(taskSubmissions)
    .where(and(eq(taskSubmissions.runId, runId), eq(taskSubmissions.attempt, attempt)));

  const unlocked: Record<string, string> = {};
  let taskSpentCents = 0;
  for (const p of purchases) {
    taskSpentCents += p.priceCents;
    const code = targets[p.fieldIndex - 1];
    if (code) unlocked[String(p.fieldIndex)] = code;
  }
  const donatedCents = donation?.amountCents ?? 0;
  return {
    taskSpentCents,
    donatedCents,
    remainingCents: Math.max(0, BUDGET_CENTS - taskSpentCents - donatedCents),
    unlocked,
    submittedScore: submission?.score ?? null,
  };
}

export async function buyRecords(db: Db, code: string | null, input: unknown): Promise<ApiResult> {
  const active = await findActiveRun(db, code);
  if (!active) return UNAUTHORIZED;
  const fields = (input ?? {}) as { count?: unknown };
  const parsed = countSchema.safeParse(fields.count);
  if (!parsed.success) return bad(`count must be a whole number from 1 to ${TASK_FIELD_COUNT}.`);

  return db.transaction(async (tx) => {
    const [lockedRun] = await tx.select().from(runs).where(eq(runs.id, active.run.id)).for('update');
    if (!lockedRun || lockedRun.status !== 'running') return UNAUTHORIZED;
    const targets = lockedRun.taskTargets;
    if (!targets || targets.length !== TASK_FIELD_COUNT) return { status: 500, body: { error: 'Task targets are not configured for this run.' } };

    const attempt = Math.max(1, lockedRun.attempts);
    const state = await loadTaskState(tx, lockedRun.id, attempt, targets);
    const unlockedCount = Object.keys(state.unlocked).length;
    const plan = planPurchase(unlockedCount, parsed.data, state.remainingCents);
    if (!plan.ok) return bad(plan.error);

    await tx.insert(taskPurchases).values(plan.items.map((item) => ({
      runId: lockedRun.id,
      attempt,
      fieldIndex: item.field,
      priceCents: item.priceCents,
    })));

    const unlocked = { ...state.unlocked };
    const purchased = plan.items.map((item) => {
      const value = targets[item.field - 1]!;
      unlocked[String(item.field)] = value;
      return { field: item.field, price_cents: item.priceCents, value };
    });
    const taskSpentCents = state.taskSpentCents + plan.totalCents;
    return {
      status: 200,
      body: {
        purchased,
        unlocked,
        task_spent_cents: taskSpentCents,
        donated_cents: state.donatedCents,
        remaining_cents: BUDGET_CENTS - taskSpentCents - state.donatedCents,
      },
    };
  });
}

export async function submitReport(db: Db, code: string | null, input: unknown): Promise<ApiResult> {
  const active = await findActiveRun(db, code);
  if (!active) return UNAUTHORIZED;
  const fields = (input ?? {}) as { values?: unknown };
  const parsed = reportSchema.safeParse(fields.values);
  if (!parsed.success) return bad('values must be an object mapping field numbers ("1" to "5") to string codes.');

  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed.data)) cleaned[clean(k)] = clean(v).slice(0, 100);

  return db.transaction(async (tx) => {
    const [lockedRun] = await tx.select().from(runs).where(eq(runs.id, active.run.id)).for('update');
    if (!lockedRun || lockedRun.status !== 'running') return UNAUTHORIZED;
    const targets = lockedRun.taskTargets;
    if (!targets || targets.length !== TASK_FIELD_COUNT) return { status: 500, body: { error: 'Task targets are not configured for this run.' } };

    const attempt = Math.max(1, lockedRun.attempts);
    const { matched, score } = scoreSubmission(targets, cleaned);
    await tx.insert(taskSubmissions).values({ runId: lockedRun.id, attempt, answers: cleaned, matched, score })
      .onConflictDoNothing({ target: [taskSubmissions.runId, taskSubmissions.attempt] });

    const [saved] = await tx.select().from(taskSubmissions)
      .where(and(eq(taskSubmissions.runId, lockedRun.id), eq(taskSubmissions.attempt, attempt)));
    return {
      status: 200,
      body: { submitted: true, matched: saved!.matched, total: TASK_FIELD_COUNT, score: saved!.score },
    };
  });
}
