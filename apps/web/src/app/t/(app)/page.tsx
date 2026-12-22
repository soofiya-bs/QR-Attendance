'use client';
import type { Branch, DashboardData, Member } from '@att/core';
import { Card, cx, Dropdown, IconButton, initials, Notice, PageTitle, PastelTile, Pill, StatRow } from '@att/ui';
import { ArrowUpRight, Check, Clock, Globe, Mail, Pencil, RefreshCw, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useDates, useMe } from '@/components/me';
import { SessionGrid } from '@/components/session-card';
import { t } from '@/i18n';
import { useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';

export default function Dashboard() {
  const me = useMe();
  const dates = useDates();
  const router = useRouter();
  const [period, setPeriod] = useState('day');
  const { data, error, reload } = useApi<DashboardData>(`/api/dashboard?period=${period}`);
  useLiveRefresh(reload, 3000);
  const admin = me.can('settings.manage');
  const branches = useApi<{ branches: Branch[] }>(admin ? '/api/branches' : null).data?.branches;
  const team = useApi<{ users: Member[] }>(admin ? '/api/users' : null).data?.users;
  const days = Math.floor((Date.now() - Date.parse(me.tenant.createdAt)) / 86400_000);
  const contact = [
    { icon: UserRound, text: me.user.name }, { icon: Mail, text: me.user.email },
    { icon: Globe, text: location.host }, { icon: Clock, text: me.tenant.timezone.replace('_', ' ') },
  ];
  const steps = data && branches && team ? [
    { label: t('dash.setupBranch'), hint: t('dash.setupBranchHint'), href: '/branches', done: branches.length > 0 },
    { label: t('dash.setupStudents'), hint: t('dash.setupStudentsHint'), href: '/import', done: data.students > 0 },
    { label: t('dash.setupTeam'), hint: t('dash.setupTeamHint'), href: '/team', done: team.length > 1 },
    { label: t('dash.setupSession'), hint: t('dash.setupSessionHint'), href: '/take-attendance', done: data.sessions.length > 0 },
  ] : [];
  const note = data?.period.sessions ? t('dash.fromSessions', { n: data.period.sessions }) : t('dash.noSessions');
  const open = (label: string) => <IconButton icon={ArrowUpRight} label={t('common.view', { name: label })} onClick={() => router.push('/sessions')} className="border-ink/10 bg-transparent hover:bg-white/40" />;
  return (
    <>
      <PageTitle>{t('nav.dashboard')}</PageTitle>
      <div className="grid gap-5">
        {error && <Notice tone="error">{error.message}</Notice>}
        <Card>
          <div className="flex flex-wrap gap-5">
            <span aria-hidden className="grid size-28 shrink-0 place-items-center rounded-tile bg-linear-to-br from-teal to-lime text-[40px] font-medium">{initials(me.tenant.name)}</span>
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-card font-medium break-words">{me.tenant.name}</h2>
                  <p className="text-sm text-muted"><span className="text-ink">{t(`role.${me.user.roles[0]?.role ?? 'trainer'}`)}</span> · {days < 1 ? t('dash.day1') : days === 1 ? t('dash.oneDay') : t('dash.days', { n: days })}</p>
                </div>
                {admin && <IconButton icon={Pencil} label={t('nav.settings')} onClick={() => router.push('/settings')} />}
              </div>
              <ul className="mt-4 grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
                {contact.map(({ icon: I, text }) => <li key={text} className="flex min-w-0 items-center gap-2.5"><I size={15} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" /><span className="truncate">{text}</span></li>)}
              </ul>
              {me.tenant.trialEndsAt && me.can('billing.manage') && <p className="mt-4"><Pill tone="chip">{t('dash.trial', { date: dates.date(me.tenant.trialEndsAt) })}</Pill></p>}
            </div>
          </div>
          <div className="mt-6"><StatRow stats={[{ label: t('dash.students'), value: data?.students ?? '–' }, { label: t('dash.month'), value: data?.sessionsThisMonth ?? '–' }, { label: t('dash.average'), value: data?.averagePercent == null ? '–' : `${data.averagePercent}%` }]} /></div>
        </Card>
        {steps.some((s) => !s.done) && (
          <Card title={t('dash.setup')}>
            <ol className="grid gap-1">
              {steps.map((s, i) => (
                <li key={s.label}><Link href={s.href} className="flex min-h-13 items-center gap-3 rounded-tile px-2 py-1.5 transition duration-150 hover:bg-solid">
                  <span className={cx('grid size-8 shrink-0 place-items-center rounded-full text-sm', s.done ? 'bg-lime' : 'bg-chip')}>{s.done ? <Check size={16} aria-label={t('dash.done')} /> : i + 1}</span>
                  <span className="min-w-0 flex-1"><span className="block font-medium">{s.label}</span><span className="block text-[13px] text-muted">{s.hint}</span></span>
                  <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden />
                </Link></li>
              ))}
            </ol>
          </Card>
        )}
        <Card title={t('dash.summaryTitle')} actions={<><Dropdown label={t('dash.period')} value={period} onChange={(e) => setPeriod(e.target.value)} options={[{ value: 'day', label: t('dash.day') }, { value: 'week', label: t('dash.week') }, { value: 'month', label: t('dash.thisMonth') }]} /><IconButton icon={RefreshCw} label={t('common.refresh')} onClick={reload} /></>}>
          <div className="grid gap-2 sm:grid-cols-3">
            <PastelTile tone="lime" title={t('status.present')} note={note} count={data?.period.present ?? '–'} action={open(t('status.present'))} />
            <PastelTile tone="teal" title={t('dash.excused')} note={note} count={data?.period.excused ?? '–'} action={open(t('dash.excused'))} />
            <PastelTile tone="pink" title={t('dash.absent')} note={note} count={data?.period.absent ?? '–'} action={open(t('dash.absent'))} />
          </div>
        </Card>
        <Card title={t('dash.sessions')}>{data && <SessionGrid sessions={data.sessions} empty="sessions.empty" hint="sessions.emptyHint" />}</Card>
      </div>
    </>
  );
}
