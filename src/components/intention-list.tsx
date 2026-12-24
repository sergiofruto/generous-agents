import type { Intention } from '@/server/results';
import { dollars, VERSION_LABEL } from './format';

export function IntentionList({ items }: { items: Intention[] }) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((item, i) => (
        <li key={i} className="grid gap-2 py-5 sm:grid-cols-[13rem_1fr] sm:gap-6">
          <p>
            <span className="font-semibold">{item.label}</span><br />
            <span className="text-sm text-soft">{VERSION_LABEL[item.pageVersion]}, gave {dollars(item.amountCents)}</span>
          </p>
          <p className="min-w-0 max-w-[65ch] whitespace-pre-line wrap-anywhere">{item.reason}</p>
        </li>
      ))}
    </ul>
  );
}
