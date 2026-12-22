'use client';
import type { Branch, Course } from '@att/core';
import { Button, Card, DataTable, EmptyState, Menu, Modal, Notice, PageTitle, SelectField, TextField, useToast } from '@att/ui';
import { BookOpen, MoreHorizontal, Plus } from 'lucide-react';
import { useState } from 'react';
import { Confirm } from '@/components/confirm';
import { useMe } from '@/components/me';
import { t } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';

export default function Courses() {
  const manage = useMe().can('class.manage');
  const toast = useToast();
  const { data, error, reload } = useApi<{ courses: Course[] }>('/api/courses');
  const branches = useApi<{ branches: Branch[] }>('/api/branches').data?.branches ?? [];
  const [edit, setEdit] = useState<Course | 'new' | null>(null);
  const [archive, setArchive] = useState<Course | null>(null);
  const add = manage && <Button onClick={() => setEdit('new')}><Plus size={17} aria-hidden />{t('courses.add')}</Button>;
  return (
    <>
      <PageTitle actions={!!data?.courses.length && add}>{t('courses.title')}</PageTitle>
      <Card>
        {error && <Notice tone="error">{error.message}</Notice>}
        {data && <DataTable caption={t('courses.title')} rows={data.courses} empty={<EmptyState icon={BookOpen} title={t('courses.empty')} action={add}>{t('courses.emptyHint')}</EmptyState>} columns={[
          { key: 'n', header: t('courses.name'), cell: (c) => <span className="leading-snug"><span className="block font-medium">{c.name}</span>{c.department && <span className="block text-[12.5px] text-muted">{c.department}</span>}</span> },
          { key: 'b', header: t('team.branch'), cell: (c) => c.branchName },
          { key: 'c', header: t('courses.batches'), cell: (c) => <span className="tabular-nums">{c.batches}</span> },
          { key: 'm', header: t('common.actions'), srOnlyHeader: true, className: 'w-10', cell: (c) => manage && <Menu icon={MoreHorizontal} label={t('team.menu', { name: c.name })} actions={[{ label: t('courses.edit'), onSelect: () => setEdit(c) }, { label: t('common.archive'), danger: true, onSelect: () => setArchive(c) }]} /> },
        ]} />}
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={t(edit === 'new' ? 'courses.add' : 'courses.edit')} closeLabel={t('common.close')}>
        {edit && <CourseForm course={edit === 'new' ? undefined : edit} branches={branches} onDone={() => { toast(t(edit === 'new' ? 'courses.added' : 'common.saved')); setEdit(null); void reload(); }} />}
      </Modal>
      {archive && <Confirm danger title={t('common.archive')} text={t('archive.ask', { name: archive.name })} action={t('common.archive')} onClose={() => setArchive(null)} onConfirm={async () => { await api(`/api/courses/${archive.id}/archive`, 'POST'); toast(t('archive.done', { name: archive.name })); setArchive(null); await reload(); }} />}
    </>
  );
}

function CourseForm({ course, branches, onDone }: { course?: Course; branches: Branch[]; onDone: () => void }) {
  const { busy, error, fields, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const v = formValues(e.currentTarget); void run(async () => { await (course ? api(`/api/courses/${course.id}`, 'PATCH', v) : api('/api/courses', 'POST', v)); onDone(); }); }}>
      <TextField label={t('courses.name')} name="name" required maxLength={120} autoFocus defaultValue={course?.name} error={fields.name} />
      <TextField label={t('courses.department')} name="department" maxLength={120} defaultValue={course?.department ?? ''} hint={t('common.optional')} error={fields.department} />
      {!course && <SelectField label={t('team.branch')} name="branchId" required placeholder={branches.length > 1 ? t('team.choose') : undefined} options={branches.map((b) => ({ value: b.id, label: b.name }))} error={fields.branchId} />}
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t(course ? 'common.save' : 'courses.add')}</Button>
    </form>
  );
}
