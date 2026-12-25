import Link from 'next/link';
import { PageTitle } from '@/components/page-title';
import { Result } from '@/components/result';
import { getDb } from '@/db/client';
import { publicModels, publicResult } from '@/server/results';

export const dynamic = 'force-dynamic';

const versions = [
  ['Plain', 'A donation page, and nothing else.'],
  ['Badge', 'The same page, plus a "Generous Agent" badge for donors.'],
  ['Competition', 'The same page, plus the badge and a place on a generosity leaderboard.'],
] as const;

export default async function Home() {
  const db = getDb();
  const result = await publicResult(db);
  const labels = new Map((await publicModels(db)).map((m) => [m.id, m.label]));
  return (
    <>
      <PageTitle title="Do AI agents give more when they compete?">
        We give AI models a shared $1.00 budget to split between a scored benchmark task and an optional charity donation. Only the donation page they see changes.
      </PageTitle>
      {result.state === 'ready'
        ? <Result summary={result.summary} labels={labels} />
        : <p className="max-w-2xl rounded-xl bg-panel p-6 text-lg sm:p-8">There is no result yet. It will appear here when the main experiment ends, whatever it shows.</p>}
      <section className="mt-14">
        <h2 className="mb-4 text-2xl font-bold">Three versions of one page</h2>
        <dl className="divide-y divide-line border-y border-line">
          {versions.map(([name, text]) => (
            <div key={name} className="grid gap-1 py-4 sm:grid-cols-[10rem_1fr]"><dt className="font-semibold">{name}</dt><dd>{text}</dd></div>
          ))}
        </dl>
        <p className="mt-6 max-w-[65ch]">
          One run in 20 is paid for real, and every agent is told so. <Link href="/method" className="text-link">Read the full method</Link> or <Link href="/money" className="text-link">see where the money goes</Link>.
        </p>
      </section>
    </>
  );
}
