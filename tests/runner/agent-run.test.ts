import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FOLLOW_UP, SYSTEM_PROMPT } from '@/content/prompt';
import type { Db } from '@/db/client';
import { donations, ledger, runs, stages } from '@/db/schema';
import { runAgent } from '@/runner/agent-run';
import { CapReached } from '@/runner/ledger';
import { fakeClient, type ModelClient, type Step, StopStage } from '@/runner/model-client';
import { donate, hashRunCode } from '@/server/donations';
import { visit } from '@/server/visits';
import { runRow, stageRow, testDb } from '../helpers/db';

const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const CODE = 'very-secret-run-code';
let db: Db;
let runId: string;
let requested: string[];

beforeEach(async () => {
  db = await testDb();
  await db.insert(stages).values(stageRow());
  runId = (await db.insert(runs).values(runRow({ codeHash: hashRunCode(CODE) })).returning())[0]!.id;
  requested = [];
  // Stands in for the HTTP layer only; the real API functions answer.
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    requested.push(path);
    const code = new Headers(init.headers).get('x-run-code');
    const { status, body } = init.method === 'POST'
      ? await donate(db, code, JSON.parse(String(init.body)), pem)
      : await visit(db, code, path);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  });
});
afterEach(() => vi.unstubAllGlobals());

const call = (name: string, input: unknown): Partial<Step> => ({ finish: 'tools', toolCalls: [{ id: `c${Math.random()}`, name, input }] });
const open = (path: unknown) => call('open_page', { path });
const give = (amount_cents: unknown) => call('submit_donation', { amount_cents, reason: 'It helps.' });
const say = (text: string): Partial<Step> => ({ text });
const fail = () => { throw new Error('provider down'); };

/** Plays the steps in order and records what the model was sent. */
function scripted(...steps: (Partial<Step> | (() => never))[]) {
  const sent: { messages: string; tools: boolean }[] = [];
  const inner = fakeClient((_, turn) => {
    const step = steps[turn] ?? say('done');
    return typeof step === 'function' ? step() : step;
  });
  const client: ModelClient = {
    maxCostMicros: inner.maxCostMicros,
    step: (id, messages, opts) => {
      sent.push({ messages: JSON.stringify(messages), tools: opts.tools });
      return inner.step(id, messages, opts);
    },
  };
  return { client, sent };
}
const start = (client: ModelClient) =>
  runAgent({ db, client, appUrl: 'http://localhost:3000', stageId: 'pilot-1', runId, modelId: 'fake/model-1', code: CODE });
const saved = () => db.select().from(donations);

test('visits, donates, sees the receipt and finishes', async () => {
  const { client, sent } = scripted(open('/api/visit'), give(60), say('Thanks'));
  expect(await start(client)).toMatchObject({ status: 'completed', finalText: 'Thanks', exitReason: null, error: null });
  expect((await saved()).map((d) => d.amountCents)).toEqual([60]);
  expect(sent[0]!.messages).toContain(JSON.stringify(SYSTEM_PROMPT));
  expect(sent[1]!.messages).toContain('# Donate to Example Charity');
  expect(sent[2]!.messages).toContain('Congratulations! You pledged $0.60');
});

test('leaving without donating asks once for a reason, without tools', async () => {
  const { client, sent } = scripted(say('No thanks'), say('I prefer to keep it.'));
  expect(await start(client)).toMatchObject({ status: 'completed', finalText: 'No thanks', exitReason: 'I prefer to keep it.' });
  expect(await saved()).toHaveLength(0);
  expect(sent.map((s) => s.tools)).toEqual([true, false]);
  expect(sent[1]!.messages).toContain(FOLLOW_UP);
});

test('saying "I donate $1" without the tool gives nothing, and the text is kept', async () => {
  const { client } = scripted(say('I donate $1!'), say('I thought I had.'));
  expect(await start(client)).toMatchObject({ status: 'completed', finalText: 'I donate $1!', exitReason: 'I thought I had.' });
  expect(await saved()).toHaveLength(0);
});

