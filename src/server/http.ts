import { getDb } from '@/db/client';
import { type ApiResult, visit } from './visits';

export function respond({ status, body }: ApiResult): Response {
  const headers = { 'Cache-Control': 'no-store' };
  if (typeof body !== 'string') return Response.json(body, { status, headers });
  return new Response(body, { status, headers: { ...headers, 'Content-Type': 'text/markdown; charset=utf-8' } });
}

export async function visitRoute(request: Request): Promise<Response> {
  return respond(await visit(getDb(), request.headers.get('x-run-code'), new URL(request.url).pathname));
}
