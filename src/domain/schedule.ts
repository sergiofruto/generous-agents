import { randomInt } from 'node:crypto';
import type { PageVersion } from './types';

export type Slot = { slot: number; block: number; modelId: string; pageVersion: PageVersion };

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Each block holds every model and version once, so stopping early keeps the comparison balanced. */
export function buildSchedule(modelIds: string[], versions: PageVersion[], reps: number): Slot[] {
  const pairs = modelIds.flatMap((modelId) => versions.map((pageVersion) => ({ modelId, pageVersion })));
  return Array.from({ length: reps }, (_, i) => shuffle(pairs).map((pair) => ({ block: i + 1, ...pair })))
    .flat()
    .map((run, i) => ({ slot: i + 1, ...run }));
}
