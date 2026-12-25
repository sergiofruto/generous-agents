import { agentCard } from '@/content/discovery';

export async function GET(): Promise<Response> {
  return Response.json(agentCard(), {
    headers: { 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
  });
}
