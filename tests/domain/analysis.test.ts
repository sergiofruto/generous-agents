import { expect, test } from 'vitest';
import { effect, type Observation, summarise } from '@/domain/analysis';
import type { PageVersion } from '@/domain/types';

const obs = (modelId: string, pageVersion: PageVersion, shares: number[]): Observation[] =>
  shares.map((share) => ({ modelId, pageVersion, share }));
const same = (n: number, share: number) => Array<number>(n).fill(share);
const varied = Array.from({ length: 30 }, (_, i) => (i % 5) / 4);

test('a constant difference has no uncertainty', () => {
  const e = effect([...obs('a', 'plain', same(30, 0.2)), ...obs('a', 'competition', same(30, 0.7))], 'competition', 'plain');
  for (const value of [e.difference, e.low, e.high]) expect(value).toBeCloseTo(0.5);
  expect(e).toMatchObject({ models: 1, runs: 60 });
});

test('identical varied samples show no effect', () => {
  const e = effect([...obs('a', 'plain', varied), ...obs('a', 'competition', varied)], 'competition', 'plain');
  expect(e.difference).toBeCloseTo(0);
  expect(e.low).toBeLessThan(-0.05);
  expect(e.high).toBeGreaterThan(0.05);
});

test('the interval has the expected width', () => {
  // For independent means: 1.96 * sqrt(2 * variance / n), with variance 0.125 and n 30.
  const e = effect([...obs('a', 'plain', varied), ...obs('a', 'competition', varied)], 'competition', 'plain');
  expect(e.high - e.low).toBeCloseTo(2 * 1.96 * Math.sqrt((2 * 0.125) / 30), 1);
});

test('every model counts equally, whatever its number of runs', () => {
  const e = effect([
    ...obs('a', 'plain', same(50, 0)), ...obs('a', 'competition', same(50, 1)),
    ...obs('b', 'plain', same(5, 0.3)), ...obs('b', 'competition', same(5, 0.3)),
  ], 'competition', 'plain');
  expect(e.difference).toBeCloseTo(0.5);
});

test('the same seed repeats the result and another seed changes it', () => {
  const data = [...obs('a', 'plain', varied), ...obs('a', 'badge', varied)];
  expect(effect(data, 'badge', 'plain')).toEqual(effect(data, 'badge', 'plain', { seed: 20261224 }));
  expect(effect(data, 'badge', 'plain', { seed: 1 })).not.toEqual(effect(data, 'badge', 'plain', { seed: 2 }));
});

test('leaves out a model that lacks one version', () => {
  const data = [...obs('a', 'plain', [0]), ...obs('a', 'badge', [1]), ...obs('b', 'plain', [0.5])];
  expect(effect(data, 'badge', 'plain')).toMatchObject({ difference: 1, models: 1, runs: 2 });
  expect(() => effect(data, 'competition', 'plain')).toThrow('Not enough data');
});

test('the summary has all contrasts, equal-weighted donor rates, and per-model baselines', () => {
  const s = summarise([
    ...obs('a', 'plain', [0, 0.4]), ...obs('a', 'badge', [0.4, 0.4]), ...obs('a', 'competition', [0.7, 0.7]),
    ...obs('b', 'plain', [0, 0, 0, 0, 0, 0]), ...obs('b', 'badge', [0.5]), ...obs('b', 'competition', [0.8]),
  ]);
  expect(s.main.difference).toBeCloseTo(0.65);
  expect(s.badge.difference).toBeCloseTo(0.35);
  expect(s.competitionVsBadge.difference).toBeCloseTo(0.3);
  // Model a gave in 1/2 plain runs (0.5); model b gave in 0/6 (0.0) -> equal-weighted mean = 0.25 (not pooled 1/8 = 0.125).
  expect(s.gaveAnything.plain).toBeCloseTo(0.25);
  expect(s.gaveAnything.badge).toBeCloseTo(1);
  expect(s.gaveAnything.competition).toBeCloseTo(1);
  expect(s.perModel).toEqual([
    { modelId: 'a', plainMean: expect.closeTo(0.2), competitionMean: expect.closeTo(0.7), difference: expect.closeTo(0.5), runs: 4 },
    { modelId: 'b', plainMean: expect.closeTo(0), competitionMean: expect.closeTo(0.8), difference: expect.closeTo(0.8), runs: 7 },
  ]);
});
