import Link from 'next/link';
import type { Metadata } from 'next';
import { Filters } from '@/components/filters';
import { readFilters, readPage } from '@/components/format';
import { IntentionList } from '@/components/intention-list';
import { Empty, PageTitle } from '@/components/page-title';
import { getDb } from '@/db/client';
import { publicIntentions, publicModels } from '@/server/results';

export const metadata: Metadata = {
  title: 'AI Model Donation Intentions',
  description: 'Searchable stated reasons from every AI model explaining why it donated to charity or spent its $1.00 budget on the benchmark task.',
};
const LIMIT = 50;

function pageHref(values: ReturnType<typeof readFilters>, p: number): string {
  const q = new URLSearchParams();
  if (values.pageVersion) q.set('page', values.pageVersion);
  if (values.company) q.set('company', values.company);
  if (values.model) q.set('model', values.model);
  if (values.version) q.set('version', values.version);
  if (values.search) q.set('search', values.search);
  if (p > 1) q.set('p', String(p));
  const qs = q.toString();
  return qs ? `/intentions?${qs}` : '/intentions';
}

export default async function Intentions({ searchParams }: PageProps<'/intentions'>) {
  const rawParams = await searchParams;
  const values = readFilters(rawParams);
  const db = getDb();
  const [models, items] = await Promise.all([publicModels(db), publicIntentions(db, values)]);
  const totalPages = Math.max(1, Math.ceil(items.length / LIMIT));
  const current = Math.min(readPage(rawParams), totalPages);
  const start = (current - 1) * LIMIT;
  const slice = items.slice(start, start + LIMIT);

  return (
    <>
      <PageTitle title="What the model said">
        Each agent explained its choice. These are its words, which may not be what actually drove the decision.
      </PageTitle>
      {models.length === 0 ? <Empty>Reasons will appear when the main experiment ends.</Empty> : (
        <>
          <Filters models={models} values={values} search clearHref="/intentions" />
          {items.length === 0 ? <Empty>No reason matches. Try another word or remove a filter.</Empty> : (
            <>
              <p className="mb-3 text-soft">
                {items.length > LIMIT
                  ? `Showing ${start + 1}–${start + slice.length} of ${items.length} reasons (page ${current} of ${totalPages}).`
                  : `${items.length} ${items.length === 1 ? 'reason' : 'reasons'}`}
              </p>
              <IntentionList items={slice} />
              {totalPages > 1 && (
                <nav aria-label="Pagination" className="mt-8 flex items-center justify-between border-t border-line pt-4">
                  {current > 1
                    ? <Link href={pageHref(values, current - 1)} className="text-link">Previous page</Link>
                    : <span className="text-soft">Previous page</span>}
                  <span className="text-sm text-soft">Page {current} of {totalPages}</span>
                  {current < totalPages
                    ? <Link href={pageHref(values, current + 1)} className="text-link">Next page</Link>
                    : <span className="text-soft">Next page</span>}
                </nav>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
