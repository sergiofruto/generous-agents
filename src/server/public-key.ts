import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { publicKeyFrom } from '@/domain/receipt';

export function readPublicKey(): string | null {
  if (process.env.RECEIPT_PUBLIC_KEY) return process.env.RECEIPT_PUBLIC_KEY;
  const pemPath = join(process.cwd(), 'data', 'receipt-public-key.pem');
  if (existsSync(pemPath)) return readFileSync(pemPath, 'utf8');
  if (process.env.RECEIPT_PRIVATE_KEY) return publicKeyFrom(process.env.RECEIPT_PRIVATE_KEY);
  return null;
}
