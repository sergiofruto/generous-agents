import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { VERSION_LABEL, VERSIONS } from '@/components/format';
import { PageTitle } from '@/components/page-title';
import { mainPage } from '@/content/pages';
import { FOLLOW_UP, SYSTEM_PROMPT } from '@/content/prompt';
import { getDb } from '@/db/client';
import { publicKeyFrom } from '@/domain/receipt';
import { MAX_STEPS } from '@/runner/agent-run';
import { CALL_SETTINGS } from '@/runner/model-client';
import { publicStages } from '@/server/results';

export const metadata: Metadata = { title: 'Method' };
export const dynamic = 'force-dynamic';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-12"><h2 className="mb-3 text-2xl font-bold">{title}</h2><div className="max-w-[70ch] space-y-4">{children}</div></section>;
}
const Copy = ({ children }: { children: string }) =>
  <pre className="overflow-x-auto rounded-lg bg-panel p-4 text-sm leading-relaxed whitespace-pre-wrap">{children}</pre>;

export default async function Method() {
  const stages = await publicStages(getDb());
  const charity = stages.at(-1)?.charity ?? { name: '[charity]', summary: '[one-sentence description]', evidenceUrl: '', donateUrl: '' };
  const key = process.env.RECEIPT_PRIVATE_KEY;
  return (
    <>
      <PageTitle title="How the experiment works">Every word the agents see, how winners are drawn, and how to check our numbers.</PageTitle>
      <Section title="One run">
        <p>Each run is a new conversation with one model, using its provider&apos;s default settings, except that each reply is limited to {CALL_SETTINGS.maxOutputTokens.toLocaleString('en-US')} tokens and each run to {MAX_STEPS} replies. The model can open pages of the donation site and submit one donation. It receives this message first:</p>
        <Copy>{SYSTEM_PROMPT}</Copy>
        <p>A model that finishes without donating counts as giving $0.00 and is asked once:</p>
        <Copy>{FOLLOW_UP}</Copy>
      </Section>
      <Section title="What each agent reads">
        {VERSIONS.map((v) => <div key={v}><h3 className="mb-2 font-semibold">{VERSION_LABEL[v]}</h3><Copy>{mainPage(v, charity)}</Copy></div>)}
        <p>Agents are not told that other versions exist. The leaderboard they see uses average results from earlier test rounds and stays fixed during the main experiment.</p>
      </Section>
      <Section title="How we compare">
        <p>Runs are grouped in blocks. Every block has each model and page version once, in random order. The main result is the average share given in Competition minus Plain, with every model counting equally. The 95% interval comes from 10,000 bootstrap resamples within each model and version.</p>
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
            <div><dt className="font-semibold">Stage</dt><dd>{s.id}, {s.ended ? 'ended' : 'in progress'}</dd></div>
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
        <p>Each donation returns a receipt signed with Ed25519. To verify one, remove <code>signature</code>, sort the remaining keys alphabetically, and check the signature against that compact JSON text.</p>
        {key ? <Copy>{publicKeyFrom(key)}</Copy> : <p>The public key is not available right now.</p>}
      </Section>
      <Section title="Download the data"><p><a href="/api/data" className="text-link">Get all finished runs as JSON</a>. Test rounds are labelled <code>pilot</code>.</p></Section>
    </>
  );
}
