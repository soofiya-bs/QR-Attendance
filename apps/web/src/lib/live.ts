'use client';
import { useEffect, useRef } from 'react';

/** One event stream per tab, shared by every component and closed while the tab is hidden. */
const listeners = new Set<() => void>();
let source: EventSource | null = null;
const wake = () => listeners.forEach((l) => l());

function sync() {
  const wanted = listeners.size > 0 && document.visibilityState === 'visible';
  if (wanted && !source) {
    source = new EventSource('/api/events');
    source.onmessage = wake;
  } else if (!wanted && source) {
    source.close();
    source = null;
  }
}

/**
 * Calls `refresh` when the server says something changed, at most once per `every` ms however many students scan.
 * Also refreshes every 20 seconds and when the tab is shown again, in case an event was missed.
 */
export function useLiveRefresh(refresh: () => unknown, every = 1000) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => { timer = undefined; last = Date.now(); void latest.current(); };
    const poke = () => { timer ??= setTimeout(run, Math.max(0, last + every - Date.now())); };
    const shown = () => { sync(); if (document.visibilityState === 'visible') poke(); };
    listeners.add(poke);
    sync();
    document.addEventListener('visibilitychange', shown);
    const slow = setInterval(() => document.visibilityState === 'visible' && poke(), 20_000);
    return () => {
      listeners.delete(poke);
      clearTimeout(timer);
      clearInterval(slow);
      document.removeEventListener('visibilitychange', shown);
      sync();
    };
  }, [every]);
}
