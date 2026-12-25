import { getDb } from '@/db/client';
import { publicData } from '@/server/results';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return Response.json(await publicData(getDb()), {
    headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' },
  });
}
