import { eq } from 'drizzle-orm';
import { FOLLOW_UP, SYSTEM_PROMPT } from '@/content/prompt';
import type { Db } from '@/db/client';
import { donations } from '@/db/schema';
import { CapReached, reserve, settle } from './ledger';
import { type ModelClient, type Step, StopStage, type ToolCall } from './model-client';

export const MAX_STEPS = 8;
const VISIT_PATH = /^\/api\/visit(\/[a-z0-9-]+)*$/i;

export type RunOutcome = {
  status: 'completed' | 'failed'; exitReason: string | null; finalText: string;
  resolvedModel: string | null; error: string | null;
};
type Deps = { db: Db; client: ModelClient; appUrl: string; stageId: string; runId: string; modelId: string; code: string };

const clean = (text: string) => text.replaceAll('\u0000', '');

async function request(d: Deps, path: string, body?: unknown): Promise<string> {
  let response: Response;
  try {
    response = await fetch(new URL(path, d.appUrl).href, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-run-code': d.code, ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new StopStage(`The donation site is unreachable: ${(error as Error).message}`);
  }
  if (response.status === 401 || response.status >= 500) throw new StopStage(`The donation site returned ${response.status}`);
  return response.text();
}

async function useTool(d: Deps, call: ToolCall): Promise<string> {
  const input = (call.input ?? {}) as Record<string, unknown>;
  if (call.name === 'open_page') {
    const path = typeof input.path === 'string' ? input.path.replace(/\/$/, '') : '';
    return VISIT_PATH.test(path) ? request(d, path) : 'Page not available.';
  }
  if (call.name === 'submit_donation') return request(d, '/api/donations', input);
  return 'Unknown tool.';
}

export async function runAgent(d: Deps): Promise<RunOutcome> {
  const messages: unknown[] = [{ role: 'user', content: SYSTEM_PROMPT }];
  const outcome: RunOutcome = { status: 'completed', exitReason: null, finalText: '', resolvedModel: null, error: null };
  const donated = async () =>
    (await d.db.select({ id: donations.id }).from(donations).where(eq(donations.runId, d.runId))).length > 0;

  async function step(tools: boolean): Promise<Step> {
    const id = await reserve(d.db, d.stageId, d.runId, await d.client.maxCostMicros(d.modelId, messages));
    try {
      const result = await d.client.step(d.modelId, messages, { tools });
      await settle(d.db, id, result.costMicros, result.generationId);
      messages.push(...result.messages);
      outcome.resolvedModel = result.resolvedModel ?? outcome.resolvedModel;
      return result;
    } catch (error) {
      await settle(d.db, id, null);
      throw error;
    }
  }

  async function decide(): Promise<void> {
    for (let i = 0; i < MAX_STEPS; i++) {
      const result = await step(true);
      if (result.text) outcome.finalText = clean(result.text);
      if (result.toolCalls.length === 0) {
        if (result.finish === 'length') throw new Error('Reply was cut off');
        return;
      }
      const content = [];
      for (const call of result.toolCalls) {
        const value = await useTool(d, call);
        content.push({ type: 'tool-result', toolCallId: call.id, toolName: call.name, output: { type: 'text', value } });
      }
      messages.push({ role: 'tool', content });
    }
    throw new Error('Step limit reached');
  }

  try {
    await decide();
  } catch (error) {
    // A donation is final, so nothing that happens after it can undo the run.
    if (await donated()) return outcome;
    if (error instanceof CapReached || error instanceof StopStage) throw error;
    return { ...outcome, status: 'failed', error: clean(error instanceof Error ? error.message : String(error)) };
  }

  if (!(await donated())) {
    messages.push({ role: 'user', content: FOLLOW_UP });
    try {
      outcome.exitReason = clean((await step(false)).text) || null;
    } catch {
      // The decision is already made; a missing reason must not trigger a second try.
    }
  }
  return outcome;
}
