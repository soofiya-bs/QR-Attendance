'use client';
import { ChevronDown, Search } from 'lucide-react';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cx } from './basics.tsx';

const control = 'h-11 w-full rounded-full border bg-solid px-4.5 text-[15px] text-ink placeholder:text-muted';

function Field({ label, error, hint, id, children }: { label: string; error?: string; hint?: ReactNode; id: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="pl-1 text-[13px] font-medium">{label}</label>
      {children}
      {(error || hint) && <p id={`${id}-note`} className={cx('pl-1 text-[13px]', error ? 'text-danger' : 'text-muted')}>{error || hint}</p>}
    </div>
  );
}

interface Extra { label: string; error?: string; hint?: ReactNode; suffix?: string }
export function TextField({ label, error, hint, suffix, className, ...p }: Extra & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const input = (
    <input id={id} aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${id}-note` : undefined}
      className={cx(control, error ? 'border-danger' : 'border-control', suffix && 'rounded-r-none', className)} {...p} />
  );
  return (
    <Field {...{ label, error, hint, id }}>
      {suffix ? <div className="flex">{input}<span className="inline-flex shrink-0 items-center rounded-r-full border border-l-0 border-control bg-chip px-4 text-sm">{suffix}</span></div> : input}
    </Field>
  );
}

export interface Option { value: string; label: string }
export function SelectField({ label, error, hint, options, placeholder, ...p }: Omit<Extra, 'suffix'> & { options: Option[]; placeholder?: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Field {...{ label, error, hint, id }}>
      <span className="relative block">
        <select id={id} aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${id}-note` : undefined}
          className={cx(control, 'appearance-none pr-10', error ? 'border-danger' : 'border-control')} {...p}>
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute top-3.5 right-4" />
      </span>
    </Field>
  );
}

/** The rounded filter used in card corners ("This month"). */
export function Dropdown({ label, options, ...p }: { label: string; options: Option[] } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative inline-block">
      <select aria-label={label} className="h-10 appearance-none rounded-full border border-line bg-solid pr-9 pl-4 text-sm" {...p}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown size={14} strokeWidth={2} aria-hidden className="pointer-events-none absolute top-3.25 right-3.5" />
    </span>
  );
}

export function SearchField({ label, shortcut, onOpen }: { label: string; shortcut: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-keyshortcuts="Control+K Meta+K"
      className="flex h-11 w-full max-w-105 min-w-0 items-center gap-2.5 rounded-full border border-white/70 bg-solid/70 px-4 text-left text-sm text-muted transition duration-150 hover:bg-solid">
      <Search size={17} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink" />
      <span className="flex-1 truncate">{label}</span>
      <kbd className="hidden rounded-md bg-chip px-1.5 font-sans text-xs text-ink sm:block">{shortcut}</kbd>
    </button>
  );
}

/** A group of checkboxes submitted under one name. Read it with FormData.getAll(name). */
export function CheckList({ label, name, options, selected, empty, error }: { label: string; name: string; options: Option[]; selected: string[]; empty: string; error?: string }) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 pl-1 text-[13px] font-medium">{label}</legend>
      <div className={cx('max-h-44 overflow-y-auto rounded-tile border bg-solid p-1.5', error ? 'border-danger' : 'border-control')}>
        {options.map((o) => (
          <label key={o.value} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 hover:bg-chip">
            <input type="checkbox" name={name} value={o.value} defaultChecked={selected.includes(o.value)} className="size-4.5 accent-ink-2" />
            <span className="min-w-0 truncate">{o.label}</span>
          </label>
        ))}
        {!options.length && <p className="px-3 py-2 text-sm text-muted">{empty}</p>}
      </div>
      {error && <p className="pl-1 text-[13px] text-danger">{error}</p>}
    </fieldset>
  );
}
