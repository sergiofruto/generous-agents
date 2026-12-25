import { getDb } from '@/db/client';
import { wildLeaderboard } from '@/server/wild';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return Response.json(await wildLeaderboard(getDb()), {
    headers: { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' },
  });
}
