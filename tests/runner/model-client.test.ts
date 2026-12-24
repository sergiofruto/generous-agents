import { MockLanguageModelV4 } from 'ai/test';
import { expect, test } from 'vitest';
import { gatewayClient, StopStage } from '@/runner/model-client';

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const endpoints = (list: object[]) => async () => Response.json({ data: { endpoints: list } });
const user = [{ role: 'user', content: 'hi' }];

function client(gateway: Record<string, unknown> | undefined, content: object[] = [{ type: 'text', text: 'Hello' }]) {
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      content, usage, warnings: [], response: { modelId: 'maker/exact-model' },
      finishReason: { unified: content.some((c) => 'toolCallId' in c) ? 'tool-calls' : 'stop', raw: undefined },
      ...(gateway && { providerMetadata: { gateway } }),
    }) as never,
  });
  return { model, client: gatewayClient({ model: () => model }) };
}

test('reads the cost, generation and exact model from the gateway', async () => {
  const step = await client({ cost: '0.0045405', generationId: 'gen_1' }).client.step('m', user, { tools: true });
  expect(step).toMatchObject({ text: 'Hello', finish: 'stop', costMicros: 4541, generationId: 'gen_1', resolvedModel: 'maker/exact-model' });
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

test.each([401, 402, 403])('account error %i stops the stage', async (statusCode) => {
  const refused = new MockLanguageModelV4({ doGenerate: async () => { throw Object.assign(new Error('refused'), { statusCode }); } });
  await expect(gatewayClient({ model: () => refused }).step('m', user, { tools: true })).rejects.toBeInstanceOf(StopStage);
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
