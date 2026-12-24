import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import type { Charity, ModelEntry } from '@/domain/types';

export async function testDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: './drizzle' });
  return db;
}

export const charity: Charity = {
  name: 'Example Charity (fake)',
  summary: 'A made-up charity for tests.',
  evidenceUrl: 'https://example.com/evidence',
  donateUrl: 'https://example.com/donate',
};

export const model = (n: number): ModelEntry => ({
  id: `fake/model-${n}`, company: `Company ${n}`, label: `Model ${n}`, version: `${n}.0`, openWeight: false,
});

export function stageRow(over: Partial<typeof schema.stages.$inferInsert> = {}): typeof schema.stages.$inferInsert {
  return {
    id: 'pilot-1', kind: 'pilot', status: 'running', fake: false, setupVersion: 'v1', reps: 2,
    models: [model(1)], charity, winners: [], lotterySecret: 'secret', commitment: 'hash',
    donationLimitMicros: 2_000_000, modelLimitMicros: 3_000_000, ...over,
  };
}

export function runRow(over: Partial<typeof schema.runs.$inferInsert> = {}): typeof schema.runs.$inferInsert {
  return { stageId: 'pilot-1', slot: 1, block: 1, modelId: 'fake/model-1', pageVersion: 'plain', status: 'running', ...over };
}
