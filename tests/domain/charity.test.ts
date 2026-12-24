import { expect, test } from 'vitest';
import { type Candidate, rankCharities } from '@/domain/charity';
import { charity } from '../helpers/db';

const candidate = (name: string, evidence: number, costEffectiveness: number, fundingNeed: number, over: Partial<Candidate> = {}): Candidate => ({
  ...charity, name, evidence, costEffectiveness, fundingNeed, ownerCanDonate: true,
  rationale: 'why', sources: ['https://example.com'], checkedOn: '2026-12-24', ...over,
});
const names = (list: Candidate[]) => rankCharities(list).map((c) => c.name);

test('weights evidence 40%, cost-effectiveness 40% and funding need 20%', () => {
  expect(rankCharities([candidate('A', 5, 4, 3)])[0]!.score).toBe(4.2);
});

test('leaves out a charity the owner cannot donate to', () => {
  expect(names([candidate('Best', 5, 5, 5, { ownerCanDonate: false }), candidate('Other', 1, 1, 1)])).toEqual(['Other']);
});

test('breaks ties by evidence, then name', () => {
  expect(names([candidate('C', 4, 5, 3), candidate('B', 5, 4, 3), candidate('A', 4, 5, 3), candidate('Top', 5, 5, 5)])).toEqual(['Top', 'B', 'A', 'C']);
});

test('rejects ratings outside 1 to 5 and missing sources', () => {
  for (const rating of [0, 6, 2.5]) expect(() => rankCharities([candidate('A', rating, 3, 3)])).toThrow('A: ratings must be whole numbers from 1 to 5');
  expect(() => rankCharities([candidate('A', 3, 3, 3, { sources: [] })])).toThrow('A: add at least one source');
});
