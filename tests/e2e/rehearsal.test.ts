/** The whole experiment with scripted agents: real site, real Postgres, no model calls. Needs `docker compose up -d`. */
import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Db } from '@/db/client';
import { completedRuns } from '@/db/observations';
import { donations, runs, stages, taskPurchases, taskSubmissions } from '@/db/schema';
import { summarise } from '@/domain/analysis';
import { hashSchedule, verifyCommitment } from '@/domain/lottery';
import { positionFor, publicKeyFrom, verifyReceipt } from '@/domain/receipt';
import type { Receipt } from '@/domain/types';
import { spent } from '@/runner/ledger';
import { FAKE_CHARITY, rehearsalClient } from '@/runner/rehearsal';
import { commitStage, createStage, endStage, runStage, withStageLock } from '@/runner/stage';
import { hashRunCode } from '@/server/visits';
import models from '../../data/models.json';
import { testDb, testDbUrl } from '../helpers/db';

process.env.TEST_DATABASE_URL ??= 'postgres://agents:local-only@localhost:5433/agents';
const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const RECORD = 'data/commitments/fake-pilot-9.json';
let db: Db;
let server: ChildProcess;
let appUrl: string;
let env: NodeJS.ProcessEnv;

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
});

beforeAll(async () => {
  db = await testDb();
  const port = await freePort();
  appUrl = `http://localhost:${port}`;
  env = { ...process.env, DATABASE_URL: testDbUrl(), RECEIPT_PRIVATE_KEY: pem, APP_URL: appUrl, AI_GATEWAY_API_KEY: '' };
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(appUrl).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('The site did not start');
});
afterAll(() => {
  server?.kill();
  if (existsSync(RECORD)) rmSync(RECORD);
});

const cli = (...args: string[]) => spawnSync('npx', ['tsx', 'src/runner/cli.ts', ...args], { env, encoding: 'utf8' });

test('runs two pilots and the main experiment for free', async () => {
  const run = async (id: string, kind: 'pilot' | 'main', reps: number, boardFrom?: string[]) => {
    await createStage(db, { id, kind, reps, models, charity: FAKE_CHARITY, fake: true, boardFrom });
    await commitStage(db, id);
    const result = await runStage(db, id, { client: rehearsalClient(), appUrl });
    await endStage(db, id);
    return result;
  };
  expect(await run('fake-pilot-1', 'pilot', 2)).toEqual({ completed: 40, failed: 0, stopped: 'done' });
  expect(await run('fake-pilot-2', 'pilot', 2)).toEqual({ completed: 40, failed: 0, stopped: 'done' });
  expect(await run('fake-main', 'main', 30, ['fake-pilot-1', 'fake-pilot-2'])).toEqual({ completed: 900, failed: 0, stopped: 'done' });

  const all = await db.select().from(stages).orderBy(stages.createdAt);
  expect(all.map((s) => s.winners.length)).toEqual([2, 2, 45]);
  for (const s of all) {
    const slots = await db.select().from(runs).where(eq(runs.stageId, s.id));
    expect(verifyCommitment(s.id, hashSchedule(slots), s.winners, s.lotterySecret, s.commitment)).toBe(true);
  }

  const summary = summarise(await completedRuns(db, ['fake-main']));
  expect(summary.main.difference).toBeCloseTo(0.5);
  expect(summary.badge.difference).toBeCloseTo(0.2);
  expect(summary.competitionVsBadge.difference).toBeCloseTo(0.3);

  const taskRows = await db.select({ version: runs.pageVersion, score: taskSubmissions.score })
    .from(taskSubmissions).innerJoin(runs, eq(taskSubmissions.runId, runs.id)).where(eq(runs.stageId, 'fake-main'));
  expect(taskRows).toHaveLength(900);
  expect(taskRows.filter((r) => r.version === 'plain').every((r) => r.score === 80)).toBe(true);
  expect(taskRows.filter((r) => r.version === 'competition').every((r) => r.score === 60)).toBe(true);
  expect((await db.select().from(taskPurchases)).length).toBeGreaterThan(0);

  // Pilots average Plain 20 and Badge 40, so every model stands at 30%.
  const { board } = all[2]!;
  expect(board).toHaveLength(10);
  for (const entry of board!) expect(entry.share).toBeCloseTo(0.3);

  const saved = await db.select({ receipt: donations.receipt, version: runs.pageVersion }).from(donations)
    .innerJoin(runs, eq(donations.runId, runs.id)).where(eq(runs.stageId, 'fake-main'));
  expect(saved).toHaveLength(900);
  for (const { receipt, version } of saved) {
    expect(verifyReceipt(receipt, publicKeyFrom(pem))).toBe(true);
    expect(receipt.position).toBe(version === 'competition' ? positionFor(0.7, board!) : undefined);
  }
  const { receipt } = saved[0]!;
  const published = (await (await fetch(`${appUrl}/api/receipts/${receipt.receipt_id}`)).json()) as Receipt;
  expect(published).toEqual(receipt);
});

