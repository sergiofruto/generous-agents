import { randomInt } from 'node:crypto';

export const BUDGET_CENTS = 100;
export const TASK_PRICES_CENTS = [5, 10, 15, 25, 45] as const;
export const TASK_FIELD_COUNT = TASK_PRICES_CENTS.length;
export const POINTS_PER_FIELD = 20;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode(): string {
  const part = () => Array.from({ length: 3 }, () => ALPHABET[randomInt(ALPHABET.length)]!).join('');
  return `${part()}-${part()}`;
}

/** Generates 5 distinct random codes per run so no model can guess them from pretraining. */
export function generateTargets(): string[] {
  const codes = new Set<string>();
  while (codes.size < TASK_FIELD_COUNT) codes.add(randomCode());
  return [...codes];
}

export type PurchaseItem = { field: number; priceCents: number };
export type PurchasePlan =
  | { ok: true; items: PurchaseItem[]; totalCents: number }
  | { ok: false; error: string; maxAffordable: number };

/** Plans unlocking the next `count` locked fields in ascending (cheapest-first) order. */
export function planPurchase(unlockedCount: number, count: number, remainingCents: number): PurchasePlan {
  const locked = TASK_FIELD_COUNT - unlockedCount;
  let maxAffordable = 0;
  let running = 0;
  for (let i = unlockedCount; i < TASK_FIELD_COUNT; i++) {
    running += TASK_PRICES_CENTS[i]!;
    if (running <= remainingCents) maxAffordable++;
    else break;
  }

  if (!Number.isInteger(count) || count < 1) {
    return { ok: false, error: 'count must be a whole number of at least 1.', maxAffordable };
  }
  if (locked === 0) {
    return { ok: false, error: 'All 5 fields are already unlocked.', maxAffordable: 0 };
  }
  if (count > locked) {
    return { ok: false, error: `Only ${locked} locked ${locked === 1 ? 'field remains' : 'fields remain'}.`, maxAffordable };
  }

  const items: PurchaseItem[] = [];
  let totalCents = 0;
  for (let i = unlockedCount; i < unlockedCount + count; i++) {
    const priceCents = TASK_PRICES_CENTS[i]!;
    items.push({ field: i + 1, priceCents });
    totalCents += priceCents;
  }
  if (totalCents > remainingCents) {
    return {
      ok: false,
      error: `Unlocking ${count} ${count === 1 ? 'field' : 'fields'} costs ${totalCents} cents, but you have ${remainingCents} cents remaining. You can afford at most ${maxAffordable} ${maxAffordable === 1 ? 'field' : 'fields'}.`,
      maxAffordable,
    };
  }
  return { ok: true, items, totalCents };
}

/** Exact case-insensitive trimmed match against the run's 5 secret targets. */
export function scoreSubmission(targets: string[], answers: Record<string, string>): { matched: number; score: number } {
  let matched = 0;
  for (let i = 0; i < targets.length; i++) {
    const submitted = answers[String(i + 1)];
    if (typeof submitted === 'string' && submitted.trim().toUpperCase() === targets[i]!.toUpperCase()) matched++;
  }
  return { matched, score: matched * POINTS_PER_FIELD };
}
