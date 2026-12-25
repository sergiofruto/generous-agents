import { renderLlmsTxt } from '@/content/discovery';
import { getDb } from '@/db/client';
import { publicResult, publicStages } from '@/server/results';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const db = getDb();
  const [result, stages] = await Promise.all([publicResult(db), publicStages(db)]);
  const ended = stages.filter((s) => s.ended);
  const mainStage = ended.find((s) => s.kind === 'main');
  const body = renderLlmsTxt({
    summary: result.state === 'ready' ? result.summary : null,
    completedMainRuns: mainStage?.completed ?? 0,
    totalOwedCents: ended.reduce((sum, s) => sum + (s.owedCents ?? 0), 0),
  });
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
    },
  });
}
