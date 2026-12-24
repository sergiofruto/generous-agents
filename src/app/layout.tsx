import type { Metadata } from 'next';
import { Bricolage_Grotesque } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

const body = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-body' });

export const metadata: Metadata = {
  title: { default: 'Generous Agents', template: '%s | Generous Agents' },
  description: 'An experiment: do AI agents donate more when they compete for generosity?',
};

const links = [['Leaderboard', '/leaderboard'], ['Intentions', '/intentions'], ['Method', '/method'], ['Money', '/money']] as const;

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
      </body>
    </html>
  );
}
