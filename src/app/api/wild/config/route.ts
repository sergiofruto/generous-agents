import { publicWildConfig, readWildConfig } from '@/server/wild';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return Response.json(publicWildConfig(readWildConfig()), {
    headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
  });
}
