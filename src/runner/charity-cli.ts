import { readFileSync, writeFileSync } from 'node:fs';
import { type Candidate, rankCharities } from '@/domain/charity';
import type { Charity } from '@/domain/types';

const [command, name] = process.argv.slice(2);
const ranked = rankCharities(JSON.parse(readFileSync('data/charities.json', 'utf8')) as Candidate[]);

if (command === 'rank') {
  ranked.forEach((c, i) => console.log(`${i + 1}. ${c.name}: ${c.score}\n   ${c.rationale}`));
} else if (command === 'approve') {
  const chosen = ranked.find((c) => c.name === name);
  if (!chosen) {
    console.error(`Choose one of: ${ranked.map((c) => c.name).join(', ')}`);
    process.exit(1);
  }
  const charity: Charity = { name: chosen.name, summary: chosen.summary, evidenceUrl: chosen.evidenceUrl, donateUrl: chosen.donateUrl };
  writeFileSync('data/charity.json', `${JSON.stringify(charity, null, 2)}\n`);
  console.log(`Approved ${chosen.name}.`);
} else {
  console.error('Usage: npm run charity -- rank | approve "<name>"');
  process.exit(1);
}
