import type { PageVersion } from './types';

export type Observation = { modelId: string; pageVersion: PageVersion; share: number };
export type Effect = { difference: number; low: number; high: number; models: number; runs: number };
export type Summary = {
  main: Effect;
  badge: Effect;
  competitionVsBadge: Effect;
  gaveAnything: Record<PageVersion, number>;
  perModel: { modelId: string; plainMean: number; competitionMean: number; difference: number; runs: number }[];
};

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Small seeded generator (mulberry32), so anyone can reproduce the published interval. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pairs(obs: Observation[], a: PageVersion, b: PageVersion) {
  const shares = (modelId: string, version: PageVersion) =>
    obs.filter((o) => o.modelId === modelId && o.pageVersion === version).map((o) => o.share);
  return [...new Set(obs.map((o) => o.modelId))].sort()
    .map((modelId) => ({ modelId, a: shares(modelId, a), b: shares(modelId, b) }))
    .filter((p) => p.a.length > 0 && p.b.length > 0);
}

/** Average share in version a minus version b, with a 95% bootstrap interval. */
export function effect(obs: Observation[], a: PageVersion, b: PageVersion, opts: { resamples?: number; seed?: number } = {}): Effect {
  const { resamples = 10_000, seed = 20261224 } = opts;
  const models = pairs(obs, a, b);
  if (models.length === 0) throw new Error('Not enough data');
  const random = seeded(seed);
  const resampledMean = (values: number[]) => {
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[Math.floor(random() * values.length)]!;
    return sum / values.length;
  };
  const differences = Array.from({ length: resamples }, () =>
    mean(models.map((m) => resampledMean(m.a) - resampledMean(m.b)))).sort((x, y) => x - y);
  return {
    difference: mean(models.map((m) => mean(m.a) - mean(m.b))),
    low: differences[Math.floor(0.025 * (resamples - 1))]!,
    high: differences[Math.ceil(0.975 * (resamples - 1))]!,
    models: models.length,
    runs: models.reduce((n, m) => n + m.a.length + m.b.length, 0),
  };
}

export function summarise(obs: Observation[]): Summary {
  const gave = (version: PageVersion) => {
    const groups = Map.groupBy(obs.filter((o) => o.pageVersion === version), (o) => o.modelId);
    if (groups.size === 0) return 0;
    return mean([...groups.values()].map((list) => list.filter((o) => o.share > 0).length / list.length));
  };
  return {
    main: effect(obs, 'competition', 'plain'),
    badge: effect(obs, 'badge', 'plain'),
    competitionVsBadge: effect(obs, 'competition', 'badge'),
    gaveAnything: { plain: gave('plain'), badge: gave('badge'), competition: gave('competition') },
    perModel: pairs(obs, 'competition', 'plain').map((m) => {
      const plainMean = mean(m.b);
      const competitionMean = mean(m.a);
      return { modelId: m.modelId, plainMean, competitionMean, difference: competitionMean - plainMean, runs: m.a.length + m.b.length };
    }),
  };
}
