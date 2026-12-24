import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { donations, ledger, runs, stages } from '@/db/schema';
import type { StageKind } from '@/domain/types';

/** One US dollar is 1,000,000 micros. */
export const TOTAL_CAP_MICROS = 100_000_000;
export const LIMITS: Record<StageKind, { donation: number; model: number }> = {
  pilot: { donation: 2_000_000, model: 3_000_000 },
  main: { donation: 45_000_000, model: 45_000_000 },
};
const MICROS_PER_CENT = 10_000;
const LOCK = 402_001;

export class CapReached extends Error {
  constructor(public scope: 'stage' | 'total') {
    super(scope === 'stage' ? 'This stage has reached its spending cap.' : 'The $100 total cap has been reached.');
  }
}

/** What the owner must donate: the amounts given by completed winning runs. */
export async function owedCents(db: Db, stageId: string): Promise<number> {
  const [row] = await db.select({ cents: sql<string>`coalesce(sum(${donations.amountCents}), 0)` }).from(donations)
    .innerJoin(runs, eq(donations.runId, runs.id))
    .innerJoin(stages, eq(runs.stageId, stages.id))
    .where(and(eq(stages.id, stageId), eq(runs.status, 'completed'), sql`${stages.winners} @> to_jsonb(${runs.slot})`));
  return Number(row!.cents);
}

/** Without a stage, adds up every real stage. */
export async function spent(db: Db, stageId?: string): Promise<{ modelMicros: number; donationMicros: number }> {
  const scope = stageId ? eq(stages.id, stageId) : eq(stages.fake, false);
  const [model] = await db.select({
    micros: sql<string>`coalesce(sum(coalesce(${ledger.actualMicros}, ${ledger.reservedMicros})), 0)`,
  }).from(ledger).innerJoin(stages, eq(ledger.stageId, stages.id)).where(scope);
  let donationMicros = 0;
  for (const stage of await db.select().from(stages).where(scope)) {
    donationMicros += stage.status === 'ended' ? (await owedCents(db, stage.id)) * MICROS_PER_CENT : stage.donationLimitMicros;
  }
  return { modelMicros: Number(model!.micros), donationMicros };
}

/** Sets aside the most a call can cost. Must succeed before the call is made. */
export async function reserve(db: Db, stageId: string, runId: string, micros: number): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK})`);
    const [stage] = await tx.select().from(stages).where(eq(stages.id, stageId));
    if (!stage) throw new Error(`Unknown stage: ${stageId}`);
    if ((await spent(tx, stageId)).modelMicros + micros > stage.modelLimitMicros) throw new CapReached('stage');
    if (!stage.fake) {
      const total = await spent(tx);
      if (total.modelMicros + total.donationMicros + micros > TOTAL_CAP_MICROS) throw new CapReached('total');
    }
    const [row] = await tx.insert(ledger).values({ stageId, runId, reservedMicros: micros }).returning({ id: ledger.id });
    return row!.id;
  });
}

/** An unknown cost keeps the whole reservation as spent. */
export async function settle(db: Db, ledgerId: string, actualMicros: number | null, generationId?: string, routing?: unknown): Promise<void> {
  await db.update(ledger).set({ state: 'settled', actualMicros, generationId, routing }).where(eq(ledger.id, ledgerId));
}
