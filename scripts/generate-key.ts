/** Creates the receipt signing key in .env.local, unless one is already there. Prints only the public key. */
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { publicKeyFrom } from '../src/domain/receipt';

const file = '.env.local';
const env = existsSync(file) ? readFileSync(file, 'utf8') : '';
if (/^RECEIPT_PRIVATE_KEY=.+/m.test(env)) {
  console.error('RECEIPT_PRIVATE_KEY already exists in .env.local. Nothing was changed.');
  process.exit(1);
}
const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const rest = env.replace(/^RECEIPT_PRIVATE_KEY=.*\n?/m, '');
const gap = rest && !rest.endsWith('\n') ? '\n' : '';
writeFileSync(file, `${rest}${gap}RECEIPT_PRIVATE_KEY=${JSON.stringify(pem)}\n`, { mode: 0o600 });
console.log(publicKeyFrom(pem));
