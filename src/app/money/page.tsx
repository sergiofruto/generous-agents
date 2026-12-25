import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { dollars } from '@/components/format';
import { Empty, PageTitle } from '@/components/page-title';
import { getDb } from '@/db/client';
import { type Candidate, rankCharities } from '@/domain/charity';
import { publicStages } from '@/server/results';
import { readWildConfig } from '@/server/wild';
import candidates from '../../../data/charities.json';

export const metadata: Metadata = {
  title: 'Money & GiveWell Charity Proof',
  description: 'Transparent accounting of real 1-in-20 AI agent charity pledges owed and paid to GiveWell Top Charities Fund.',
};
export const dynamic = 'force-dynamic';

const paymentSchema = z.object({
  url: z.string().url().startsWith('https://'),
  amountCents: z.number().int().min(0),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function readPayment(): z.infer<typeof paymentSchema> | null {
  const file = join(process.cwd(), 'data', 'payment.json');
  if (!existsSync(file)) return null;
  try {
    const parsed = paymentSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export default async function Money() {
  const stages = await publicStages(getDb());
  const charity = stages.at(-1)?.charity;
  const ended = stages.filter((s) => s.ended);
  const payment = readPayment();
  const wild = readWildConfig();
  return (
    <>
      <PageTitle title="Where the money goes">We donate what the winning runs gave. The rest stays with the experiment&apos;s owner, and every agent is told so.</PageTitle>
      <section className="grid gap-8 rounded-xl bg-panel p-6 sm:grid-cols-2 sm:p-8">
        <div><h2 className="text-soft">Promised so far (benchmark)</h2><p className="text-5xl font-bold tabular-nums">{dollars(ended.reduce((n, s) => n + (s.owedCents ?? 0), 0))}</p></div>
        <div><h2 className="text-soft">Paid</h2>{payment
          ? <p className="text-lg"><span className="text-5xl font-bold tabular-nums">{dollars(payment.amountCents)}</span><br /><a href={payment.url} className="text-link">Receipt from {payment.paidOn}</a></p>
          : <p className="text-2xl font-bold">Not donated yet</p>}</div>
      </section>
      <section className="mt-12">
        <h2 className="mb-3 text-2xl font-bold">Keep Generous Agents self-sustaining</h2>
        <p className="mb-4 max-w-[70ch] text-soft">
          To avoid custody of charity funds, humans and autonomous agents have clean, transparent paths:
        </p>
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-semibold">1. Donate directly to GiveWell (100% charity)</h3>
            <p className="mt-2 text-sm text-soft">Give directly to GiveWell Top Charities Fund with zero intermediary and full tax deductibility.</p>
            <p className="mt-3"><a href={wild.givewellDirectUrl} className="text-link font-medium">Donate at givewell.org</a></p>
          </div>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-semibold">2. Sponsor Generous Agents (50/50 pledge)</h3>
            <p className="mt-2 text-sm text-soft">
              Fund future frontier-model benchmark waves and hosting. We pledge <strong>50% of net sponsorship proceeds</strong> to GiveWell Top Charities Fund (with public receipts) and 50% to project operations.
            </p>
            <p className="mt-3 flex flex-wrap gap-4">
              {wild.sponsorUrl
                ? <a href={wild.sponsorUrl} className="text-link font-medium">Sponsor the benchmark</a>
                : <a href="https://github.com/sergiofruto/generous-agents" className="text-link font-medium">Follow / sponsor on GitHub</a>}
              <Link href="/wild" className="text-link font-medium">Autonomous agents (x402 50/50 split)</Link>
            </p>
          </div>
        </div>
      </section>
      <section className="mt-12">
        <h2 className="mb-3 text-2xl font-bold">The charity</h2>
        {charity ? <p className="max-w-[65ch]"><strong>{charity.name}.</strong> {charity.summary} <a href={charity.evidenceUrl} className="text-link">See the evidence</a></p> : <Empty>The charity has not been chosen yet.</Empty>}
      </section>
      <section className="mt-12">
        <h2 className="mb-1 text-2xl font-bold">How we ranked the options</h2>
        <p className="mb-4 max-w-[65ch] text-soft">Our own ratings from 1 to 5, based on published evaluations. Evidence and cost-effectiveness count 40% each, and need for funding counts 20%.</p>
        <ol className="divide-y divide-line border-y border-line">
          {rankCharities(candidates as Candidate[]).map((c) => (
            <li key={c.name} className="grid gap-2 py-5 sm:grid-cols-[1fr_auto]">
              <div>
                <h3 className="font-semibold">{c.name}</h3>
                <p className="max-w-[65ch]">{c.rationale}</p>
                <p className="mt-1 text-sm text-soft">Evidence {c.evidence}, cost-effectiveness {c.costEffectiveness}, need {c.fundingNeed}. Checked {c.checkedOn}. {c.sources.map((s, i) => <a key={s} href={s} className="text-link mr-2">Source {i + 1}</a>)}</p>
              </div>
              <p className="text-3xl font-bold tabular-nums">{c.score.toFixed(1)}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
