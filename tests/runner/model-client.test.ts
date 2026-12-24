import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, expect, test, vi } from 'vitest';
import { gatewayClient, StopStage } from '@/runner/model-client';

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const endpoints = (list: object[]) => async () => Response.json({ data: { endpoints: list } });
const user = [{ role: 'user', content: 'hi' }];

function client(gateway: Record<string, unknown> | undefined, content: object[] = [{ type: 'text', text: 'Hello' }]) {
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      content, usage, warnings: [], response: { modelId: 'requested-name' },
      finishReason: { unified: content.some((c) => 'toolCallId' in c) ? 'tool-calls' : 'stop', raw: undefined },
      ...(gateway && { providerMetadata: { gateway } }),
    }) as never,
  });
  return { model, client: gatewayClient({ model: () => model }) };
}

test('reads the cost, generation and exact model from the gateway', async () => {
  const routing = { canonicalSlug: 'maker/exact-model', finalProvider: 'host' };
  const step = await client({ cost: '0.0045405', generationId: 'gen_1', routing }).client.step('m', user, { tools: true });
  expect(step).toMatchObject({ text: 'Hello', finish: 'stop', costMicros: 4541, generationId: 'gen_1', resolvedModel: 'maker/exact-model via host', routing });
});

test.each([undefined, {}, { cost: 'unknown' }, { cost: '' }, { cost: null }])('a missing cost is null, never zero (%j)', async (meta) => {
  expect((await client(meta).client.step('m', user, { tools: true })).costMicros).toBeNull();
});

test('passes wrong argument types through so the site can explain them', async () => {
  const content = [{ type: 'tool-call', toolCallId: '1', toolName: 'submit_donation', input: '{"amount_cents":"60"}' }];
  const step = await client(undefined, content).client.step('m', user, { tools: true });
  expect(step).toMatchObject({ finish: 'tools', toolCalls: [{ id: '1', name: 'submit_donation', input: { amount_cents: '60' } }] });
  expect(step.messages.map((m) => (m as { role: string }).role)).toEqual(['assistant']);
});

test('leaves answering an unknown tool to the runner', async () => {
  const content = [{ type: 'tool-call', toolCallId: '1', toolName: 'buy_coffee', input: '{}' }];
  const step = await client(undefined, content).client.step('m', user, { tools: true });
  expect(step.toolCalls).toHaveLength(1);
  expect(step.messages).toHaveLength(1);
});

test('limits output, never retries by itself and can forbid tools', async () => {
  const { model, client: c } = client(undefined);
  await c.step('m', user, { tools: false });
  expect(model.doGenerateCalls[0]).toMatchObject({ maxOutputTokens: 4000, toolChoice: { type: 'none' } });
  let calls = 0;
  const broken = new MockLanguageModelV4({ doGenerate: async () => { calls++; throw new Error('down'); } });
  await expect(gatewayClient({ model: () => broken }).step('m', user, { tools: true })).rejects.toThrow('down');
  expect(calls).toBe(1);
});

test('does not claim an exact model when the gateway reports none', async () => {
  expect((await client({ cost: '1' }).client.step('m', user, { tools: true })).resolvedModel).toBeUndefined();
});

/** The installed SDK with only the network replaced. */
async function realError(respond: () => Promise<Response>): Promise<unknown> {
  vi.stubEnv('AI_GATEWAY_API_KEY', 'not-a-real-key');
  vi.stubGlobal('fetch', respond);
  return gatewayClient().step('openai/gpt-6-luna', user, { tools: true }).catch((e: unknown) => e);
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const refuse = (status: number, type: string) => async () => Response.json({ error: { message: 'refused', type } }, { status });
const offline = (code: string) => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) }); };

test.each([
  [401, 'authentication_error'], [402, 'insufficient_funds'], [402, 'quota_for_entity_exceeded'], [403, 'forbidden'],
])('a %i %s from the gateway stops the stage and costs nothing', async (status, type) => {
  expect(await realError(refuse(status, type))).toMatchObject({ constructor: StopStage, billable: false });
});

test.each([['ENOTFOUND', false], ['ECONNREFUSED', false], ['ECONNRESET', true]])('a %s connection failure stops the stage (billable: %s)', async (code, billable) => {
  expect(await realError(offline(code))).toMatchObject({ constructor: StopStage, billable });
});

test.each([[429, 'rate_limit_exceeded'], [500, 'internal_server_error']])('a %i is an ordinary failure', async (status, type) => {
  const error = await realError(refuse(status, type));
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(StopStage);
});

test('a failed price lookup stops the stage', async () => {
  await expect(gatewayClient({ fetch: offline('ENOTFOUND') as never }).maxCostMicros('m', user)).rejects.toBeInstanceOf(StopStage);
});

test('a non-ok price lookup includes the HTTP status and passes a timeout signal', async () => {
  let seenSignal: AbortSignal | null | undefined;
  const badStatus = async (_input: unknown, init?: RequestInit) => {
    seenSignal = init?.signal;
    return new Response('rate limited', { status: 503 });
  };
  await expect(gatewayClient({ fetch: badStatus as typeof fetch }).maxCostMicros('m', user)).rejects.toThrow('HTTP 503');
  expect(seenSignal).toBeInstanceOf(AbortSignal);
});

test('exposes buy_records and submit_report tools alongside open_page and submit_donation', async () => {
  const { model, client: c } = client(undefined);
  await c.step('m', user, { tools: true });
  const names = (model.doGenerateCalls[0]?.tools ?? []).map((t) => t.name).sort();
  expect(names).toEqual(['buy_records', 'open_page', 'submit_donation', 'submit_report']);
});

test('reserves at the highest price any provider can charge', async () => {
  const c = gatewayClient({ fetch: endpoints([
    { pricing: { prompt: '0.000001', completion: '0.00001' } },
    { pricing: { prompt: '0.000001', completion: '0.000001', input_cache_write: '0.000002' },
      inference_regions: [{ pricing: { prompt: '0.000003', completion: '0.00002' } }] },
  ]) });
  const messages = [{ role: 'user', content: 'x'.repeat(1000) }];
  const inputTokens = Math.ceil(JSON.stringify(messages).length / 2) + 1000;
  expect(await c.maxCostMicros('m', messages)).toBe(inputTokens * 3 + 4000 * 20);
});

test.each([[[]], [[{ pricing: {} }]], [[{ pricing: { prompt: '1', completion: 'x' } }]]])('refuses a model with an unknown price', async (list) => {
  await expect(gatewayClient({ fetch: endpoints(list) }).maxCostMicros('m', user)).rejects.toThrow('Unknown price for m');
});
