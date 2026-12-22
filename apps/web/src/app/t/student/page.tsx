'use client';
import type { StudentHome } from '@att/core';
import { Avatar, Button, Card, EmptyState, IconButton, Notice, StatusPill, type Status } from '@att/ui';
import { CalendarClock, LogOut, QrCode } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Result, Scanner } from '@/components/scanner';
import { t } from '@/i18n';
import { api, useApi } from '@/lib/api';

const PILL: Record<StudentHome['history'][number]['status'], Status> = { present: 'present', absent: 'absent', excused: 'excused', waiting: 'live' };
const toLogin = () => location.replace('/student/login');

export default function StudentPage() {
  const { data, error, reload } = useApi<StudentHome>('/api/student/home', '/student/login');
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const found = useCallback((text: string) => { setScanning(false); setCode(text); }, []);
  if (error) return <main className="grid min-h-dvh content-center gap-4 p-6"><Notice tone="error">{error.message}</Notice><Button onClick={reload}>{t('common.retry')}</Button></main>;
  if (!data) return <p role="status" className="sr-only">{t('common.loading')}</p>;
  const f = (o: Intl.DateTimeFormatOptions) => (iso: string) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: data.timezone }).format(new Date(iso));
  const time = f({ hour: 'numeric', minute: '2-digit', hour12: true });
  const day = f({ weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <>
      <main className="mx-auto grid max-w-130 gap-5 px-5 pt-5 pb-10" inert={scanning || !!code}>
        <header className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" width={38} height={38} />
          <p className="min-w-0 flex-1 truncate font-medium">{data.institution}</p>
          <IconButton icon={LogOut} label={t('top.logout')} onClick={async () => { await api('/api/student/logout', 'POST').catch(() => {}); toLogin(); }} />
          <Avatar name={data.student.name} size={40} />
        </header>
        <div>
          <h1 className="text-[34px] leading-tight font-medium tracking-tight">{t('student.hello', { name: data.student.name.split(' ')[0]! })}</h1>
          <p className="text-muted">{[data.student.rollNo, data.student.batches.join(', ') || t('student.noBatch')].join(' · ')}</p>
        </div>
        {data.open.map((o) => <div key={o.batchName + o.endsAt} role="status" className="rounded-tile bg-lime px-5 py-3.5"><p className="font-medium">{t('student.open', { batch: [o.batchName, o.subject].filter(Boolean).join(' · ') })}</p><p className="text-sm">{t('student.openHint', { time: time(o.endsAt) })}</p></div>)}
        <button type="button" onClick={() => setScanning(true)} className="flex h-24 items-center justify-center gap-4 rounded-card bg-accent text-2xl font-medium text-on-accent transition duration-150 hover:opacity-90"><QrCode size={34} strokeWidth={1.75} aria-hidden />{t('student.scan')}</button>
        <dl className="grid grid-cols-3 gap-2">
          {([['bg-lime', 'student.percent', data.stats.percent === null ? '–' : `${data.stats.percent}%`], ['bg-teal', 'status.excused', data.stats.excused], ['bg-pink', 'status.absent', data.stats.absent]] as const).map(([color, label, value]) => (
            <div key={label} className={`rounded-tile p-4 ${color}`}><dt className="text-[15px]">{t(label)}</dt><dd className="mt-3 text-[28px] leading-none font-medium tabular-nums">{value}</dd></div>
          ))}
        </dl>
        <Card title={t('student.history')}>
          {!data.history.length && <EmptyState icon={CalendarClock} title={t('student.noHistory')} />}
          <ol>
            {data.history.map((h) => (
              <li key={h.id} className="flex min-h-15 items-center gap-3 border-t border-line py-2 first:border-0">
                <div className="min-w-0 flex-1 leading-snug"><p className="truncate font-medium">{h.batchName}</p><p className="truncate text-[13px] text-muted">{[h.subject ?? h.courseName, day(h.startedAt), time(h.markedAt ?? h.startedAt)].join(' · ')}</p></div>
                <StatusPill status={PILL[h.status]} label={t(h.status === 'waiting' ? 'status.live' : `status.${h.status}`)} />
              </li>
            ))}
          </ol>
        </Card>
      </main>
      {scanning && <Scanner onCode={found} onClose={() => setScanning(false)} />}
      {code && <Result text={code} timezone={data.timezone} onLogin={toLogin} onDone={() => { setCode(null); void reload(); }} />}
    </>
  );
}
