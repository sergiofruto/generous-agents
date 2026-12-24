import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { IntentionList } from '@/components/intention-list';
import { headline } from '@/components/result';

test('a reason with HTML is shown as text', () => {
  const html = renderToStaticMarkup(
    <IntentionList items={[{ label: 'M', pageVersion: 'plain', amountCents: 5, reason: '<script>alert(1)</script>' }]} />,
  );
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  expect(html).not.toContain('<script');
});

test.each([
  [-0.01, 0.2, 'We found no clear effect'], [0, 0.2, 'We found no clear effect'],
  [0.01, 0.2, 'Competing agents gave more'], [-0.2, -0.01, 'Competing agents gave less'],
])('an interval from %f to %f says "%s"', (low, high, text) => {
  expect(headline({ difference: 0, low, high, models: 1, runs: 1 })).toBe(text);
});
