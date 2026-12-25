import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle as drizzleNode } from 'drizzle-orm/node-postgres';
import { migrate as migrateNode } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';
import { afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import type { Charity, ModelEntry } from '@/domain/types';

let shared: Promise<Db> | undefined;
let url: string | undefined;
let cleanUp: (() => Promise<void>) | undefined;
// Registered while the file loads: a hook added inside beforeEach would never run.
afterAll(() => cleanUp?.());

/** In-memory by default. With TEST_DATABASE_URL, a new database on that real Postgres server. */
async function createDb(): Promise<Db> {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) {
    const db = drizzle(new PGlite(), { schema });
    await migrate(db, { migrationsFolder: './drizzle' });
    return db;
  }
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: server });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const target = new URL(server);
  target.pathname = `/${name}`;
  url = target.href;
  const pool = new Pool({ connectionString: url });
  // Dropping the database closes connections that are still shutting down.
  pool.on('error', () => {});
  pool.on('connect', (client) => client.on('error', () => {}));
  const db = drizzleNode(pool, { schema });
  await migrateNode(db, { migrationsFolder: './drizzle' });
  cleanUp = async () => {
    await pool.end();
    await admin.query(`drop database ${name} with (force)`);
    await admin.end();
  };
  return db;
}

export function testDbUrl(): string {
  if (!url) throw new Error('Only a real Postgres database has an address');
  return url;
}

/** One database per test file, emptied on every call. */
export async function testDb(): Promise<Db> {
  const db = await (shared ??= createDb());
  await db.execute(sql`truncate wild_donations, ledger, donations, task_submissions, task_purchases, page_views, runs, stages`);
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
