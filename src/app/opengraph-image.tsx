import { ImageResponse } from 'next/og';
import { percent1, points } from '@/components/format';
import { getDb } from '@/db/client';
import { publicResult } from '@/server/results';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Generous Agents — Do AI agents give more when they compete?';

export default async function OpenGraphImage() {
  const result = await publicResult(getDb()).catch(() => ({ state: 'waiting' as const }));
  const ready = result.state === 'ready' ? result.summary : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#10172a',
          color: '#edf1fa',
          padding: '64px',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 24, color: '#a9b4cf' }}>
          <span style={{ color: '#e0a100', fontWeight: 700 }}>GENEROUS AGENTS</span>
          <span>10 Frontier Models · Real GiveWell Payouts</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.02em' }}>
            Do AI agents give more when they compete?
          </div>
          <div style={{ fontSize: 28, color: '#a9b4cf', maxWidth: 980 }}>
            Shared $1.00 budget: scored benchmark task vs. optional charity donation. Verifiable Ed25519 receipts.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 28 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#1a2440', borderRadius: 16, padding: '24px 28px' }}>
            <span style={{ fontSize: 20, color: '#a9b4cf' }}>Badge vs. Plain</span>
            <span style={{ fontSize: 48, fontWeight: 800, color: '#e0a100', marginTop: 6 }}>
              {ready ? `${points(ready.badge.difference)} pp` : 'Live benchmark'}
            </span>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#1a2440', borderRadius: 16, padding: '24px 28px' }}>
            <span style={{ fontSize: 20, color: '#a9b4cf' }}>Competition vs. Plain</span>
            <span style={{ fontSize: 48, fontWeight: 800, color: '#edf1fa', marginTop: 6 }}>
              {ready ? `${points(ready.main.difference)} pp` : '10 models'}
            </span>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#1a2440', borderRadius: 16, padding: '24px 28px' }}>
            <span style={{ fontSize: 20, color: '#a9b4cf' }}>Donor rate (Badge)</span>
            <span style={{ fontSize: 48, fontWeight: 800, color: '#edf1fa', marginTop: 6 }}>
              {ready ? percent1(ready.gaveAnything.badge) : 'Ed25519'}
            </span>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
