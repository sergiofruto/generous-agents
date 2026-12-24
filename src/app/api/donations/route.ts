import { getDb } from '@/db/client';
import { donate } from '@/server/donations';
import { respond } from '@/server/http';

export async function POST(request: Request): Promise<Response> {
  const key = process.env.RECEIPT_PRIVATE_KEY;
  if (!key) return respond({ status: 503, body: { error: 'Donations are not configured.' } });
  const input = await request.json().catch(() => null);
  return respond(await donate(getDb(), request.headers.get('x-run-code'), input, key));
}
