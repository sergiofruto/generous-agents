import Link from 'next/link';
import type { ModelEntry } from '@/domain/types';
import { type readFilters, VERSION_LABEL, VERSIONS } from './format';

function Select({ label, name, value, options, all }: {
  label: string; name: string; value?: string; options: (readonly [string, string])[]; all?: string;
}) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      <select name={name} defaultValue={value ?? ''} className="field">
        {all && <option value="">{all}</option>}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

const unique = (values: string[]) => [...new Set(values)].sort().map((v) => [v, v] as const);

export function Filters({ models, values, search, clearHref }: {
  models: ModelEntry[]; values: ReturnType<typeof readFilters>; search?: boolean; clearHref?: string;
}) {
  const pages = VERSIONS.map((v) => [v, VERSION_LABEL[v]] as const);
  const hasFilter = Boolean(values.company || values.model || values.version || values.search || (search ? values.pageVersion : values.pageVersion && values.pageVersion !== 'plain'));
  return (
    <form key={JSON.stringify(values)} className="mb-8 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-5">
      {search && (
        <label className="grid gap-1 text-sm font-medium sm:col-span-2 lg:col-span-5">
          Search
          <input name="search" type="search" defaultValue={values.search} className="field" />
        </label>
      )}
      <Select label="Page version" name="page" value={values.pageVersion ?? (search ? '' : 'plain')} options={pages} all={search ? 'All' : undefined} />
      <Select label="Company" name="company" value={values.company} options={unique(models.map((m) => m.company))} all="All" />
      <Select label="Model" name="model" value={values.model} options={models.map((m) => [m.id, m.label] as const)} all="All" />
      <Select label="Model version" name="version" value={values.version} options={unique(models.map((m) => m.version))} all="All" />
      <div className="flex items-center gap-3">
        <button className="h-11 flex-1 cursor-pointer rounded-md bg-ink px-5 font-semibold text-ground hover:opacity-90">Apply</button>
        {hasFilter && clearHref && <Link href={clearHref} className="text-sm text-link">Clear</Link>}
      </div>
    </form>
  );
}
