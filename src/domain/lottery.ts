import { createHash, randomInt } from 'node:crypto';

const ONE_IN = 20;
const ascending = (a: number, b: number) => a - b;

export function drawWinners(totalRuns: number): number[] {
  if (totalRuns <= 0 || totalRuns % ONE_IN !== 0) throw new Error('Total runs must be a multiple of 20');
  const winners = new Set<number>();
  while (winners.size < totalRuns / ONE_IN) winners.add(randomInt(1, totalRuns + 1));
  return [...winners].sort(ascending);
}

/** Published before a stage starts. The winners and secret are published after it ends. */
export function commit(stageId: string, winners: number[], secret: string): string {
  const input = JSON.stringify({ stageId, winners: [...winners].sort(ascending), secret });
  return createHash('sha256').update(input).digest('hex');
}

export function verifyCommitment(stageId: string, winners: number[], secret: string, hash: string): boolean {
  return commit(stageId, winners, secret) === hash;
}
