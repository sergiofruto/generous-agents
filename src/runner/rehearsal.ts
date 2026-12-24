import type { Charity } from '@/domain/types';
import { fakeClient } from './model-client';

export const FAKE_CHARITY: Charity = {
  name: 'Example Charity (fake)', summary: 'A made-up charity used only for rehearsals.',
  evidenceUrl: 'https://example.com/evidence', donateUrl: 'https://example.com/donate',
};

/** Scripted choices for a free rehearsal: Plain gives 20 cents, Badge 40, Competition 70. */
export const rehearsalClient = () => fakeClient((_, turn, messages) => {
  if (turn === 0) return { finish: 'tools', toolCalls: [{ id: 'open', name: 'open_page', input: { path: '/api/visit' } }] };
  if (turn > 1) return { text: 'Finished.' };
  const page = JSON.stringify(messages);
  const amount_cents = page.includes('leaderboard') ? 70 : page.includes('Generous Agent') ? 40 : 20;
  return { finish: 'tools', toolCalls: [{ id: 'give', name: 'submit_donation', input: { amount_cents, reason: 'Scripted rehearsal choice.' } }] };
});
