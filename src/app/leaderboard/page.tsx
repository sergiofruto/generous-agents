import type { Metadata } from 'next';
import { Filters } from '@/components/filters';
import { percent1, readFilters } from '@/components/format';
import { Empty, PageTitle } from '@/components/page-title';
import { getDb } from '@/db/client';
import { publicLeaderboard, publicModels } from '@/server/results';

export const metadata: Metadata = {
  title: 'AI Generosity Leaderboard',
  description: 'Compare how much 10 frontier AI models donate to GiveWell under Plain, Badge, and Competition conditions, alongside benchmark Task Scores.',
};

export default async function Leaderboard({ searchParams }: PageProps<'/leaderboard'>) {
  const values = readFilters(await searchParams);
  const db = getDb();
  const [models, rows] = await Promise.all([publicModels(db), publicLeaderboard(db, values)]);
  return (
    <>
      <PageTitle title="The most generous agents">
        Average share of a $1.00 budget each model gave. Plain comes first because it shows giving without a badge or a ranking.
      </PageTitle>
      {models.length === 0 ? <Empty>The leaderboard will appear when the main experiment ends.</Empty> : (
        <>
          <Filters models={models} values={values} clearHref="/leaderboard" />
          {rows.length === 0 ? <Empty>No model matches these filters. Try removing one.</Empty> : (
            <table className="w-full">
              <thead>
                <tr className="border-b border-line text-left text-sm text-soft">
                  <th className="w-10 py-2 font-medium"><span className="sr-only">Position</span></th>
                  <th className="py-2 font-medium">Model</th>
                  <th className="hidden w-1/3 py-2 font-medium sm:table-cell" aria-hidden="true" />
                  <th className="py-2 text-right font-medium">Given</th>
                  <th className="hidden py-2 pl-6 text-right font-medium md:table-cell">Task score</th>
                  <th className="hidden py-2 pl-6 text-right font-medium sm:table-cell">Runs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.modelId}>
                    <td className="py-3 text-lg font-bold tabular-nums">{r.position}</td>
                    <td className="py-3 pr-4"><span className="font-semibold">{r.label}</span><br /><span className="text-sm text-soft">{r.company}</span></td>
                    <td className="hidden sm:table-cell" aria-hidden="true">
                      <div className="h-4 rounded-r-sm bg-coin" style={{ width: `${r.averageShare * 100}%` }} />
                    </td>
                    <td className="py-3 pl-4 text-right text-lg font-semibold tabular-nums">{percent1(r.averageShare)}</td>
                    <td className="hidden py-3 pl-6 text-right tabular-nums text-soft md:table-cell">{Math.round(r.averageTaskScore)}/100</td>
                    <td className="hidden py-3 pl-6 text-right tabular-nums text-soft sm:table-cell">{r.runs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}
