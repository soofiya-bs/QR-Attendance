'use client';
import type { Me, Permission } from '@att/core';
import { createContext, useContext } from 'react';

interface MeValue extends Me { can: (p: Permission) => boolean; reload: () => Promise<void> }
export const MeContext = createContext<MeValue | null>(null);
export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe must be used inside the app shell');
  return me;
}
/** Dates and times in the institution's timezone, whatever the viewer's device is set to. */
export function useDates() {
  const timeZone = useMe().tenant.timezone;
  const f = (o: Intl.DateTimeFormatOptions) => (iso: string) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone }).format(new Date(iso));
  return {
    date: f({ day: 'numeric', month: 'short', year: 'numeric' }),
    short: f({ weekday: 'short', day: '2-digit', month: '2-digit' }),
    time: f({ hour: 'numeric', minute: '2-digit', hour12: true }),
    clock: f({ hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }),
    full: f({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }),
  };
}
