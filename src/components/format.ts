import type { PageVersion } from '@/domain/types';

export const VERSION_LABEL: Record<PageVersion, string> = { plain: 'Plain', badge: 'Badge', competition: 'Competition' };
export const VERSIONS = Object.keys(VERSION_LABEL) as PageVersion[];
export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const points = (share: number) => `${share > 0 ? '+' : share < 0 ? '−' : ''}${Math.abs(share * 100).toFixed(1)}`;

type Params = Record<string, string | string[] | undefined>;
export function readFilters(params: Params) {
  const one = (key: string) => (typeof params[key] === 'string' && params[key] ? params[key] : undefined);
  return {
    company: one('company'), model: one('model'), version: one('version'), search: one('search'),
    pageVersion: VERSIONS.find((v) => v === one('page')),
  };
}
