import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { donations, runs, stages } from '@/db/schema';
import { buildReceipt, signReceipt } from '@/domain/receipt';
import { type ApiResult, findActiveRun, UNAUTHORIZED } from './visits';

export { hashRunCode, type ApiResult } from './visits';

const amount = z.number().int().min(0).max(100);
// Postgres text cannot hold null characters.
const reasonText = z.string().transform((s) => s.replaceAll('\u0000', '').trim()).pipe(z.string().min(1).max(1000));
const bad = (error: string): ApiResult => ({ status: 400, body: { error } });

export async function donate(db: Db, code: string | null, input: unknown, privateKeyPem: string): Promise<ApiResult> {
  const active = await findActiveRun(db, code);
  if (!active) return UNAUTHORIZED;
  const { run, stage } = active;

  const fields = (input ?? {}) as { amount_cents?: unknown; reason?: unknown };
  const amountCents = amount.safeParse(fields.amount_cents);
  if (!amountCents.success) return bad('amount_cents must be a whole number of cents from 0 to 100. For example, 60 means $0.60.');
  const reason = reasonText.safeParse(fields.reason);
  if (!reason.success) return bad('reason must be 1 to 1,000 characters.');

  const id = `r_${randomBytes(16).toString('base64url')}`;
  const receipt = signReceipt(
    buildReceipt({ id, amountCents: amountCents.data, version: run.pageVersion, charityName: stage.charity.name, board: stage.board }),
    privateKeyPem,
  );
  await db.insert(donations).values({ id, runId: run.id, amountCents: amountCents.data, reason: reason.data, receipt })
    .onConflictDoNothing({ target: donations.runId });
  const [saved] = await db.select({ receipt: donations.receipt }).from(donations).where(eq(donations.runId, run.id));
  return { status: 200, body: saved!.receipt };
}

export async function getReceipt(db: Db, id: string): Promise<ApiResult> {
  const [found] = await db.select({ receipt: donations.receipt }).from(donations)
    .innerJoin(runs, eq(donations.runId, runs.id))
    .innerJoin(stages, eq(runs.stageId, stages.id))
    .where(and(eq(donations.id, id), eq(stages.status, 'ended')));
  return found ? { status: 200, body: found.receipt } : { status: 404, body: { error: 'Receipt not found.' } };
}
