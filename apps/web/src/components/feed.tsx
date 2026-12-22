'use client';
import type { FeedItem } from '@att/core';
import { Avatar, EmptyState, IconButton, Notice, Pill, StatusPill, TimelineItem, type Icon, type Tone } from '@att/ui';
import { Activity, Building2, Flag, FlagOff, KeyRound, LogIn, RefreshCw, Settings, ShieldX, Smartphone, UserCheck, UserPlus, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { t, tMaybe, type TextKey } from '@/i18n';
import { useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';
import { useDates, useMe } from './me';

const LOOK: [prefix: string, icon: Icon, tone: Tone][] = [
  ['auth.login_failed', LogIn, 'pink'], ['auth.login', LogIn, 'chip'], ['auth.', KeyRound, 'chip'],
  ['student.device_refused', Smartphone, 'pink'], ['student.device', Smartphone, 'chip'], ['user.disabled', Users, 'pink'], ['user.invite', UserPlus, 'teal'], ['tenant.', Settings, 'teal'], ['branch.', Building2, 'lime'], ['', Users, 'lime'],
];

function describe(e: FeedItem): { icon: Icon; who: string; detail: string | null; pill: ReactNode } {
  switch (e.kind) {
    case 'present': return { icon: UserCheck, who: e.name, detail: e.batchName, pill: <StatusPill status="present" label={t('status.present')} /> };
    case 'rejected': return { icon: ShieldX, who: e.name, detail: e.batchName ?? t('rejected.unknown'), pill: <StatusPill status="late" label={t(`reason.${e.reason}` as TextKey)} /> };
    case 'started': return { icon: Flag, who: e.name, detail: e.batchName, pill: <Pill tone="chip">{t('action.session.started')}</Pill> };
    case 'closed': return { icon: FlagOff, who: e.batchName, detail: t('sessions.present', { present: e.present, total: e.total }), pill: <Pill tone="chip">{t('feed.closed')}</Pill> };
    case 'audit': {
      const [, icon, tone] = LOOK.find(([p]) => e.action.startsWith(p))!;
      const who = e.name ?? e.targetName ?? t('audit.system');
      return { icon, who, detail: e.targetName !== who ? e.targetName : null, pill: <Pill tone={tone}>{tMaybe(`action.${e.action}`, e.action)}</Pill> };
    }
  }
}

export function Feed({ heading = true }: { heading?: boolean }) {
  const dates = useDates();
  const allowed = useMe().can('attendance.read');
  const { data, error, loading, reload } = useApi<{ items: FeedItem[] }>(allowed ? '/api/feed' : null);
  useLiveRefresh(reload, 2000);
  return (
    <section aria-label={t('feed.title')}>
      <header className="mb-4 flex h-10 items-center justify-between">
        {heading ? <h2 className="text-card font-medium">{t('feed.title')}</h2> : <span />}
        {allowed && <IconButton icon={RefreshCw} label={t('common.refresh')} onClick={reload} aria-busy={loading} />}
      </header>
      {error && <Notice tone="error">{error.message}</Notice>}
      {data?.items.length === 0 && <EmptyState icon={Activity} title={t('feed.empty')} />}
      <ol className="grid gap-3">
        {data?.items.map((e) => {
          const { icon, who, detail, pill } = describe(e);
          return (
            <TimelineItem key={`${e.kind}${e.id}`} icon={icon} date={dates.short(e.at)} time={dates.time(e.at)}>
              <div className="flex items-center gap-2.5">
                <Avatar name={who} size={34} />
                <div className="min-w-0">
                  <p className="truncate text-[14.5px] leading-snug font-medium">{who}</p>
                  {detail && <p className="truncate text-[12.5px] text-muted">{detail}</p>}
                </div>
              </div>
              <div className="mt-3">{pill}</div>
            </TimelineItem>
          );
        })}
      </ol>
    </section>
  );
}
