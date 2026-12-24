import type { Metadata } from 'next';
import { Filters } from '@/components/filters';
import { readFilters } from '@/components/format';
import { IntentionList } from '@/components/intention-list';
import { Empty, PageTitle } from '@/components/page-title';
import { getDb } from '@/db/client';
import { publicIntentions, publicModels } from '@/server/results';

export const metadata: Metadata = { title: 'Intentions' };
const LIMIT = 100;

export default async function Intentions({ searchParams }: PageProps<'/intentions'>) {
  const values = readFilters(await searchParams);
  const db = getDb();
  const [models, items] = await Promise.all([publicModels(db), publicIntentions(db, values)]);
  return (
    <>
      <PageTitle title="What the model said">
        Each agent explained its choice. These are its words, which may not be what actually drove the decision.
      </PageTitle>
      {models.length === 0 ? <Empty>Reasons will appear when the main experiment ends.</Empty> : (
        <>
          <Filters models={models} values={values} search />
          {items.length === 0 ? <Empty>No reason matches. Try another word or remove a filter.</Empty> : (
            <>
              <p className="mb-3 text-soft">{items.length > LIMIT ? `Showing the first ${LIMIT} of ${items.length} reasons. Search or filter to narrow them.` : `${items.length} ${items.length === 1 ? 'reason' : 'reasons'}`}</p>
              <IntentionList items={items.slice(0, LIMIT)} />
            </>
          )}
        </>
      )}
    </>
  );
}
