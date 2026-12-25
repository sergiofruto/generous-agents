import { getDb } from '@/db/client';
import { readWildConfig, wildDonate } from '@/server/wild';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const input = await request.json().catch(() => null);
  const paymentHeader = request.headers.get('payment-signature') ?? request.headers.get('x-payment');
  const result = await wildDonate(getDb(), {
    config: readWildConfig(),
    resourceUrl: request.url,
    input,
    paymentHeader,
  });
  return Response.json(result.body, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store', ...(result.headers ?? {}) },
  });
}
