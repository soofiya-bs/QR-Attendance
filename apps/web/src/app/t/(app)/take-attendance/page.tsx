'use client';
import type { Batch } from '@att/core';
import { Button, ButtonLink, Card, EmptyState, Modal, Notice, PageTitle, TextField } from '@att/ui';
import { QrCode } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { t } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';

export default function TakeAttendance() {
  const me = useMe();
  const { data, error, reload } = useApi<{ batches: Batch[] }>('/api/batches');
  useLiveRefresh(reload, 3000);
  const [batch, setBatch] = useState<Batch | null>(null);
  const admin = me.can('class.manage');
  return (
    <>
      <PageTitle>{t('take.title')}</PageTitle>
      <Card>
        {error && <Notice tone="error">{error.message}</Notice>}
        {data?.batches.length === 0 && <EmptyState icon={QrCode} title={t('take.empty')} action={admin && <ButtonLink href="/import">{t('take.import')}</ButtonLink>}>{t(admin ? 'take.emptyAdmin' : 'take.emptyTrainer')}</EmptyState>}
        <ul className="grid gap-3 sm:grid-cols-2">
          {data?.batches.map((b) => (
            <li key={b.id} className="flex flex-col rounded-tile border border-white bg-solid/75 p-4">
              <h2 className="text-[17px] font-medium break-words">{b.name}</h2>
              <p className="mb-4 text-[13px] text-muted">{[b.courseName, b.branchName, t('take.students', { n: b.students })].join(' · ')}</p>
              <div className="mt-auto">{b.openSessionId ? <ButtonLink href={`/projector/${b.openSessionId}`} variant="neutral" full>{t('take.open')}</ButtonLink> : <Button full disabled={!b.students} aria-label={`${t('take.start')} ${b.name}`} onClick={() => setBatch(b)}>{t('take.start')}</Button>}</div>
            </li>
          ))}
        </ul>
      </Card>
      <Modal open={!!batch} onClose={() => setBatch(null)} title={t('take.dialog')} closeLabel={t('common.close')}>{batch && <StartForm batch={batch} />}</Modal>
    </>
  );
}

function StartForm({ batch }: { batch: Batch }) {
  const { windowMinutes, maxWindowMinutes } = useMe().tenant;
  const router = useRouter();
  const { busy, error, fields, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const v = formValues(e.currentTarget);
      void run(async () => {
        const { id } = await api<{ id: string }>('/api/sessions', 'POST', { batchId: batch.id, subject: v.subject, windowMinutes: Number(v.windowMinutes) });
        router.push(`/projector/${id}`);
      });
    }}>
      <p className="font-medium">{batch.name} <span className="font-normal text-muted">· {t('take.students', { n: batch.students })}</span></p>
      <TextField label={t('take.subject')} name="subject" maxLength={120} hint={t('common.optional')} />
      <TextField label={t('take.minutes')} name="windowMinutes" type="number" min={1} max={maxWindowMinutes} defaultValue={windowMinutes} required hint={t('take.minutesHint', { n: maxWindowMinutes })} error={fields.windowMinutes} />
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t('take.start')}</Button>
    </form>
  );
}
