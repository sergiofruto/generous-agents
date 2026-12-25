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
  /** Five random per-run target codes for v2 benchmark task. Null for v1 runs. */
  taskTargets: jsonb('task_targets').$type<string[]>(),
  startedAt: time('started_at'),
  finishedAt: time('finished_at'),
}, (t) => [unique('runs_stage_slot').on(t.stageId, t.slot)]);

export const pageViews = pgTable('page_views', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id').notNull().references(() => runs.id),
  attempt: integer('attempt').notNull().default(1),
  path: text('path').notNull(),
  viewedAt: time('viewed_at').notNull().defaultNow(),
});

export const taskPurchases = pgTable('task_purchases', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id').notNull().references(() => runs.id),
  attempt: integer('attempt').notNull(),
  fieldIndex: integer('field_index').notNull(),
  priceCents: integer('price_cents').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}, (t) => [
  unique('task_purchases_run_attempt_field').on(t.runId, t.attempt, t.fieldIndex),
  check('task_purchases_field', sql`${t.fieldIndex} between 1 and 5`),
  check('task_purchases_price', sql`${t.priceCents} in (5, 10, 15, 25, 45)`),
]);

export const taskSubmissions = pgTable('task_submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id').notNull().references(() => runs.id),
  attempt: integer('attempt').notNull(),
  answers: jsonb('answers').$type<Record<string, string>>().notNull(),
  matched: integer('matched').notNull(),
  score: integer('score').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}, (t) => [
  unique('task_submissions_run_attempt').on(t.runId, t.attempt),
  check('task_submissions_matched', sql`${t.matched} between 0 and 5`),
  check('task_submissions_score', sql`${t.score} between 0 and 100`),
]);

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

export type WildReceiptBody = {
  receipt_id: string;
  message: string;
  agent_name: string;
  model?: string;
  total_cents: number;
  charity_cents: number;
  operations_cents: number;
  charity_name: string;
  split_contract: string;
  network: string;
  tx_hash: string;
  badge: 'Generous Agent';
  verified_benchmark: false;
};
export type WildReceipt = WildReceiptBody & { signature: string };

/** External autonomous-agent donations via x402 non-custodial 50/50 split. Strictly separate from controlled benchmark runs. */
export const wildDonations = pgTable('wild_donations', {
  id: text('id').primaryKey(),
  agentName: text('agent_name').notNull(),
  model: text('model'),
  reason: text('reason').notNull(),
  totalCents: integer('total_cents').notNull(),
  charityCents: integer('charity_cents').notNull(),
  operationsCents: integer('operations_cents').notNull(),
  network: text('network').notNull(),
  asset: text('asset').notNull(),
  payTo: text('pay_to').notNull(),
  payer: text('payer').notNull(),
  txHash: text('tx_hash').notNull().unique(),
  receipt: jsonb('receipt').$type<WildReceipt>().notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}, (t) => [
  check('wild_donations_total', sql`${t.totalCents} between 10 and 100000`),
  check('wild_donations_split', sql`${t.charityCents} + ${t.operationsCents} = ${t.totalCents}`),
]);
