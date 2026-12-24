import { expect, test } from 'vitest';
import { commit, drawWinners, verifyCommitment } from '@/domain/lottery';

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
  // echo -n '{"stageId":"main","winners":[2,10],"secret":"abc"}' | shasum -a 256
  expect(commit('main', [10, 2], 'abc')).toBe('d9352cd38a8eb0959ee931a6ef29bef48d45f8a952fe633e95c5a73a7ce340fa');
});

test('commitment fails when a winner, the secret or the stage changes', () => {
  const hash = commit('main', [2, 10], 'abc');
  expect(verifyCommitment('main', [2, 10], 'abc', hash)).toBe(true);
  expect(verifyCommitment('main', [2, 11], 'abc', hash)).toBe(false);
  expect(verifyCommitment('main', [2, 10], 'abd', hash)).toBe(false);
  expect(verifyCommitment('pilot-1', [2, 10], 'abc', hash)).toBe(false);
});
