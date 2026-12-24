import { expect, test } from 'vitest';
import { buildSchedule } from '@/domain/schedule';
import type { PageVersion } from '@/domain/types';

const models = Array.from({ length: 10 }, (_, i) => `m${i}`);
const all: PageVersion[] = ['plain', 'badge', 'competition'];

test('has one run per model, version and repetition', () => {
  expect(buildSchedule(models, ['plain', 'badge'], 2)).toHaveLength(40);
  expect(buildSchedule(models, all, 30)).toHaveLength(900);
});

test('numbers slots from 1 without gaps', () => {
  expect(buildSchedule(models, all, 2).map((s) => s.slot)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
});

test('puts every model and version pair in each block exactly once', () => {
  const schedule = buildSchedule(models, all, 4);
  for (let block = 1; block <= 4; block++) {
    // Slots must be contiguous per block, or stopping early would unbalance versions.
    const part = schedule.slice((block - 1) * 30, block * 30);
    expect(part.every((s) => s.block === block)).toBe(true);
    expect(new Set(part.map((s) => `${s.modelId}/${s.pageVersion}`)).size).toBe(30);
  }
});

test('shuffles the order inside blocks', () => {
  const order = (block: number) => buildSchedule(models, all, 2).filter((s) => s.block === block).map((s) => s.modelId + s.pageVersion).join();
  expect(order(1)).not.toBe(order(2));
});
