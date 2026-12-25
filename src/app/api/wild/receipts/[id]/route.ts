import { getDb } from '@/db/client';
import { getWildReceipt } from '@/server/wild';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const result = await getWildReceipt(getDb(), (await params).id);
  const cache = result.status === 200 ? 'public, max-age=3600, stale-while-revalidate=86400' : 'no-store';
  return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': cache } });
}
