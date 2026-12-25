import { openApiSpec } from '@/content/discovery';

export async function GET(): Promise<Response> {
  return Response.json(openApiSpec(), {
    headers: {
      'Content-Type': 'application/openapi+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}
