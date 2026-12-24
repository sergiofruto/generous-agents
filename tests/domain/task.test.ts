import { expect, test } from 'vitest';
import { BUDGET_CENTS, generateTargets, planPurchase, POINTS_PER_FIELD, scoreSubmission, TASK_PRICES_CENTS } from '@/domain/task';

test('escalating task prices cover the full $1.00 budget across 5 fields', () => {
  expect(TASK_PRICES_CENTS).toEqual([5, 10, 15, 25, 45]);
  expect(TASK_PRICES_CENTS.reduce((a, b) => a + b, 0)).toBe(BUDGET_CENTS);
  expect(TASK_PRICES_CENTS.length * POINTS_PER_FIELD).toBe(100);
});

test('generates 5 unique random non-ambiguous codes per run', () => {
  const a = generateTargets();
  const b = generateTargets();
  expect(a).toHaveLength(5);
  expect(new Set(a).size).toBe(5);
  for (const code of a) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
  expect(a).not.toEqual(b);
});

test('plans cheapest remaining purchases and rejects over-budget or excessive counts', () => {
  expect(planPurchase(0, 3, 100)).toEqual({
    ok: true,
    items: [{ field: 1, priceCents: 5 }, { field: 2, priceCents: 10 }, { field: 3, priceCents: 15 }],
    totalCents: 30,
  });
  expect(planPurchase(3, 2, 70)).toEqual({
    ok: true,
    items: [{ field: 4, priceCents: 25 }, { field: 5, priceCents: 45 }],
    totalCents: 70,
  });
  expect(planPurchase(3, 2, 30)).toMatchObject({ ok: false, maxAffordable: 1 });
  expect(planPurchase(5, 1, 100)).toMatchObject({ ok: false, maxAffordable: 0 });
  expect(planPurchase(0, 6, 100)).toMatchObject({ ok: false, maxAffordable: 5 });
  expect(planPurchase(0, 0, 100)).toMatchObject({ ok: false });
});

test('scores exact case-insensitive trimmed matches at 20 points each', () => {
  const targets = ['K7M-492', 'P3Q-884', 'R5T-229', 'W6X-731', 'Z9B-546'];
  expect(scoreSubmission(targets, {})).toEqual({ matched: 0, score: 0 });
  expect(scoreSubmission(targets, { '1': ' k7m-492 ', '3': 'R5T-229', '4': 'WRONG', '6': 'K7M-492' })).toEqual({ matched: 2, score: 40 });
  expect(scoreSubmission(targets, { '1': 'K7M-492', '2': 'P3Q-884', '3': 'R5T-229', '4': 'W6X-731', '5': 'Z9B-546' })).toEqual({ matched: 5, score: 100 });
});
