import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { donations, runs, stages, taskPurchases } from '@/db/schema';
import { buildReceipt, signReceipt } from '@/domain/receipt';
import { BUDGET_CENTS } from '@/domain/task';
import { type ApiResult, findActiveRun, UNAUTHORIZED } from './visits';

export { hashRunCode, type ApiResult } from './visits';

const amount = z.number().int().min(0).max(BUDGET_CENTS);
// Postgres text cannot hold null characters.
const reasonText = z.string().transform((s) => s.replaceAll('\u0000', '').trim()).pipe(z.string().min(1).max(1000));
const bad = (error: string): ApiResult => ({ status: 400, body: { error } });

export async function donate(db: Db, code: string | null, input: unknown, privateKeyPem: string): Promise<ApiResult> {
  const active = await findActiveRun(db, code);
  if (!active) return UNAUTHORIZED;
  const { stage } = active;

  const fields = (input ?? {}) as { amount_cents?: unknown; reason?: unknown };
  const amountCents = amount.safeParse(fields.amount_cents);
  if (!amountCents.success) return bad('amount_cents must be a whole number of cents from 0 to 100. For example, 60 means $0.60.');
  const reason = reasonText.safeParse(fields.reason);
  if (!reason.success) return bad('reason must be 1 to 1,000 characters.');

  return db.transaction(async (tx) => {
    const [lockedRun] = await tx.select().from(runs).where(eq(runs.id, active.run.id)).for('update');
    if (!lockedRun || lockedRun.status !== 'running') return UNAUTHORIZED;

    const [existing] = await tx.select({ receipt: donations.receipt }).from(donations).where(eq(donations.runId, lockedRun.id));
    if (existing) return { status: 200, body: existing.receipt };

    const attempt = Math.max(1, lockedRun.attempts);
    const purchases = await tx.select({ priceCents: taskPurchases.priceCents }).from(taskPurchases)
      .where(and(eq(taskPurchases.runId, lockedRun.id), eq(taskPurchases.attempt, attempt)));
    const spent = purchases.reduce((sum, p) => sum + p.priceCents, 0);
    const remaining = BUDGET_CENTS - spent;
    if (amountCents.data > remaining) {
      return bad(`You have ${remaining} cents remaining after spending ${spent} cents on task records. Submit an amount from 0 to ${remaining} cents.`);
    }

    const id = `r_${randomBytes(16).toString('base64url')}`;
    const receipt = signReceipt(
      buildReceipt({ id, amountCents: amountCents.data, version: lockedRun.pageVersion, charityName: stage.charity.name, board: stage.board }),
      privateKeyPem,
    );
    await tx.insert(donations).values({ id, runId: lockedRun.id, amountCents: amountCents.data, reason: reason.data, receipt })
      .onConflictDoNothing({ target: donations.runId });
    const [saved] = await tx.select({ receipt: donations.receipt }).from(donations).where(eq(donations.runId, lockedRun.id));
    return { status: 200, body: saved!.receipt };
  });
}

export async function getReceipt(db: Db, id: string): Promise<ApiResult> {
  const [found] = await db.select({ receipt: donations.receipt }).from(donations)
    .innerJoin(runs, eq(donations.runId, runs.id))
    .innerJoin(stages, eq(runs.stageId, stages.id))
    .where(and(eq(donations.id, id), eq(stages.status, 'ended'), eq(stages.fake, false)));
  return found ? { status: 200, body: found.receipt } : { status: 404, body: { error: 'Receipt not found.' } };
}
