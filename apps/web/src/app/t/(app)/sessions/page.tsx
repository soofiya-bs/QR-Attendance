'use client';
import type { Batch, SessionSummary } from '@att/core';
import { Button, Card, Dropdown, Notice, PageTitle } from '@att/ui';
import { useCallback, useEffect, useState } from 'react';
import { SessionGrid } from '@/components/session-card';
import { t } from '@/i18n';
import { api, useAction, useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';

interface Page { sessions: SessionSummary[]; next: string | null }
export default function Sessions() {
  const batches = useApi<{ batches: Batch[] }>('/api/batches').data?.batches ?? [];
  const [batchId, setBatchId] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const [older, setOlder] = useState(false);
  const { busy, error, run } = useAction();
  const load = useCallback((before?: string | null) => run(async () => {
    const q = new URLSearchParams({ ...(batchId && { batchId }), ...(before && { before }) });
    const p = await api<Page>(`/api/sessions?${q}`);
    setPage((old) => (before && old ? { next: p.next, sessions: [...old.sessions, ...p.sessions] } : p));
    setOlder(!!before);
  }), [batchId]);
  useEffect(() => void load(), [load]);
  useLiveRefresh(() => !older && load()); // keep the reader's place once they have opened older sessions
  return (
    <>
      <PageTitle>{t('sessions.title')}</PageTitle>
      <Card actions={<Dropdown label={t('sessions.batch')} value={batchId} onChange={(e) => setBatchId(e.target.value)} options={[{ value: '', label: t('students.allBatches') }, ...batches.map((b) => ({ value: b.id, label: b.name }))]} />}>
        {error && <Notice tone="error">{error.message}</Notice>}
        {page && <SessionGrid sessions={page.sessions} empty="sessions.empty" hint="sessions.emptyHint" />}
        {page?.next && <div className="mt-4 text-center"><Button variant="neutral" busy={busy} onClick={() => load(page.next)}>{t('common.more')}</Button></div>}
      </Card>
    </>
  );
}
