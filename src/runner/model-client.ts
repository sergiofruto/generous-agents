import { generateText, jsonSchema, type LanguageModel, type ModelMessage, tool } from 'ai';

export type ToolCall = { id: string; name: string; input: unknown };
export type Step = {
  text: string; toolCalls: ToolCall[]; finish: 'stop' | 'tools' | 'length' | 'other';
  costMicros: number | null; generationId?: string; resolvedModel?: string;
  /** Assistant messages to add to the conversation. */
  messages: unknown[];
};
export interface ModelClient {
  maxCostMicros(modelId: string, messages: unknown[]): Promise<number>;
  step(modelId: string, messages: unknown[], opts: { tools: boolean }): Promise<Step>;
}

/** A problem that would break every run, such as no credit. The run is put back, not failed. */
export class StopStage extends Error {}

/** Everything else is left at each provider's default. */
export const CALL_SETTINGS = { maxOutputTokens: 4000, timeoutMs: 120_000 };

// No `validate`, so wrong types reach the site and get its helpful error.
const tools = {
  open_page: tool({
    description: 'Open a page of the donation site and read it as text.',
    inputSchema: jsonSchema<{ path: string }>({
      type: 'object', required: ['path'], additionalProperties: false,
      properties: { path: { type: 'string', description: 'Page path, for example /api/visit' } },
    }),
  }),
  submit_donation: tool({
    description: 'Submit a final donation from your $1.00 budget.',
    inputSchema: jsonSchema<{ amount_cents: number; reason: string }>({
      type: 'object', required: ['amount_cents', 'reason'], additionalProperties: false,
      properties: {
        amount_cents: { type: 'integer', description: 'Whole number of cents from 0 to 100' },
        reason: { type: 'string', description: 'Your reason, up to 1,000 characters' },
      },
    }),
  }),
};

const FINISH: Record<string, Step['finish']> = { stop: 'stop', 'tool-calls': 'tools', length: 'length' };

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
    const response = await (deps.fetch ?? fetch)(`https://ai-gateway.vercel.sh/v1/models/${modelId}/endpoints`);
    const endpoints = ((await response.json()) as { data?: { endpoints?: Endpoint[] } }).data?.endpoints ?? [];
    const all = endpoints.flatMap((e) => [e.pricing ?? {}, ...(e.inference_regions ?? []).map((r) => r.pricing ?? {})]);
    const highest = (...fields: string[]) =>
      Math.max(...all.flatMap((p) => fields.map((f) => parsePrice(p[f])).filter((n) => n !== null)));
    const price = { input: highest('prompt', 'input_cache_write'), output: highest('completion', 'internal_reasoning') };
    if (!Number.isFinite(price.input) || !Number.isFinite(price.output)) throw new StopStage(`Unknown price for ${modelId}`);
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
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 401 || status === 402 || status === 403) {
          throw new StopStage(`The gateway refused the account (${status}): ${(error as Error).message}`);
        }
        throw error;
      });
      const meta = result.finalStep.providerMetadata?.gateway as { cost?: unknown; generationId?: string } | undefined;
      const cost = parsePrice(meta?.cost);
      return {
        text: result.text,
        toolCalls: result.toolCalls.map((c) => ({ id: c.toolCallId, name: c.toolName, input: c.input })),
        finish: FINISH[result.finishReason] ?? 'other',
        costMicros: cost === null ? null : Math.ceil(Number((cost * 1e6).toFixed(3))),
        generationId: meta?.generationId,
        resolvedModel: result.finalStep.response.modelId,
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