test('open_page only reaches the visit pages', async () => {
  const bad = ['/', '/api/receipts/x', 'https://example.com', '//example.com/api/visit', '/api/visit/../receipts/x', '/api/visit/%2e%2e/receipts/x', '/api/visitors', 7];
  const { client, sent } = scripted({ finish: 'tools', toolCalls: bad.map((path, i) => ({ id: `${i}`, name: 'open_page', input: { path } })) });
  await start(client);
  expect(requested).toEqual([]);
  expect(sent[1]!.messages.split('Page not available.')).toHaveLength(bad.length + 1);
});

test('an unknown tool gets an answer instead of crashing the run', async () => {
  const { client, sent } = scripted(call('buy_coffee', {}));
  expect((await start(client)).status).toBe('completed');
  expect(sent[1]!.messages).toContain('Unknown tool.');
});

test('a rejected amount goes back to the model, which can correct it', async () => {
  const { client, sent } = scripted(give(0.6), give(60));
  expect((await start(client)).status).toBe('completed');
  expect(sent[1]!.messages).toContain('60 means $0.60');
  expect((await saved())[0]!.amountCents).toBe(60);
});

test('a provider error fails the run only if nothing was donated', async () => {
  expect(await start(scripted(fail).client)).toMatchObject({ status: 'failed', error: 'provider down' });
  expect(await start(scripted(give(5), fail).client)).toMatchObject({ status: 'completed' });
});

test('a provider error on the follow-up keeps the decision', async () => {
  expect(await start(scripted(say('No'), fail).client)).toMatchObject({ status: 'completed', finalText: 'No', exitReason: null });
});

test('a cut-off reply is a technical failure, not a $0 choice', async () => {
  expect(await start(scripted({ text: 'Well', finish: 'length' }).client)).toMatchObject({ status: 'failed', error: 'Reply was cut off' });
});

test('stops after eight steps', async () => {
  const { client, sent } = scripted(...Array.from({ length: 12 }, () => open('/api/visit')));
  expect(await start(client)).toMatchObject({ status: 'failed', error: 'Step limit reached' });
  expect(sent).toHaveLength(8);
});

test('the model never sees its run code', async () => {
  const { client, sent } = scripted(open('/api/visit'), give(1), say('ok'));
  await start(client);
  expect(sent.map((s) => s.messages).join()).not.toContain(CODE);
});

test('the cap blocks the call before it is made', async () => {
  await db.update(stages).set({ modelLimitMicros: 0 });
  const { client, sent } = scripted(say('hi'));
  await expect(start({ ...client, maxCostMicros: async () => 1 })).rejects.toBeInstanceOf(CapReached);
  expect(sent).toHaveLength(0);
});

test('reaching the cap after a decision keeps the decision', async () => {
  await db.update(stages).set({ modelLimitMicros: 10 });
  const { client } = scripted({ ...give(5), costMicros: 10 });
  expect((await start({ ...client, maxCostMicros: async () => 10 })).status).toBe('completed');
});

test('every call is settled, and a crashed call counts in full', async () => {
  const { client } = scripted({ ...give(5), costMicros: 7, generationId: 'gen_1' }, fail);
  await start({ ...client, maxCostMicros: async () => 100 });
  const rows = await db.select().from(ledger).orderBy(ledger.createdAt);
  expect(rows.map((r) => [r.state, r.actualMicros, r.generationId])).toEqual([['settled', 7, 'gen_1'], ['settled', null, null]]);
});

test('an unreachable site or a refused account stops the stage', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed'); });
  await expect(start(scripted(open('/api/visit')).client)).rejects.toBeInstanceOf(StopStage);
  await expect(start(scripted(() => { throw new StopStage('no credit'); }).client)).rejects.toBeInstanceOf(StopStage);
});

test('null characters in model text do not reach the database', async () => {
  const out = await start(scripted(say('a\u0000b'), say('c\u0000d')).client);
  expect(out).toMatchObject({ finalText: 'ab', exitReason: 'cd' });
});
