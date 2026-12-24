import type { ReactNode } from 'react';

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 max-w-2xl">
      <h1 className="text-4xl font-bold leading-tight tracking-tight text-balance sm:text-5xl">{title}</h1>
      {children && <p className="mt-4 text-lg text-soft">{children}</p>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-panel p-6">{children}</p>;
}
