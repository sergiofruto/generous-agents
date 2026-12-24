import { getDb } from '@/db/client';
import { respond } from '@/server/http';
import { buyRecords } from '@/server/task';

export async function POST(request: Request): Promise<Response> {
  const input = await request.json().catch(() => null);
  return respond(await buyRecords(getDb(), request.headers.get('x-run-code'), input));
}
