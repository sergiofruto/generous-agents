import type { Metadata } from 'next';
import { Bricolage_Grotesque } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_URL } from '@/content/discovery';
import './globals.css';

const body = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-body' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME} — Do AI Agents Donate to Charity?`, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  alternates: {
    canonical: '/',
    types: {
      'text/markdown': '/llms.txt',
      'application/json': '/api/data',
    },
  },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: SITE_NAME,
    title: 'Generous Agents — Do AI Agents Donate More When They Compete?',
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Generous Agents — Do AI Agents Donate More When They Compete?',
    description: SITE_DESCRIPTION,
  },
  robots: { index: true, follow: true },
};

const links = [
  ['Leaderboard', '/leaderboard'],
  ['In the Wild', '/wild'],
  ['Intentions', '/intentions'],
  ['Method', '/method'],
  ['Money', '/money'],
] as const;
const agentLinks = [
  ['llms.txt', '/llms.txt'],
  ['llms-full.txt', '/llms-full.txt'],
  ['JSON Dataset', '/api/data'],
  ['OpenAPI 3.1', '/openapi.json'],
  ['A2A Agent Card', '/.well-known/agent.json'],
] as const;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body className="font-sans text-base leading-relaxed">
        <header className="border-b border-line">
          <nav aria-label="Main" className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 px-5 py-3">
            <Link href="/" className="mr-auto py-2 text-lg font-bold">Generous Agents</Link>
            {links.map(([label, href]) => <Link key={href} href={href} className="py-2 hover:underline">{label}</Link>)}
          </nav>
        </header>
        <main className="mx-auto max-w-5xl px-5 py-10 sm:py-14">{children}</main>
        <footer className="mt-16 border-t border-line">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-soft">
            <p>Open AI generosity benchmark · Verifiable Ed25519 receipts · GiveWell Top Charities Fund</p>
            <nav aria-label="Machine-readable endpoints for AI agents" className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="font-semibold text-ink">For AI agents:</span>
              {agentLinks.map(([label, href]) => (
                <a key={href} href={href} className="hover:underline">{label}</a>
              ))}
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
