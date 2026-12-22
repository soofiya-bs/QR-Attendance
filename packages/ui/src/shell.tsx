'use client';
import { ChevronUp } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { cx, type Icon } from './basics.tsx';

export interface NavItemProps { href: string; label: string; icon: Icon; active?: boolean; soon?: string; collapsed?: boolean; onClick?: () => void }
export function NavItem({ href, label, icon: I, active, soon, collapsed, onClick }: NavItemProps) {
  return (
    <Link href={href} onClick={onClick} aria-current={active ? 'page' : undefined} title={collapsed ? label : undefined}
      className={cx('flex h-10 items-center gap-2.5 rounded-full pl-1 text-[14.5px] transition duration-150', collapsed ? 'w-10' : 'pr-3', active ? 'bg-accent text-on-accent' : 'hover:bg-solid/60')}>
      <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', active ? 'bg-white/12' : 'bg-chip')}><I size={16} strokeWidth={1.75} aria-hidden /></span>
      <span className={collapsed ? 'sr-only' : 'flex-1 truncate'}>{label}</span>
      {soon && !collapsed && <span className={cx('text-xs', active ? 'opacity-80' : 'text-muted')}>{soon}</span>}
    </Link>
  );
}

export function NavGroup({ title, collapsed, children }: { title: string; collapsed?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div role="group" aria-label={title} className="grid gap-0.5">
      {collapsed ? <span aria-hidden className="mx-2 my-2 h-px bg-line" /> : (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-3 flex h-9 items-center justify-between rounded-full px-2 text-sm font-medium">
          {title}
          <ChevronUp size={15} strokeWidth={2} aria-hidden className={cx('transition duration-150', !open && 'rotate-180')} />
        </button>
      )}
      {(open || collapsed) && children}
    </div>
  );
}

export function Sidebar({ brand, toggle, menuLabel, collapsed, footer, children }: { brand: ReactNode; toggle?: ReactNode; menuLabel: string; collapsed?: boolean; footer: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <div className={cx('px-2 pt-5 pb-4', collapsed && 'px-0')}>{brand}</div>
      <div className={cx('flex h-10 items-center pb-1', collapsed ? 'justify-center' : 'justify-between px-2')}>
        {!collapsed && <span className="text-[17px] font-medium">{menuLabel}</span>}
        {toggle}
      </div>
      <nav aria-label={menuLabel} className="min-h-0 flex-1 overflow-y-auto px-0.5 pt-1 pb-6 [scrollbar-width:thin]">{children}</nav>
      <div className="pb-4">{footer}</div>
    </div>
  );
}

export function TopBar({ search, children }: { search: ReactNode; children: ReactNode }) {
  return <div className="flex h-20 items-center justify-between gap-3">{search}<div className="flex shrink-0 items-center gap-2">{children}</div></div>;
}

export function TabBar({ label, children }: { label: string; children: ReactNode }) {
  return <nav aria-label={label} className="frosted fixed inset-x-3 bottom-3 z-20 flex justify-around rounded-full bg-solid/95 p-1.5 md:hidden">{children}</nav>;
}
export function tabClass(active: boolean) {
  return cx('flex h-12 min-w-16 flex-col items-center justify-center rounded-full px-3 text-[11.5px]', active ? 'bg-accent text-on-accent' : 'text-ink');
}
