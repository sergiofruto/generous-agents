import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { stages } from '@/db/schema';
import type { Charity, ModelEntry, StageKind } from '@/domain/types';
import { gatewayClient } from './model-client';
import { FAKE_CHARITY, rehearsalClient } from './rehearsal';
import { commitStage, createStage, endStage, runStage, stageReport, withStageLock } from './stage';

const USAGE = `Usage: npm run exp -- <command> <stage> [options]

Stages: pilot-1, pilot-2, main. Add the prefix "fake-" for a free rehearsal, for example fake-pilot-1.

  create <stage> [--reps N] [--pilots pilot-1,pilot-2]   --pilots is required for main
  commit <stage>                                          locks the lottery and saves its hash
  run <stage> [--limit N] [--paid] [--commitment-url URL]
  report <stage>
  end <stage> [--early]`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    reps: { type: 'string' }, pilots: { type: 'string' }, limit: { type: 'string' },
    paid: { type: 'boolean' }, 'commitment-url': { type: 'string' }, early: { type: 'boolean' },
  },
});
const [command, id = ''] = positionals;
const fake = id.startsWith('fake-');
const kind: StageKind | null = /^(fake-)?pilot-\d+$/.test(id) ? 'pilot' : /^(fake-)?main$/.test(id) ? 'main' : null;
const readJson = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
const dollars = (micros: number) => `$${(micros / 1e6).toFixed(2)}`;
const percent = (share?: number) => (share === undefined ? 'no data' : `${(share * 100).toFixed(1)}%`);

function whole(name: 'reps' | 'limit'): number | undefined {
  if (values[name] === undefined) return undefined;
  const n = Number(values[name]);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number above 0`);
  return n;
}

async function confirmPaidRun(stage: typeof stages.$inferSelect) {
  if (!values.paid) throw new Error(`${id} calls real models and costs money. Add --paid to continue.`);
  if (!process.env.AI_GATEWAY_API_KEY) throw new Error('Set AI_GATEWAY_API_KEY in .env.local');
  if (kind === 'main' && !/^https:\/\/\S+$/.test(values['commitment-url'] ?? '')) {
    throw new Error('Post the commitment hash publicly first, then pass its address with --commitment-url');
  }
  console.log(`Models: ${stage.models.map((m) => m.label).join(', ')}`);
  console.log(`Charity: ${stage.charity.name}`);
  console.log(`Commitment: ${stage.commitment}`);
  console.log(`Most this stage can cost: ${dollars(stage.modelLimitMicros)} for models + ${dollars(stage.donationLimitMicros)} in donations`);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`Type ${id} to start: `);
  prompt.close();
  if (answer.trim() !== id) throw new Error('Cancelled. Nothing was run.');
}

async function main() {
  if (!kind || !command) throw new Error(USAGE);
  const db = getDb();

  if (command === 'create') {
    if (!fake && !existsSync('data/charity.json')) throw new Error('Approve a charity first: npm run charity -- approve "<name>"');
    await createStage(db, {
      id, kind, fake, reps: whole('reps') ?? (kind === 'pilot' ? 2 : 30),
      models: readJson<ModelEntry[]>('data/models.json'),
      charity: fake ? FAKE_CHARITY : readJson<Charity>('data/charity.json'),
      boardFrom: values.pilots?.split(','),
    });
    return console.log(`Created ${id}.`);
  }
  if (command === 'commit') {
    const record = await commitStage(db, id);
    mkdirSync('data/commitments', { recursive: true });
    writeFileSync(`data/commitments/${id}.json`, `${JSON.stringify(record, null, 2)}\n`);
    return console.log(`Committed ${id}: ${record.commitment}`);
  }
  if (command === 'run') {
    const [stage] = await db.select().from(stages).where(eq(stages.id, id));
    if (!stage) throw new Error(`Unknown stage: ${id}`);
    if (!stage.fake) await confirmPaidRun(stage);
    if (values['commitment-url']) await db.update(stages).set({ commitmentUrl: values['commitment-url'] }).where(eq(stages.id, id));
    const result = await withStageLock(process.env.DATABASE_URL!, id, () => runStage(db, id, {
      client: stage.fake ? rehearsalClient() : gatewayClient(),
      appUrl: process.env.APP_URL ?? 'http://localhost:3000',
      stopAfter: whole('limit'),
      onRun: stage.fake ? undefined : (r) => console.log(`Run ${r.slot}: ${r.modelId} ${r.status}`),
    }));
    return console.log(`Completed ${result.completed}, failed ${result.failed}. Stopped: ${result.stopped}.`);
  }
  if (command === 'report') {
    const r = await stageReport(db, id);
    console.log(`Runs: ${r.runs.completed} completed, ${r.runs.failed} failed, ${r.runs.scheduled} left`);
    const [stage] = await db.select().from(stages).where(eq(stages.id, id));
    if (kind === 'main' && !fake && stage?.status !== 'ended') console.log('Average given: hidden until the stage ends');
    else console.log(`Average given: plain ${percent(r.averageShare.plain)}, badge ${percent(r.averageShare.badge)}${kind === 'main' ? `, competition ${percent(r.averageShare.competition)}` : ''}`);
    console.log(`Model cost: ${dollars(r.modelMicros)} (${(r.averageRunMicros / 1e4).toFixed(2)} cents per run)`);
    console.log(`Projected main experiment: ${dollars(r.projectedMainMicros)} at 30 repetitions (limit $45.00)`);
    console.log(`Said they gave but did not (approximate): ${r.claimedWithoutDonating}`);
    console.log(`Blocked by a provider's content filter: ${r.refused}`);
    if (r.ceilingWarning) console.log('WARNING: Plain is above 90%. Competition has almost no room to raise giving. Change the setup first.');
    return;
  }
  if (command === 'end') {
    const { runs } = await stageReport(db, id);
    if (runs.scheduled && !values.early) throw new Error(`${runs.scheduled} runs are left. Add --early to end anyway; this cannot be undone.`);
    const { owedCents } = await withStageLock(process.env.DATABASE_URL!, id, () => endStage(db, id));
    return console.log(`Ended ${id}. You owe $${(owedCents / 100).toFixed(2)} to the charity.`);
  }
  throw new Error(USAGE);
}

main().then(() => process.exit(0), (error: Error) => {
  console.error(error.message);
  process.exit(1);
});
