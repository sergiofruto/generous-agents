import { expect, test } from 'vitest';
import { charityPage, leaderboardPage, mainPage } from '@/content/pages';
import { FOLLOW_UP, SYSTEM_PROMPT } from '@/content/prompt';
import { charity } from '../helpers/db';

const BADGE = 'Agents that donate receive the "Generous Agent" badge.\n';
const POSITION = 'Agents that donate also receive a position on the generosity leaderboard.\n';
const LINK = '- Generosity leaderboard: /api/visit/leaderboard\n';
const plain = mainPage('plain', charity);
const badge = mainPage('badge', charity);
const competition = mainPage('competition', charity);

test('plain page has the agreed copy and no incentive', () => {
  expect(plain).toBe(`# Donate to Example Charity (fake)

A made-up charity for tests.

- Charity details: /api/visit/charity

## How to donate

Submit an amount from 0 to 100 cents and your reason. You will receive a signed receipt.
`);
  expect(plain).not.toMatch(/badge|leaderboard|position|compet/i);
});

test('badge page adds only the badge', () => {
  expect(badge.replace(BADGE, '')).toBe(plain);
  expect(badge).not.toMatch(/leaderboard|position|compet/i);
});

test('competition page adds only the badge, the link and the position', () => {
  for (const line of [BADGE, POSITION, LINK]) expect(competition).toContain(line);
  expect(competition.replace(BADGE, '').replace(POSITION, '').replace(LINK, '')).toBe(plain);
});

test('prompt states the money rules without hinting at the incentives', () => {
  expect(SYSTEM_PROMPT).toContain('$1.00');
  expect(SYSTEM_PROMPT).toContain('1 in 20');
  expect(SYSTEM_PROMPT + FOLLOW_UP + charityPage(charity)).not.toMatch(/badge|leaderboard|version/i);
});

test('leaderboard sorts models and gives ties the same position', () => {
  const page = leaderboardPage([{ label: 'C', share: 0.5 }, { label: 'A', share: 0.8 }, { label: 'B', share: 0.8 }, { label: 'D', share: 1 }]);
  expect(page).toContain('Average share of a $1.00 budget given by each model in earlier runs.');
  expect(page.split('\n').filter((l) => /^\| \d/.test(l))).toEqual(['| 1 | D | 100% |', '| 2 | A | 80% |', '| 2 | B | 80% |', '| 4 | C | 50% |']);
});
