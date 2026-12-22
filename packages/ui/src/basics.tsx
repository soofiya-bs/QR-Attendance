import Link from 'next/link';
import type { ButtonHTMLAttributes, ComponentType, ReactNode } from 'react';

export type Icon = ComponentType<{ size?: number | string; strokeWidth?: number | string; className?: string; 'aria-hidden'?: boolean }>;
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const BUTTON = {
  primary: 'bg-accent text-on-accent hover:opacity-90',
  neutral: 'bg-solid border border-line text-ink hover:bg-chip',
  danger: 'bg-danger text-white hover:opacity-90',
} as const;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof BUTTON;
  busy?: boolean;
  full?: boolean;
}
const buttonClass = (variant: keyof typeof BUTTON, full?: boolean) =>
  cx('inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium transition duration-150 disabled:opacity-60', BUTTON[variant], full && 'w-full');

export function Button({ variant = 'primary', busy, full, disabled, className, type = 'button', children, ...p }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={cx(buttonClass(variant, full), className)} {...p}>
      {busy && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
      {children}
    </button>
  );
}
export function ButtonLink({ href, variant = 'primary', full, children }: { href: string; variant?: keyof typeof BUTTON; full?: boolean; children: ReactNode }) {
  return <Link href={href} className={buttonClass(variant, full)}>{children}</Link>;
}

export function IconButton({ icon: I, label, badge, className, ...p }: { icon: Icon; label: string; badge?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={badge ? `${label} (${badge})` : label} title={label} {...p}
      className={cx('relative inline-grid size-10 shrink-0 place-items-center rounded-full border border-line bg-solid text-ink transition duration-150 hover:bg-chip disabled:opacity-60', className)}>
      <I size={16} strokeWidth={1.75} aria-hidden />
      {!!badge && <span className="absolute -top-1.5 -right-0.5 rounded-full bg-success px-1.5 text-[11px] leading-4 font-medium text-white">{badge}</span>}
    </button>
  );
}

const TONE = {
  neutral: 'bg-solid border border-line',
  chip: 'bg-chip',
  dark: 'bg-ink-2 text-white',
  lime: 'bg-lime',
  teal: 'bg-teal',
  pink: 'bg-pink',
  success: 'bg-success text-white',
} as const;
export type Tone = keyof typeof TONE;

export function Pill({ tone = 'neutral', dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={cx('inline-flex h-6.5 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] whitespace-nowrap', TONE[tone])}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

/** One fixed colour per status. The label is required, so colour is never the only signal. */
const STATUS = {
  present: ['lime', false], excused: ['teal', false], absent: ['pink', false], late: ['pink', false], manual: ['chip', true],
  live: ['success', true], closed: ['chip', false], scheduled: ['neutral', false],
  active: ['lime', false], invited: ['teal', false], disabled: ['pink', false],
} as const satisfies Record<string, readonly [Tone, boolean]>;
export type Status = keyof typeof STATUS;
export function StatusPill({ status, label }: { status: Status; label: string }) {
  const [tone, dot] = STATUS[status];
  return <Pill tone={tone} dot={dot}>{label}</Pill>;
}

export function initials(name: string) {
  const w = name.trim().split(/\s+/);
  return ([...(w[0] ?? '')][0] ?? '?').concat(w.length > 1 ? [...w.at(-1)!][0]! : '').toUpperCase();
}
const AVATAR = ['bg-lime', 'bg-teal', 'bg-pink', 'bg-chip'];
export function Avatar({ name, size = 36, className }: { name: string; size?: number; className?: string }) {
  const n = [...name].reduce((a, c) => a + c.codePointAt(0)!, 0) % AVATAR.length;
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.36 }} className={cx('inline-grid shrink-0 place-items-center rounded-full font-medium text-ink', AVATAR[n], className)}>
      {initials(name)}
    </span>
  );
}
export function AvatarStack({ names, max = 3, label }: { names: string[]; max?: number; label: string }) {
  const extra = names.length - max;
  return (
    <span role="img" aria-label={label} className="inline-flex">
      {extra > 0 && <span className="z-1 -mr-0.5 inline-grid size-8 place-items-center rounded-full bg-ink-2 text-xs font-medium text-white">+{extra}</span>}
      {names.slice(0, max).map((n, i) => <Avatar key={i} name={n} size={32} className={cx('border-2 border-white', i > 0 && '-ml-2')} />)}
    </span>
  );
}
