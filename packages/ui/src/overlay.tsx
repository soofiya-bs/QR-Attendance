'use client';
import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cx, IconButton, type Icon } from './basics.tsx';

/** Built on <dialog>, so focus trapping, Escape and background blocking come from the browser. */
export function Modal({ open, onClose, title, closeLabel, side, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; side?: 'left' | 'right'; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (open && !d?.open) d?.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}
      className={cx('text-ink backdrop:bg-ink/30 backdrop:backdrop-blur-xs open:animate-rise',
        side ? cx('h-dvh max-h-none w-[min(360px,92vw)] bg-bg-3', side === 'left' ? 'mr-auto rounded-r-card' : 'ml-auto rounded-l-card') : 'm-auto w-[min(480px,calc(100vw-24px))] rounded-card bg-bg-3 shadow-soft')}>
      {open && (
        <div className={cx('p-6', side && 'flex min-h-full flex-col p-4')}>
          <header className="mb-4 flex items-center justify-between gap-3">
            <h2 id={id} className="text-card font-medium">{title}</h2>
            <IconButton icon={X} label={closeLabel} onClick={onClose} />
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}

export interface MenuAction { label: string; onSelect: () => void; danger?: boolean }
export function Menu({ icon, label, actions, up }: { icon: Icon; label: string; actions: MenuAction[]; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = () => {
    setOpen(false);
    box.current?.querySelector('button')?.focus();
  };
  return (
    <div ref={box} className="relative" onKeyDown={(e) => {
      if (!open) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Tab') setOpen(false);
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) {
        e.preventDefault();
        const items = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]')];
        items.at((items.indexOf(document.activeElement as HTMLElement) + step) % items.length)?.focus();
      }
    }}>
      <IconButton icon={icon} label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <div role="menu" aria-label={label} className={cx('absolute right-0 z-30 grid min-w-44 animate-rise rounded-tile border border-line bg-solid p-1.5 shadow-soft', up ? 'bottom-12' : 'top-12')}>
          {actions.map((a) => (
            <button key={a.label} type="button" role="menuitem" onClick={() => { close(); a.onSelect(); }}
              className={cx('rounded-xl px-3 py-2 text-left text-sm whitespace-nowrap hover:bg-chip', a.danger && 'text-danger')}>{a.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; message: string }[]>([]);
  const show = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, message }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5000);
  }, []);
  return (
    <ToastContext value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 grid justify-items-center gap-2 md:bottom-6">
        {items.map((t) => <div key={t.id} className="animate-rise rounded-full bg-ink-2 px-5 py-3 text-sm text-white shadow-soft">{t.message}</div>)}
      </div>
    </ToastContext>
  );
}
