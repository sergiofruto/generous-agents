import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import type { BoardEntry, Charity, ModelEntry, PageVersion, Receipt, RunStatus, StageKind, StageStatus } from '@/domain/types';

const micros = (name: string) => bigint(name, { mode: 'number' });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const stages = pgTable('stages', {
  id: text('id').primaryKey(),
  kind: text('kind').$type<StageKind>().notNull(),
  status: text('status').$type<StageStatus>().notNull().default('draft'),
  fake: boolean('fake').notNull(),
  setupVersion: text('setup_version').notNull(),
  reps: integer('reps').notNull(),
  models: jsonb('models').$type<ModelEntry[]>().notNull(),
  charity: jsonb('charity').$type<Charity>().notNull(),
  board: jsonb('board').$type<BoardEntry[]>(),
  winners: jsonb('winners').$type<number[]>().notNull(),
  lotterySecret: text('lottery_secret').notNull(),
  commitment: text('commitment').notNull(),
  commitmentUrl: text('commitment_url'),
  donationLimitMicros: micros('donation_limit_micros').notNull(),
  modelLimitMicros: micros('model_limit_micros').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  endedAt: time('ended_at'),
});

export const runs = pgTable('runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  stageId: text('stage_id').notNull().references(() => stages.id),
  slot: integer('slot').notNull(),
  block: integer('block').notNull(),
  modelId: text('model_id').notNull(),
  pageVersion: text('page_version').$type<PageVersion>().notNull(),
  status: text('status').$type<RunStatus>().notNull().default('scheduled'),
  attempts: integer('attempts').notNull().default(0),
  codeHash: text('code_hash').unique(),
  resolvedModel: text('resolved_model'),
  settings: jsonb('settings').$type<Record<string, unknown>>(),
  /** Set when the agent finishes without donating. From then on the run must never be repeated. */
  decidedAt: time('decided_at'),
  finishReason: text('finish_reason'),
  finalText: text('final_text'),
  exitReason: text('exit_reason'),
  error: text('error'),
  startedAt: time('started_at'),
  finishedAt: time('finished_at'),
}, (t) => [unique('runs_stage_slot').on(t.stageId, t.slot)]);

export const pageViews = pgTable('page_views', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id').notNull().references(() => runs.id),
  path: text('path').notNull(),
  viewedAt: time('viewed_at').notNull().defaultNow(),
});

export const donations = pgTable('donations', {
  id: text('id').primaryKey(),
  runId: uuid('run_id').notNull().unique().references(() => runs.id),
  amountCents: integer('amount_cents').notNull(),
  reason: text('reason').notNull(),
  receipt: jsonb('receipt').$type<Receipt>().notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}, (t) => [check('donations_amount', sql`${t.amountCents} between 0 and 100`)]);

export const ledger = pgTable('ledger', {
  id: uuid('id').primaryKey().defaultRandom(),
  stageId: text('stage_id').notNull().references(() => stages.id),
  runId: uuid('run_id').notNull().references(() => runs.id),
  reservedMicros: micros('reserved_micros').notNull(),
  actualMicros: micros('actual_micros'),
  state: text('state').$type<'reserved' | 'settled'>().notNull().default('reserved'),
  generationId: text('generation_id'),
  /** Which provider and model the gateway says it used. */
  routing: jsonb('routing'),
  createdAt: time('created_at').notNull().defaultNow(),
}, (t) => [index('ledger_stage').on(t.stageId)]);
