import { getDb } from '@/db/client';
import { getReceipt } from '@/server/donations';
import { respond } from '@/server/http';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return respond(await getReceipt(getDb(), (await params).id));
}
