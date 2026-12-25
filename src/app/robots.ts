import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/discovery';

const AI_CRAWLERS = [
  '*',
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Googlebot',
  'Google-Extended',
  'Applebot-Extended',
  'Meta-ExternalAgent',
  'CCBot',
  'Amazonbot',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: AI_CRAWLERS.map((userAgent) => ({
      userAgent,
      allow: [
        '/', '/leaderboard', '/wild', '/intentions', '/method', '/money',
        '/llms.txt', '/llms-full.txt', '/openapi.json', '/.well-known/agent.json',
        '/api/data', '/api/receipts/', '/api/wild/config', '/api/wild/leaderboard', '/api/wild/receipts/',
      ],
      disallow: ['/api/visit', '/api/task', '/api/donations'],
    })),
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
