'use client';
import type { ActivationCode, Batch, Branch, Student } from '@att/core';
import { Avatar, Button, ButtonLink, Card, CheckList, DataTable, Dropdown, EmptyState, Menu, Modal, Notice, PageTitle, SelectField, StatusPill, TextField, useToast, type MenuAction, type Status } from '@att/ui';
import { GraduationCap, MoreHorizontal, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CodesModal, Confirm } from '@/components/confirm';
import { useMe } from '@/components/me';
import { t, type TextKey } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';

interface Page { students: Student[]; total: number; next: string | null }
const appState = (s: Student): [Status, TextKey] => s.status === 'disabled' ? ['disabled', 'students.off'] : !s.activated ? ['invited', 'students.notActivated'] : s.deviceBound ? ['active', 'students.ready'] : ['closed', 'students.noPhone'];

export default function Students() {
  const manage = useMe().can('class.manage');
  const toast = useToast();
  const batches = useApi<{ batches: Batch[] }>('/api/batches').data?.batches ?? [];
  const [q, setQ] = useState<string | null>(null);
  const [batchId, setBatchId] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const [edit, setEdit] = useState<Student | 'new' | null>(null);
  const [reset, setReset] = useState<Student | null>(null);
  const [codes, setCodes] = useState<ActivationCode[] | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => setQ(new URLSearchParams(location.search).get('q') ?? ''), []);
  const load = useCallback((after?: string | null) => run(async () => {
    const p = await api<Page>(`/api/students?${new URLSearchParams({ q: q ?? '', ...(batchId && { batchId }), ...(after && { after }) })}`);
    setPage((old) => (after && old ? { ...p, students: [...old.students, ...p.students] } : p));
  }), [q, batchId]);
  useEffect(() => {
    if (q === null) return;
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load, q]);

  const actions = (s: Student): MenuAction[] => [
    { label: t('students.edit'), onSelect: () => setEdit(s) },
    { label: t('students.newCode'), onSelect: () => void run(async () => setCodes([await api<ActivationCode>(`/api/students/${s.id}/activation-code`, 'POST')])) },
    ...(s.deviceBound ? [{ label: t('students.reset'), onSelect: () => setReset(s) }] : []),
    { label: t(s.status === 'active' ? 'team.disable' : 'team.enable'), danger: s.status === 'active', onSelect: () => void run(async () => { await api(`/api/students/${s.id}/disabled`, 'PUT', { disabled: s.status === 'active' }); toast(t(s.status === 'active' ? 'team.disabled' : 'team.enabled')); await load(); }) },
  ];
  return (
    <>
      <PageTitle actions={manage && <div className="flex gap-2"><ButtonLink href="/import" variant="neutral">{t('nav.import')}</ButtonLink><Button onClick={() => setEdit('new')}><Plus size={17} aria-hidden />{t('students.add')}</Button></div>}>{t('students.title')}</PageTitle>
      <Card>
        <div className="mb-5 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-56"><TextField label={t('students.search')} type="search" value={q ?? ''} onChange={(e) => setQ(e.target.value)} /></div>
          <Dropdown label={t('sessions.batch')} value={batchId} onChange={(e) => setBatchId(e.target.value)} options={[{ value: '', label: t('students.allBatches') }, ...batches.map((b) => ({ value: b.id, label: b.name }))]} />
        </div>
        {error && <Notice tone="error">{error.message}</Notice>}
        {page && <p role="status" className="mb-3 text-sm text-muted">{t('students.count', { n: page.total })}</p>}
        {page && <DataTable caption={t('students.title')} rows={page.students} empty={<EmptyState icon={GraduationCap} title={t('students.empty')}>{manage && t('students.emptyHint')}</EmptyState>} columns={[
          { key: 'n', header: t('common.name'), cell: (s) => <span className="flex items-center gap-3"><Avatar name={s.name} /><span className="leading-snug"><span className="block font-medium">{s.name}</span><span className="block text-[12.5px] text-muted">{s.rollNo}</span></span></span> },
          { key: 'b', header: t('students.batches'), cell: (s) => s.batches.map((b) => b.name).join(', ') || t('batches.none'), className: 'hidden sm:table-cell' },
          { key: 'a', header: t('students.app'), cell: (s) => { const [status, label] = appState(s); return <StatusPill status={status} label={t(label)} />; } },
          { key: 'm', header: t('common.actions'), srOnlyHeader: true, className: 'w-10', cell: (s) => s.canManage && <Menu icon={MoreHorizontal} label={t('team.menu', { name: s.name })} actions={actions(s)} /> },
        ]} />}
        {page?.next && <div className="mt-4 text-center"><Button variant="neutral" busy={busy} onClick={() => load(page.next)}>{t('common.more')}</Button></div>}
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={t(edit === 'new' ? 'students.add' : 'students.edit')} closeLabel={t('common.close')}>
        {edit && <StudentForm student={edit === 'new' ? undefined : edit} batches={batches.filter((b) => b.canManage)} onDone={(code) => { setEdit(null); if (code) setCodes([code]); else toast(t('common.saved')); void load(); }} />}
      </Modal>
      {reset && <Confirm withReason title={t('students.reset')} text={t('students.resetAsk', { name: reset.name })} action={t('students.reset')} onClose={() => setReset(null)} onConfirm={async (reason) => { await api(`/api/students/${reset.id}/reset-device`, 'POST', { reason }); toast(t('students.resetDone')); setReset(null); await load(); }} />}
      <CodesModal codes={codes} onClose={() => setCodes(null)} />
    </>
  );
}

function StudentForm({ student, batches, onDone }: { student?: Student; batches: Batch[]; onDone: (code?: ActivationCode) => void }) {
  const branches = useApi<{ branches: Branch[] }>('/api/branches').data?.branches ?? [];
  const { busy, error, fields, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const v = formValues(e.currentTarget);
      const body = { ...v, batchIds: new FormData(e.currentTarget).getAll('batchIds') };
      void run(async () => {
        if (student) { await api(`/api/students/${student.id}`, 'PATCH', body); onDone(); }
        else { const { code } = await api<{ code: string }>('/api/students', 'POST', body); onDone({ rollNo: v.rollNo!.toUpperCase(), name: v.name!, code }); }
      });
    }}>
      {student ? <p className="text-muted">{student.rollNo}</p> : <TextField label={t('students.roll')} name="rollNo" required maxLength={40} autoFocus error={fields.rollNo} />}
      <TextField label={t('common.name')} name="name" required maxLength={120} defaultValue={student?.name} error={fields.name} />
      {!student && <SelectField label={t('team.branch')} name="branchId" required placeholder={branches.length > 1 ? t('team.choose') : undefined} options={branches.map((b) => ({ value: b.id, label: b.name }))} error={fields.branchId} />}
      <CheckList label={t('students.batches')} name="batchIds" selected={student?.batches.map((b) => b.id) ?? []} empty={t('students.noBatches')} error={fields.batchIds} options={batches.map((b) => ({ value: b.id, label: `${b.name} · ${b.courseName}` }))} />
      <TextField label={t('common.email')} name="email" type="email" defaultValue={student?.email ?? ''} hint={t('common.optional')} error={fields.email} />
      <TextField label={t('students.phone')} name="phone" type="tel" maxLength={30} defaultValue={student?.phone ?? ''} hint={t('common.optional')} error={fields.phone} />
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t(student ? 'common.save' : 'students.add')}</Button>
    </form>
  );
}
