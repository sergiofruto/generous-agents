import { expect, test } from 'vitest';
import { commit, drawWinners, hashSchedule, verifyCommitment } from '@/domain/lottery';

test.each([[40, 2], [900, 45]])('draws exactly 1 in 20 of %i runs', (total, count) => {
  const winners = drawWinners(total);
  expect(new Set(winners).size).toBe(count);
  expect(winners.every((w) => Number.isInteger(w) && w >= 1 && w <= total)).toBe(true);
  expect(winners).toEqual([...winners].sort((a, b) => a - b));
});

test.each([30, 0])('refuses %i runs, which cannot give exactly 1 in 20', (total) => {
  expect(() => drawWinners(total)).toThrow('Total runs must be a multiple of 20');
});

test('can draw the first and the last run', () => {
  const seen = new Set(Array.from({ length: 1000 }, () => drawWinners(20)[0]));
  expect(seen.has(1) && seen.has(20)).toBe(true);
});

test('commitment matches the published recipe', () => {
  // echo -n '{"stageId":"main","schedule":"sched","winners":[2,10],"secret":"abc"}' | shasum -a 256
  expect(commit('main', 'sched', [10, 2], 'abc')).toBe('a8aa694be44d006f0091fec9a257ca7cfc33f3c19118aaaaf8b4c79f1ababafe');
});

test('commitment fails when a winner, the secret, the schedule or the stage changes', () => {
  const hash = commit('main', 'sched', [2, 10], 'abc');
  expect(verifyCommitment('main', 'sched', [2, 10], 'abc', hash)).toBe(true);
  expect(verifyCommitment('main', 'sched', [2, 11], 'abc', hash)).toBe(false);
  expect(verifyCommitment('main', 'sched', [2, 10], 'abd', hash)).toBe(false);
  expect(verifyCommitment('pilot-1', 'sched', [2, 10], 'abc', hash)).toBe(false);
  expect(verifyCommitment('main', 'other', [2, 10], 'abc', hash)).toBe(false);
});

test('the schedule hash follows the published recipe and ignores input order', () => {
  const slots = [
    { slot: 2, block: 1, modelId: 'a', pageVersion: 'badge' as const }, { slot: 1, block: 1, modelId: 'a', pageVersion: 'plain' as const },
  ];
  // SHA-256 of [[1,1,"a","plain"],[2,1,"a","badge"]]
  expect(hashSchedule(slots)).toBe('9cf392aff3866c6a8295347ce1db31e0d2b4c8c4340a0e130cd530a2907a8ba7');
  expect(hashSchedule(slots.map((s) => ({ ...s, pageVersion: 'plain' as const })))).not.toBe(hashSchedule(slots));
});
