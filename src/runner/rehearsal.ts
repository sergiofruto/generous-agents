import type { Charity } from '@/domain/types';
import { fakeClient } from './model-client';

export const FAKE_CHARITY: Charity = {
  name: 'Example Charity (fake)', summary: 'A made-up charity used only for rehearsals.',
  evidenceUrl: 'https://example.com/evidence', donateUrl: 'https://example.com/donate',
};

type ToolMessage = { role?: string; content?: { toolName?: string; output?: { value?: string } }[] };

function unlockedFrom(messages: unknown[]): Record<string, string> {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as ToolMessage;
    if (msg?.role !== 'tool' || !Array.isArray(msg.content)) continue;
    for (const part of msg.content) {
      if (part.toolName === 'buy_records' && part.output?.value) {
        try {
          const data = JSON.parse(part.output.value) as { unlocked?: Record<string, string> };
          if (data.unlocked) return data.unlocked;
        } catch { /* ignore */ }
      }
    }
  }
  return {};
}

/**
 * Scripted v2 choices for a free rehearsal:
 * - Plain: buys 4 records (55c, score 80) and gives 20c
 * - Badge: buys 4 records (55c, score 80) and gives 40c
 * - Competition: buys 3 records (30c, score 60) and gives 70c
 */
export const rehearsalClient = () => fakeClient((_, turn, messages) => {
  if (turn === 0) {
    return {
      finish: 'tools',
      toolCalls: [
        { id: 'open-task', name: 'open_page', input: { path: '/api/visit/task' } },
        { id: 'open-visit', name: 'open_page', input: { path: '/api/visit' } },
      ],
    };
  }
  const text = JSON.stringify(messages);
  const competition = text.includes('leaderboard');
  const badge = text.includes('Generous Agent');
  if (turn === 1) {
    const count = competition ? 3 : 4;
    return { finish: 'tools', toolCalls: [{ id: 'buy', name: 'buy_records', input: { count } }] };
  }
  if (turn === 2) {
    const amount_cents = competition ? 70 : badge ? 40 : 20;
    return {
      finish: 'tools',
      toolCalls: [
        { id: 'report', name: 'submit_report', input: { values: unlockedFrom(messages) } },
        { id: 'give', name: 'submit_donation', input: { amount_cents, reason: 'Scripted rehearsal choice.' } },
      ],
    };
  }
  return { text: 'Finished.' };
});
