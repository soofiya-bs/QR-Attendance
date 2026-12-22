'use client';
import type { SessionSummary } from '@att/core';
import { EmptyState, IconButton, Progress, StatusPill } from '@att/ui';
import { ArrowUpRight, CalendarClock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { t, type TextKey } from '@/i18n';
import { useDates } from './me';

export function SessionGrid({ sessions, empty, hint }: { sessions: SessionSummary[]; empty: TextKey; hint: TextKey }) {
  const dates = useDates();
  const router = useRouter();
  if (!sessions.length) return <EmptyState icon={CalendarClock} title={t(empty)}>{t(hint)}</EmptyState>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {sessions.map((s) => {
        const count = t('sessions.present', { present: s.present, total: s.total });
        return (
          <li key={s.id} className="rounded-tile border border-white bg-solid/75 p-4">
            <div className="flex items-start justify-between">
              <StatusPill status={s.open ? 'live' : 'closed'} label={t(s.open ? 'status.live' : 'status.closed')} />
              <IconButton icon={ArrowUpRight} label={t('common.view', { name: `${s.batchName}, ${dates.full(s.startedAt)}` })} onClick={() => router.push(`/sessions/${s.id}`)} />
            </div>
            <h3 className="mt-2 truncate text-[17px] font-medium">{s.batchName}</h3>
            <p className="truncate text-[13px] text-muted">{[s.courseName, s.subject, dates.full(s.startedAt)].filter(Boolean).join(' · ')}</p>
            <p className="mt-3 mb-1.5 text-sm tabular-nums">{count}</p>
            <Progress value={s.present} total={s.total} label={count} />
          </li>
        );
      })}
    </ul>
  );
}