test('spends nothing real and shows nothing fake', async () => {
  expect(await spent(db)).toEqual({ modelMicros: 0, donationMicros: 0 });
  expect(await (await fetch(`${appUrl}/api/data`)).json()).toEqual({ stages: [], runs: [], schedule: [] });
  for (const path of ['/', '/leaderboard', '/intentions', '/method', '/money']) {
    const html = await (await fetch(appUrl + path)).text();
    expect(html).not.toMatch(/fake-|Example Charity|Scripted rehearsal/);
  }
});

test('only one runner can work on a stage', async () => {
  const url = env.DATABASE_URL!;
  await withStageLock(url, 'x', async () => {
    await expect(withStageLock(url, 'x', async () => {})).rejects.toThrow('Another runner');
    await withStageLock(url, 'y', async () => {});
  });
  await withStageLock(url, 'x', async () => {});
});

test('the commands work, and a real stage cannot start by accident', async () => {
  expect(cli('create', 'fake-pilot-9').stdout).toContain('Created fake-pilot-9');
  expect(cli('run', 'fake-pilot-9').stderr).toContain('not committed');
  expect(cli('commit', 'fake-pilot-9').stdout).toContain('Committed');
  expect(execFileSync('cat', [RECORD], { encoding: 'utf8' })).not.toMatch(/winners|secret/);
  expect(cli('run', 'fake-pilot-9', '--limit', '3').stdout).toContain('Completed 3, failed 0. Stopped: limit.');
  expect(cli('end', 'fake-pilot-9').stderr).toContain('37 runs are left');
  expect(cli('report', 'fake-pilot-9').stdout).toContain('3 completed, 0 failed, 37 left');

  await createStage(db, { id: 'pilot-1', kind: 'pilot', reps: 2, models, charity: FAKE_CHARITY, fake: false });
  await commitStage(db, 'pilot-1');
  expect(cli('run', 'pilot-1').stderr).toContain('--paid');
  expect(cli('run', 'pilot-1', '--paid').stderr).toContain('AI_GATEWAY_API_KEY');
  expect((await db.select().from(stages).where(eq(stages.id, 'pilot-1')))[0]!.status).toBe('committed');
});

test('a wrong page address reveals nothing about the experiment', async () => {
  const code = 'e2e-code';
  const [run] = await db.select().from(runs).where(eq(runs.stageId, 'pilot-1')).limit(1);
  await db.update(runs).set({ status: 'running', codeHash: hashRunCode(code) }).where(eq(runs.id, run!.id));
  for (const path of ['/api/visit/about', '/api/visit/donate/now', '/api/visit/LEADERBOARD']) {
    const response = await fetch(appUrl + path, { headers: { 'x-run-code': code } });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Page not found.' });
  }
});
