'use client';
import type { RejectedScan } from '@att/core';
import { Avatar, Button, Card, DataTable, Dropdown, EmptyState, Notice, PageTitle, StatusPill } from '@att/ui';
import { ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDates } from '@/components/me';
import { t, type TextKey } from '@/i18n';
import { api, useAction } from '@/lib/api';

const REASONS = ['late', 'expired', 'invalid', 'device', 'batch', 'overruled'] as const;
interface Page { scans: RejectedScan[]; next: string | null }
export default function RejectedScans() {
  const dates = useDates();
  const [reason, setReason] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const { busy, error, run } = useAction();
  const load = useCallback((before?: string | null) => run(async () => {
    const p = await api<Page>(`/api/rejected-scans?${new URLSearchParams({ ...(reason && { reason }), ...(before && { before }) })}`);
    setPage((old) => ({ next: p.next, scans: before && old ? [...old.scans, ...p.scans] : p.scans }));
  }), [reason]);
  useEffect(() => void load(), [load]);
  return (
    <>
      <PageTitle>{t('rejected.title')}</PageTitle>
      <Card actions={<Dropdown label={t('rejected.filter')} value={reason} onChange={(e) => setReason(e.target.value)} options={[{ value: '', label: t('common.all') }, ...REASONS.map((r) => ({ value: r, label: t(`reason.${r}`) }))]} />}>
        {error && <Notice tone="error">{error.message}</Notice>}
        {page && <DataTable caption={t('rejected.title')} rows={page.scans} empty={<EmptyState icon={ShieldCheck} title={t('rejected.empty')}>{t('rejected.emptyHint')}</EmptyState>} columns={[
          { key: 'n', header: t('rejected.student'), cell: (r) => <span className="flex items-center gap-3"><Avatar name={r.studentName} /><span className="leading-snug"><span className="block font-medium">{r.studentName}</span><span className="block text-[12.5px] text-muted">{r.rollNo}</span></span></span> },
          { key: 'r', header: t('rejected.filter'), cell: (r) => <StatusPill status="late" label={t(`reason.${r.reason}` as TextKey)} /> },
          { key: 'b', header: t('sessions.batch'), cell: (r) => r.batchName ?? '–', className: 'hidden sm:table-cell' },
          { key: 't', header: t('rejected.when'), cell: (r) => <span className="whitespace-nowrap">{dates.full(r.at)}</span>, className: 'hidden md:table-cell' },
          { key: 'i', header: t('audit.ip'), cell: (r) => r.ip ?? '–', className: 'hidden 2xl:table-cell' },
        ]} />}
        {page?.next && <div className="mt-4 text-center"><Button variant="neutral" busy={busy} onClick={() => load(page.next)}>{t('common.more')}</Button></div>}
      </Card>
    </>
  );
}
