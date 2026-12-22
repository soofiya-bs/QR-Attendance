'use client';
import type { AuditEntry } from '@att/core';
import { Button, Card, DataTable, EmptyState, Notice, PageTitle } from '@att/ui';
import { ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDates, useMe } from '@/components/me';
import { t, tMaybe } from '@/i18n';
import { api, useAction } from '@/lib/api';

interface Page { entries: AuditEntry[]; next: string | null }

export default function AuditLog() {
  const me = useMe();
  const dates = useDates();
  const [page, setPage] = useState<Page | null>(null);
  const { busy, error, run } = useAction();
  const allowed = me.can('audit.read');
  const load = (before?: string | null) => run(async () => {
    const p = await api<Page>(`/api/audit-log${before ? `?before=${before}` : ''}`);
    setPage((old) => ({ next: p.next, entries: before && old ? [...old.entries, ...p.entries] : p.entries }));
  });
  useEffect(() => { if (allowed) void load(); }, [allowed]);
  if (!allowed) return <Notice tone="error">{t('error.forbidden')}</Notice>;
  return (
    <>
      <PageTitle>{t('audit.title')}</PageTitle>
      <Card>
        {error && <Notice tone="error">{error.message}</Notice>}
        {page && (
          <DataTable caption={t('audit.title')} rows={page.entries} empty={<EmptyState icon={ScrollText} title={t('audit.empty')} />} columns={[
            { key: 'when', header: t('audit.when'), cell: (e) => <span className="whitespace-nowrap tabular-nums">{dates.full(e.createdAt)}</span> },
            { key: 'who', header: t('audit.who'), cell: (e) => e.actorName ?? t('audit.system') },
            { key: 'what', header: t('audit.what'), cell: (e) => <span className="leading-snug"><span className="block font-medium">{tMaybe(`action.${e.action}`, e.action)}</span>{e.targetName && <span className="block text-[12.5px] text-muted">{e.targetName}</span>}</span> },
            { key: 'ip', header: t('audit.ip'), cell: (e) => e.ip ?? '–', className: 'hidden lg:table-cell' },
          ]} />
        )}
        {page?.next && <div className="mt-4 text-center"><Button variant="neutral" busy={busy} onClick={() => load(page.next)}>{t('audit.more')}</Button></div>}
      </Card>
    </>
  );
}
