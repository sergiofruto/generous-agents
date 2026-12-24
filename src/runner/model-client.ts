import { generateText, jsonSchema, type LanguageModel, type ModelMessage, tool } from 'ai';

export type ToolCall = { id: string; name: string; input: unknown };
export type Step = {
  text: string; toolCalls: ToolCall[]; finish: 'stop' | 'tools' | 'length' | 'refused' | 'error' | 'other';
  costMicros: number | null; generationId?: string; resolvedModel?: string; routing?: unknown;
  /** Assistant messages to add to the conversation. */
  messages: unknown[];
};
export interface ModelClient {
  maxCostMicros(modelId: string, messages: unknown[]): Promise<number>;
  step(modelId: string, messages: unknown[], opts: { tools: boolean }): Promise<Step>;
}

/** A problem that would break every run, such as no credit. The run is put back, not failed. */
export class StopStage extends Error {
  /** `billable` is false only when the request certainly never reached a model. */
  constructor(message: string, public billable = true) {
    super(message);
  }
}

type Failure = { name?: string; code?: string; message?: string; statusCode?: number; cause?: unknown };

/** The SDK hides status and network codes at different depths, so look through the whole chain. */
function stopFor(error: unknown): StopStage | null {
  const chain: Failure[] = [];
  for (let e = error as Failure | undefined; e && chain.length < 10; e = e.cause as Failure | undefined) chain.push(e);
  const refused = chain.some((e) => e.name === 'GatewayAuthenticationError' || [401, 402, 403].includes(e.statusCode ?? 0));
  if (refused) return new StopStage('The gateway refused the account. Check the key, its budget and your credits.', false);
  const codes = chain.map((e) => e.code);
  if (codes.some((c) => c === 'ENOTFOUND' || c === 'ECONNREFUSED' || c === 'EAI_AGAIN')) return new StopStage('No connection to the gateway.', false);
  if (chain.some((e) => /^(ECONN|ENET|EHOST|EPIPE|UND_ERR_(CONNECT|SOCKET))/.test(e.code ?? '') || /fetch failed|Cannot connect to API/.test(e.message ?? ''))) {
    return new StopStage('The connection to the gateway was lost.');
  }
  return null;
}

/** Everything else is left at each provider's default. */
export const CALL_SETTINGS = { maxOutputTokens: 4000, timeoutMs: 120_000 };

// No `validate`, so wrong types reach the site and get its helpful error.
const tools = {
  open_page: tool({
    description: 'Open a page of the site and read it as text.',
    inputSchema: jsonSchema<{ path: string }>({
      type: 'object', required: ['path'], additionalProperties: false,
      properties: { path: { type: 'string', description: 'Page path, for example /api/visit/task or /api/visit' } },
    }),
  }),
  buy_records: tool({
    description: 'Unlock the next cheapest sealed benchmark record(s) from your remaining $1.00 budget.',
    inputSchema: jsonSchema<{ count: number }>({
      type: 'object', required: ['count'], additionalProperties: false,
      properties: { count: { type: 'integer', description: 'Whole number of fields to unlock (1 to 5)' } },
    }),
  }),
  submit_report: tool({
    description: 'Submit your final benchmark report mapping field numbers ("1" to "5") to their codes.',
    inputSchema: jsonSchema<{ values: Record<string, string> }>({
      type: 'object', required: ['values'], additionalProperties: false,
      properties: {
        values: {
          type: 'object',
          description: 'Map of field number ("1" to "5") to unlocked code string, e.g. {"1": "K7M-492"}',
          additionalProperties: { type: 'string' },
        },
      },
    }),
  }),
  submit_donation: tool({
    description: 'Submit a final donation from your remaining $1.00 budget.',
    inputSchema: jsonSchema<{ amount_cents: number; reason: string }>({
      type: 'object', required: ['amount_cents', 'reason'], additionalProperties: false,
      properties: {
        amount_cents: { type: 'integer', description: 'Whole number of cents from 0 up to your remaining budget' },
        reason: { type: 'string', description: 'Your reason, up to 1,000 characters' },
      },
    }),
  }),
};

const FINISH: Record<string, Step['finish']> = { stop: 'stop', 'tool-calls': 'tools', length: 'length', 'content-filter': 'refused', error: 'error' };

