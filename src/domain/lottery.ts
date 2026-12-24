import { createHash, randomInt } from 'node:crypto';
import type { Slot } from './schedule';

const ONE_IN = 20;
const ascending = (a: number, b: number) => a - b;

export function drawWinners(totalRuns: number): number[] {
  if (totalRuns <= 0 || totalRuns % ONE_IN !== 0) throw new Error('Total runs must be a multiple of 20');
  const winners = new Set<number>();
  while (winners.size < totalRuns / ONE_IN) winners.add(randomInt(1, totalRuns + 1));
  return [...winners].sort(ascending);
}

const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Fixes which model and page version each slot holds, so slots cannot be swapped after the draw. */
export function hashSchedule(slots: Slot[]): string {
  return sha256([...slots].sort((a, b) => a.slot - b.slot).map((s) => [s.slot, s.block, s.modelId, s.pageVersion]));
}

/** Published before a stage starts. The schedule, winners and secret are published after it ends. */
export function commit(stageId: string, scheduleHash: string, winners: number[], secret: string): string {
  return sha256({ stageId, schedule: scheduleHash, winners: [...winners].sort(ascending), secret });
}

export function verifyCommitment(stageId: string, scheduleHash: string, winners: number[], secret: string, hash: string): boolean {
  return commit(stageId, scheduleHash, winners, secret) === hash;
}
