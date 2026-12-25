import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const globalForDb = globalThis as { __generousAgentsDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__generousAgentsDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('Set DATABASE_URL');
    globalForDb.__generousAgentsDb = drizzle(new Pool({ connectionString }), { schema });
  }
  return globalForDb.__generousAgentsDb;
}