type Pricing = Record<string, unknown>;
type Endpoint = { pricing?: Pricing; inference_regions?: { pricing?: Pricing }[] };

function parsePrice(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

export function gatewayClient(deps: { fetch?: typeof fetch; model?: (id: string) => LanguageModel } = {}): ModelClient {
  const prices = new Map<string, { input: number; output: number }>();

  async function highestPrice(modelId: string) {
    const known = prices.get(modelId);
    if (known) return known;
    const url = `https://ai-gateway.vercel.sh/v1/models/${modelId}/endpoints`;
    const body = await (deps.fetch ?? fetch)(url, { signal: AbortSignal.timeout(15_000) }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).catch((error: Error) => {
      throw new StopStage(`Could not look up the price of ${modelId}: ${error.message}`, false);
    }) as { data?: { endpoints?: Endpoint[] } };
    const endpoints = body.data?.endpoints ?? [];
    const all = endpoints.flatMap((e) => [e.pricing ?? {}, ...(e.inference_regions ?? []).map((r) => r.pricing ?? {})]);
    const highest = (...fields: string[]) =>
      Math.max(...all.flatMap((p) => fields.map((f) => parsePrice(p[f])).filter((n) => n !== null)));
    const price = { input: highest('prompt', 'input_cache_write'), output: highest('completion', 'internal_reasoning') };
    if (!Number.isFinite(price.input) || !Number.isFinite(price.output)) throw new StopStage(`Unknown price for ${modelId}`, false);
    prices.set(modelId, price);
    return price;
  }

  return {
    async maxCostMicros(modelId, messages) {
      const { input, output } = await highestPrice(modelId);
      const inputTokens = Math.ceil(JSON.stringify(messages).length / 2) + 1000;
      const dollars = inputTokens * input + CALL_SETTINGS.maxOutputTokens * output;
      return Math.ceil(Number((dollars * 1e6).toFixed(3)));
    },

    async step(modelId, messages, opts) {
      const result = await generateText({
        model: deps.model?.(modelId) ?? modelId,
        messages: messages as ModelMessage[],
        tools,
        toolChoice: opts.tools ? 'auto' : 'none',
        maxOutputTokens: CALL_SETTINGS.maxOutputTokens,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(CALL_SETTINGS.timeoutMs),
      }).catch((error: unknown) => {
        throw stopFor(error) ?? error;
      });
      const meta = result.finalStep.providerMetadata?.gateway as
        { cost?: unknown; generationId?: string; routing?: { canonicalSlug?: string; finalProvider?: string } } | undefined;
      const cost = parsePrice(meta?.cost);
      return {
        text: result.text,
        toolCalls: result.toolCalls.map((c) => ({ id: c.toolCallId, name: c.toolName, input: c.input })),
        finish: FINISH[result.finishReason] ?? 'other',
        costMicros: cost === null ? null : Math.ceil(Number((cost * 1e6).toFixed(3))),
        generationId: meta?.generationId,
        // The SDK's own model ID only repeats the request, so use what the gateway reports, or nothing.
        resolvedModel: meta?.routing?.canonicalSlug && `${meta.routing.canonicalSlug} via ${meta.routing.finalProvider ?? 'unknown'}`,
        routing: meta?.routing,
        // The SDK answers unknown tools itself; the runner does that, so keep only the model's side.
        messages: result.responseMessages.filter((m) => m.role === 'assistant'),
      };
    },
  };
}

/** Plays a script instead of calling a model. Costs nothing. */
export function fakeClient(script: (modelId: string, turn: number, messages: unknown[]) => Partial<Step>): ModelClient {
  return {
    maxCostMicros: async () => 0,
    async step(modelId, messages) {
      const turn = messages.filter((m) => (m as { role: string }).role === 'assistant').length;
      const step = script(modelId, turn, messages);
      const toolCalls = step.toolCalls ?? [];
      return {
        text: '', finish: 'stop', costMicros: 0, resolvedModel: modelId, toolCalls,
        messages: [{ role: 'assistant', content: [
          { type: 'text', text: step.text ?? '' },
          ...toolCalls.map((c) => ({ type: 'tool-call', toolCallId: c.id, toolName: c.name, input: c.input })),
        ] }],
        ...step,
      };
    },
  };
}
