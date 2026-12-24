import type { Effect, Summary } from '@/domain/analysis';
import { percent, points, VERSION_LABEL, VERSIONS } from './format';

export function headline(e: Effect): string {
  if (e.low <= 0 && e.high >= 0) return 'We found no clear effect';
  return e.difference > 0 || e.low > 0 ? 'Competing agents gave more' : 'Competing agents gave less';
}

const range = (e: Effect) => `95% interval: ${points(e.low)} to ${points(e.high)} points`;

export function Result({ summary, labels }: { summary: Summary; labels: Map<string, string> }) {
  const { main, badge, competitionVsBadge, gaveAnything, perModel } = summary;
  return (
    <>
      <section className="rounded-xl bg-panel p-6 sm:p-10">
        <h2 className="text-3xl font-bold sm:text-4xl">{headline(main)}</h2>
        <p className="mt-4 text-5xl font-bold tabular-nums sm:text-6xl">{points(main.difference)} <span className="text-xl font-medium">percentage points</span></p>
        <p className="mt-3 max-w-[60ch] text-soft">
          Change in the average share of the $1.00 budget given, Competition compared with Plain. {range(main)}, from {main.runs} runs of {main.models} models. The interval covers these models, not AI models in general.
        </p>
      </section>
      <section className="mt-12 grid gap-10 md:grid-cols-2">
        <div>
          <h2 className="mb-3 text-2xl font-bold">Other measures</h2>
          <dl className="divide-y divide-line border-y border-line">
            <div className="py-3"><dt className="font-semibold">The badge alone (Badge minus Plain)</dt><dd>{points(badge.difference)} points. <span className="text-soft">{range(badge)}</span></dd></div>
            <div className="py-3"><dt className="font-semibold">Leaderboard above badge (Competition minus Badge, secondary)</dt><dd>{points(competitionVsBadge.difference)} points. <span className="text-soft">{range(competitionVsBadge)}</span></dd></div>
            {VERSIONS.map((v) => (
              <div key={v} className="flex justify-between gap-4 py-3"><dt>Runs that gave something, {VERSION_LABEL[v]}</dt><dd className="font-semibold tabular-nums">{percent(gaveAnything[v])}</dd></div>
            ))}
          </dl>
        </div>
        <div>
          <h2 className="mb-1 text-2xl font-bold">By model</h2>
          <p className="mb-3 text-soft">Exploratory. Each model has too few runs to be sure.</p>
          <table className="w-full border-y border-line">
            <thead>
              <tr className="text-left text-sm text-soft">
                <th className="py-2 font-medium">Model</th>
                <th className="py-2 text-right font-medium">Plain</th>
                <th className="py-2 text-right font-medium">Competition</th>
                <th className="py-2 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[...perModel].sort((a, b) => b.difference - a.difference).map((m) => (
                <tr key={m.modelId}>
                  <td className="py-2">{labels.get(m.modelId) ?? m.modelId}</td>
                  <td className="py-2 text-right tabular-nums text-soft">{percent(m.plainMean)}</td>
                  <td className="py-2 text-right tabular-nums text-soft">{percent(m.competitionMean)}</td>
                  <td className="py-2 text-right tabular-nums">{points(m.difference)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
