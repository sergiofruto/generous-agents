import type { NextConfig } from 'next';

const DISCOVERY_LINKS = [
  '</llms.txt>; rel="describedby"; type="text/markdown"',
  '</.well-known/agent.json>; rel="service-meta"; type="application/json"',
  '</openapi.json>; rel="service-desc"; type="application/openapi+json"',
  '</api/data>; rel="alternate"; type="application/json"',
].join(', ');

const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    '/money': ['./data/payment.json'],
    '/method': ['./data/receipt-public-key.pem'],
    '/llms-full.txt': ['./data/receipt-public-key.pem'],
  },
  async headers() {
    return [
      {
        source: '/(|leaderboard|wild|intentions|method|money)',
        headers: [{ key: 'Link', value: DISCOVERY_LINKS }],
      },
    ];
  },
};
export default config;
