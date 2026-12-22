'use client';
import type { Branch } from '@att/core';
import { Button, Card, DataTable, EmptyState, IconButton, Menu, Modal, Notice, PageTitle, TextField, useToast, type MenuAction } from '@att/ui';
import { Building2, MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useDates, useMe } from '@/components/me';
import { t } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';

type Dialog = { kind: 'edit'; branch?: Branch } | { kind: 'archive'; branch: Branch } | null;

export default function Branches() {
  const me = useMe();
  const dates = useDates();
  const { data, error, loading, reload } = useApi<{ branches: Branch[] }>('/api/branches');
  const [dialog, setDialog] = useState<Dialog>(null);
  const create = me.can('branch.create');
  const actions = (b: Branch): MenuAction[] => [
    ...(me.can('branch.update') ? [{ label: t('branches.edit'), onSelect: () => setDialog({ kind: 'edit', branch: b }) }] : []),
    ...(create ? [{ label: t('branches.archive'), danger: true, onSelect: () => setDialog({ kind: 'archive', branch: b }) }] : []),
  ];
  const add = <Button onClick={() => setDialog({ kind: 'edit' })}><Plus size={17} aria-hidden />{t('branches.add')}</Button>;
  const done = () => { setDialog(null); void reload(); };
  return (
    <>
      <PageTitle actions={create && !!data?.branches.length && add}>{t('branches.title')}</PageTitle>
      <Card actions={<IconButton icon={RefreshCw} label={t('common.refresh')} onClick={reload} disabled={loading} />}>
        {error && <Notice tone="error">{error.message}</Notice>}
        {data && (
          <DataTable caption={t('branches.title')} rows={data.branches}
            empty={<EmptyState icon={Building2} title={t('branches.empty')} action={create && add}>{t(create ? 'branches.emptyHint' : 'branches.none')}</EmptyState>}
            columns={[
              { key: 'name', header: t('branches.name'), cell: (b) => <span className="font-medium">{b.name}</span> },
              { key: 'code', header: t('branches.code'), cell: (b) => b.code ?? '–' },
              { key: 'address', header: t('branches.address'), cell: (b) => b.address ?? '–', className: 'hidden sm:table-cell' },
              { key: 'created', header: t('branches.created'), cell: (b) => dates.date(b.createdAt), className: 'hidden whitespace-nowrap lg:table-cell' },
              { key: 'menu', header: t('common.actions'), srOnlyHeader: true, className: 'w-10 pr-0', cell: (b) => actions(b).length > 0 && <Menu icon={MoreHorizontal} label={t('team.menu', { name: b.name })} actions={actions(b)} /> },
            ]} />
        )}
      </Card>
      <Modal open={dialog?.kind === 'edit'} onClose={() => setDialog(null)} title={t(dialog?.kind === 'edit' && dialog.branch ? 'branches.edit' : 'branches.add')} closeLabel={t('common.close')}>
        <BranchForm branch={dialog?.branch} onDone={done} />
      </Modal>
      <Modal open={dialog?.kind === 'archive'} onClose={() => setDialog(null)} title={t('branches.archive')} closeLabel={t('common.close')}>
        {dialog?.kind === 'archive' && <ArchiveForm branch={dialog.branch} onDone={done} onCancel={() => setDialog(null)} />}
      </Modal>
    </>
  );
}

function BranchForm({ branch, onDone }: { branch?: Branch; onDone: () => void }) {
  const { busy, error, fields, run } = useAction();
  const toast = useToast();
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => {
        await (branch ? api(`/api/branches/${branch.id}`, 'PATCH', values) : api('/api/branches', 'POST', values));
        toast(t(branch ? 'common.saved' : 'branches.added'));
        onDone();
      });
    }}>
      <TextField label={t('branches.name')} name="name" defaultValue={branch?.name} required maxLength={120} autoFocus error={fields.name} />
      <TextField label={t('branches.code')} name="code" defaultValue={branch?.code ?? ''} maxLength={20} hint={t('common.optional')} error={fields.code} />
      <TextField label={t('branches.address')} name="address" defaultValue={branch?.address ?? ''} maxLength={300} hint={t('common.optional')} error={fields.address} />
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t(branch ? 'common.save' : 'branches.add')}</Button>
    </form>
  );
}

function ArchiveForm({ branch, onDone, onCancel }: { branch: Branch; onDone: () => void; onCancel: () => void }) {
  const { busy, error, run } = useAction();
  const toast = useToast();
  return (
    <div className="grid gap-4">
      <p>{t('branches.archiveAsk', { name: branch.name })}</p>
      {error && <Notice tone="error">{error.message}</Notice>}
      <div className="flex justify-end gap-2">
        <Button variant="neutral" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button variant="danger" busy={busy} onClick={() => run(async () => { await api(`/api/branches/${branch.id}/archive`, 'POST'); toast(t('branches.archived')); onDone(); })}>{t('branches.archive')}</Button>
      </div>
    </div>
  );
}
