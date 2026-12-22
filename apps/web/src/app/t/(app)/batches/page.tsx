'use client';
import type { ActivationCode, Batch, Course, Member } from '@att/core';
import { Button, Card, CheckList, DataTable, EmptyState, Menu, Modal, Notice, PageTitle, SelectField, TextField, useToast } from '@att/ui';
import { MoreHorizontal, Plus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { CodesModal, Confirm } from '@/components/confirm';
import { useMe } from '@/components/me';
import { t } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';

export default function Batches() {
  const manage = useMe().can('class.manage');
  const toast = useToast();
  const { data, error, reload } = useApi<{ batches: Batch[] }>('/api/batches');
  const [edit, setEdit] = useState<Batch | 'new' | null>(null);
  const [ask, setAsk] = useState<{ kind: 'archive' | 'codes'; batch: Batch } | null>(null);
  const [codes, setCodes] = useState<ActivationCode[] | null>(null);
  const add = manage && <Button onClick={() => setEdit('new')}><Plus size={17} aria-hidden />{t('batches.add')}</Button>;
  return (
    <>
      <PageTitle actions={!!data?.batches.length && add}>{t('batches.title')}</PageTitle>
      <Card>
        {error && <Notice tone="error">{error.message}</Notice>}
        {data && <DataTable caption={t('batches.title')} rows={data.batches} empty={<EmptyState icon={UsersRound} title={t('batches.empty')} action={add}>{t('batches.emptyHint')}</EmptyState>} columns={[
          { key: 'n', header: t('batches.name'), cell: (b) => <span className="leading-snug"><span className="block font-medium">{b.name}</span><span className="block text-[12.5px] text-muted">{b.courseName} · {b.branchName}</span></span> },
          { key: 's', header: t('batches.students'), cell: (b) => <span className="tabular-nums">{b.students}</span> },
          { key: 't', header: t('batches.trainers'), cell: (b) => b.trainers.map((x) => x.name).join(', ') || t('batches.none'), className: 'hidden sm:table-cell' },
          { key: 'm', header: t('common.actions'), srOnlyHeader: true, className: 'w-10', cell: (b) => b.canManage && <Menu icon={MoreHorizontal} label={t('team.menu', { name: b.name })} actions={[{ label: t('batches.edit'), onSelect: () => setEdit(b) }, { label: t('batches.codes'), onSelect: () => setAsk({ kind: 'codes', batch: b }) }, { label: t('common.archive'), danger: true, onSelect: () => setAsk({ kind: 'archive', batch: b }) }]} /> },
        ]} />}
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={t(edit === 'new' ? 'batches.add' : 'batches.edit')} closeLabel={t('common.close')}>
        {edit && <BatchForm batch={edit === 'new' ? undefined : edit} onDone={() => { toast(t(edit === 'new' ? 'batches.added' : 'common.saved')); setEdit(null); void reload(); }} />}
      </Modal>
      {ask?.kind === 'archive' && <Confirm danger title={t('common.archive')} text={t('archive.ask', { name: ask.batch.name })} action={t('common.archive')} onClose={() => setAsk(null)} onConfirm={async () => { await api(`/api/batches/${ask.batch.id}/archive`, 'POST'); toast(t('archive.done', { name: ask.batch.name })); setAsk(null); await reload(); }} />}
      {ask?.kind === 'codes' && <Confirm title={t('batches.codes')} text={t('batches.codesAsk', { name: ask.batch.name })} action={t('batches.codes')} onClose={() => setAsk(null)} onConfirm={async () => { const r = await api<{ codes: ActivationCode[] }>(`/api/batches/${ask.batch.id}/activation-codes`, 'POST'); setAsk(null); setCodes(r.codes); }} />}
      <CodesModal codes={codes} onClose={() => setCodes(null)} />
    </>
  );
}

function BatchForm({ batch, onDone }: { batch?: Batch; onDone: () => void }) {
  const courses = useApi<{ courses: Course[] }>('/api/courses').data?.courses;
  const team = useApi<{ users: Member[] }>('/api/users').data?.users;
  const { busy, error, fields, run } = useAction();
  if (!courses || !team) return <p role="status">{t('common.loading')}</p>;
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const v = { ...formValues(e.currentTarget), trainerIds: new FormData(e.currentTarget).getAll('trainerIds') };
      void run(async () => { await (batch ? api(`/api/batches/${batch.id}`, 'PATCH', v) : api('/api/batches', 'POST', v)); onDone(); });
    }}>
      {!batch && <SelectField label={t('batches.course')} name="courseId" required placeholder={t('batches.chooseCourse')} options={courses.map((c) => ({ value: c.id, label: `${c.name} · ${c.branchName}` }))} error={fields.courseId} />}
      <TextField label={t('batches.name')} name="name" required maxLength={120} defaultValue={batch?.name} error={fields.name} />
      <CheckList label={t('batches.trainers')} name="trainerIds" selected={batch?.trainers.map((x) => x.id) ?? []} empty={t('batches.noStaff')} error={fields.trainerIds}
        options={team.filter((m) => m.role === 'trainer' && m.status !== 'disabled').map((m) => ({ value: m.id, label: m.name }))} />
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t(batch ? 'common.save' : 'batches.add')}</Button>
    </form>
  );
}
