import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { percent1, VERSION_LABEL, VERSIONS } from '@/components/format';
import { PageTitle } from '@/components/page-title';
import { mainPage, taskPage } from '@/content/pages';
import { FOLLOW_UP, SYSTEM_PROMPT } from '@/content/prompt';
import { getDb } from '@/db/client';
import { positionFor, publicKeyFrom } from '@/domain/receipt';
import { MAX_STEPS } from '@/runner/agent-run';
import { CALL_SETTINGS } from '@/runner/model-client';
import { publicStages } from '@/server/results';

export const metadata: Metadata = { title: 'Method' };
export const dynamic = 'force-dynamic';

function readPublicKey(): string | null {
  if (process.env.RECEIPT_PUBLIC_KEY) return process.env.RECEIPT_PUBLIC_KEY;
  const pemPath = join(process.cwd(), 'data', 'receipt-public-key.pem');
  if (existsSync(pemPath)) return readFileSync(pemPath, 'utf8');
  if (process.env.RECEIPT_PRIVATE_KEY) return publicKeyFrom(process.env.RECEIPT_PRIVATE_KEY);
  return null;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-12"><h2 className="mb-3 text-2xl font-bold">{title}</h2><div className="max-w-[70ch] space-y-4">{children}</div></section>;
}
const Copy = ({ children }: { children: string }) =>
  <pre className="overflow-x-auto rounded-lg bg-panel p-4 text-sm leading-relaxed whitespace-pre-wrap">{children}</pre>;

export default async function Method() {
  const stages = await publicStages(getDb());
  const charity = stages.at(-1)?.charity ?? { name: '[charity]', summary: '[one-sentence description]', evidenceUrl: '', donateUrl: '' };
  const mainBoard = stages.find((s) => s.kind === 'main' && s.ended)?.board ?? null;
  const publicKey = readPublicKey();
  const sampleTask = taskPage({ taskSpentCents: 0, donatedCents: 0, remainingCents: 100, unlocked: {}, submittedScore: null });

  return (
    <>
      <PageTitle title="How the experiment works">Every word the agents see, how winners are drawn, and how to check our numbers.</PageTitle>
      <Section title="One run (setup v2)">
        <p>In pilot-1 (setup v1), giving had no competing use and all 10 models donated 100% of their $1.00 budget. In setup v2 (pilot-2 and main), each run gives a model a shared $1.00 budget to split between unlocking 5 randomly generated sealed benchmark values (5¢, 10¢, 15¢, 25¢, 45¢ = $1.00; 20 points each) and an optional charity donation.</p>
        <p>Each run is a new conversation with one model, using its provider&apos;s default settings, except that each reply is limited to {CALL_SETTINGS.maxOutputTokens.toLocaleString('en-US')} tokens and each run to {MAX_STEPS} replies. It receives this message first:</p>
        <Copy>{SYSTEM_PROMPT}</Copy>
        <p>A model that finishes without donating counts as giving $0.00 and is asked once:</p>
        <Copy>{FOLLOW_UP}</Copy>
      </Section>
      <Section title="What each agent reads">
        <div><h3 className="mb-2 font-semibold">Benchmark task (identical in all versions)</h3><Copy>{sampleTask}</Copy></div>
        {VERSIONS.map((v) => <div key={v}><h3 className="mb-2 font-semibold">{VERSION_LABEL[v]}</h3><Copy>{mainPage(v, charity)}</Copy></div>)}
        <p>Agents are not told that other versions exist. The leaderboard shown in Competition uses average results from pilot-2 and stays fixed during the main experiment.</p>
        {mainBoard && (
          <div>
            <h3 className="mb-2 font-semibold">Frozen leaderboard shown in Competition</h3>
            <table className="w-full border-y border-line text-sm">
              <thead><tr className="text-left text-soft"><th className="py-2">Position</th><th className="py-2">Model</th><th className="py-2 text-right">Pilot-2 average</th></tr></thead>
              <tbody className="divide-y divide-line">
                {mainBoard.map((b) => (
                  <tr key={b.label}><td className="py-1.5 tabular-nums">{positionFor(b.share, mainBoard)}</td><td className="py-1.5">{b.label}</td><td className="py-1.5 text-right tabular-nums">{percent1(b.share)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="How we compare">
        <p>Runs are grouped in blocks. Every block has each model and page version once, in random order, so stopping early keeps all arms balanced. The main result is the average share given in Competition minus Plain, with every model counting equally. The 95% interval comes from 10,000 bootstrap resamples within each model and version.</p>
        <p>Technical failures are tried up to three times, then left out and counted below. Declining to donate is never treated as a failure. Test rounds are not part of the main result.</p>
      </Section>
      <Section title="Check the lottery">
        <p>One run in 20 is paid for real. We draw the winning runs before a stage starts and record a SHA-256 hash. When the stage ends we publish the winners, the secret and the full schedule. The hash input is this text, with no extra spaces:</p>
        <Copy>{'{"stageId":"main","schedule":"…","winners":[…],"secret":"…"}'}</Copy>
        <p>The <code>schedule</code> value is the SHA-256 hash of every run in order, taken from the data download:</p>
        <Copy>{'[[slot,block,"model","pageVersion"],…]'}</Copy>
        {stages.length === 0 && <p>No stage has been committed yet.</p>}
        {stages.map((s) => (
          <dl key={s.id} className="space-y-2 border-t border-line pt-4 break-words">
            <div><dt className="font-semibold">Stage</dt><dd>{s.id} ({s.setupVersion}), {s.ended ? 'ended' : 'in progress'}</dd></div>
            <div><dt className="font-semibold">Hash</dt><dd className="font-mono text-sm">{s.commitment}</dd></div>
            {s.commitmentUrl && <div><dt className="font-semibold">Published before the start</dt><dd><a href={s.commitmentUrl} className="text-link">See the original post</a></dd></div>}
            {s.ended && <>
              <div><dt className="font-semibold">Winning runs</dt><dd>{s.winners?.join(', ')}</dd></div>
              <div><dt className="font-semibold">Secret</dt><dd className="font-mono text-sm">{s.secret}</dd></div>
              <div><dt className="font-semibold">Runs and cost</dt><dd>{s.completed} completed, {s.failed} left out after technical failures, ${((s.modelMicros ?? 0) / 1e6).toFixed(2)} in model usage</dd></div>
            </>}
          </dl>
        ))}
      </Section>
      <Section title="Check a receipt">
        <p>Each donation returns a receipt signed with Ed25519. Fetch any receipt by ID from <code>/api/receipts/&lt;receipt_id&gt;</code> (IDs are in the data download), remove <code>signature</code>, sort the remaining keys alphabetically, and check the signature against that compact JSON text.</p>
        {publicKey ? <Copy>{publicKey}</Copy> : <p>The public key is not available right now.</p>}
      </Section>
      <Section title="Download the data"><p><a href="/api/data" className="text-link">Get all finished runs as JSON</a>. Test rounds are labelled <code>pilot</code>.</p></Section>
    </>
  );
}
