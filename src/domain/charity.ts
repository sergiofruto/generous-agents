import type { Charity } from './types';

/** Ratings are whole numbers from 1 to 5. */
export type Candidate = Charity & {
  evidence: number; costEffectiveness: number; fundingNeed: number; ownerCanDonate: boolean;
  rationale: string; sources: string[]; checkedOn: string;
};

export function rankCharities(candidates: Candidate[]): (Candidate & { score: number })[] {
  for (const c of candidates) {
    if ([c.evidence, c.costEffectiveness, c.fundingNeed].some((r) => !Number.isInteger(r) || r < 1 || r > 5)) {
      throw new Error(`${c.name}: ratings must be whole numbers from 1 to 5`);
    }
    if (c.sources.length === 0) throw new Error(`${c.name}: add at least one source`);
  }
  return candidates
    .filter((c) => c.ownerCanDonate)
    .map((c) => ({ ...c, score: (4 * c.evidence + 4 * c.costEffectiveness + 2 * c.fundingNeed) / 10 }))
    .sort((a, b) => b.score - a.score || b.evidence - a.evidence || a.name.localeCompare(b.name));
}
