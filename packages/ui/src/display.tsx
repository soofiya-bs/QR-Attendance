import type { ReactNode } from 'react';
import { cx, type Icon } from './basics.tsx';

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('frosted min-w-0 rounded-card p-5 sm:p-6', className)}>
      {(title || actions) && (
        <header className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-3">
          <h2 className="text-card font-medium">{title}</h2>
          <div className="flex gap-1.5">{actions}</div>
        </header>
      )}
      {children}
    </section>
  );
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-[34px] leading-tight font-medium tracking-tight sm:text-title">{children}</h1>
      {actions}
    </div>
  );
}

/** Up to three figures over the pink / teal / lime bar. */
export function StatRow({ stats }: { stats: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
      {stats.map((s, i) => (
        <div key={s.label} className="flex flex-col pr-1">
          <dt className="pr-2 text-[13.5px] text-muted">{s.label}</dt>
          <dd className="mt-1 mb-3 text-stat font-medium tabular-nums">{s.value}</dd>
          <span aria-hidden className={cx('mt-auto h-1 rounded-full', ['bg-pink', 'bg-teal', 'bg-lime'][i % 3])} />
        </div>
      ))}
    </dl>
  );
}

const TILE = { lime: ['bg-lime', 'bg-lime-deep'], teal: ['bg-teal', 'bg-teal-deep'], pink: ['bg-pink', 'bg-pink-deep'] } as const;
export function PastelTile({ tone, title, note, count, action }: { tone: keyof typeof TILE; title: string; note: ReactNode; count: ReactNode; action?: ReactNode }) {
  const [bg, bubble] = TILE[tone];
  return (
    <div className={cx('flex min-h-32 flex-col justify-between rounded-tile p-4 text-ink', bg)}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="max-w-32 leading-snug font-medium">{title}</h3>
        {action}
      </div>
      <div className="flex items-end justify-between gap-2">
        <p className="text-[12.5px] leading-snug">{note}</p>
        <span className={cx('inline-grid h-10 min-w-10 place-items-center rounded-full px-2.5 font-medium tabular-nums', bubble)}>{count}</span>
      </div>
    </div>
  );
}

export function TimelineItem({ icon: I, date, time, children }: { icon: Icon; date: string; time: string; children: ReactNode }) {
  return (
    <li className="grid animate-rise grid-cols-[52px_minmax(0,1fr)] gap-2.5">
      <div className="text-[12px] leading-snug">
        <span className="mb-1.5 grid size-9 place-items-center rounded-full bg-chip"><I size={16} strokeWidth={1.75} aria-hidden /></span>
        <span className="block font-medium">{date}</span>
        <span className="block text-muted tabular-nums">{time}</span>
      </div>
      <div className="rounded-tile border border-white bg-solid/75 p-3.5">{children}</div>
    </li>
  );
}

export interface Column<T> { key: string; header: string; cell: (row: T) => ReactNode; className?: string; srOnlyHeader?: boolean }
export function DataTable<T extends { id: string }>({ caption, columns, rows, empty }: { caption: string; columns: Column<T>[]; rows: T[]; empty: ReactNode }) {
  if (!rows.length) return <>{empty}</>;
  return (
    <div className="-mx-2 overflow-x-auto px-2" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full border-collapse text-left text-[14.5px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col" className={cx('pr-4 pb-2 text-[13px] font-normal text-muted', c.className)}>{c.srOnlyHeader ? <span className="sr-only">{c.header}</span> : c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="h-13 border-t border-line">
              {columns.map((c) => <td key={c.key} className={cx('py-1.5 pr-4', c.className)}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmptyState({ icon: I, title, children, action }: { icon: Icon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-1.5 px-4 py-8 text-center">
      <span className="mb-1 grid size-12 place-items-center rounded-full bg-chip"><I size={20} strokeWidth={1.75} aria-hidden /></span>
      <p className="font-medium">{title}</p>
      {children && <p className="max-w-90 text-sm text-muted">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'error' | 'success' | 'info'; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={cx('rounded-tile px-4 py-3 text-sm', { error: 'border border-danger bg-solid text-danger', success: 'bg-lime', info: 'bg-chip' }[tone])}>
      {children}
    </p>
  );
}

export function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={total} className="h-1.5 overflow-hidden rounded-full bg-chip">
      <div className="h-full rounded-full bg-teal transition-[width] duration-200" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
    </div>
  );
}
