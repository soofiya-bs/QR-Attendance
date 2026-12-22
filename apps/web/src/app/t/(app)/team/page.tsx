'use client';
import { canGrant, STAFF_ROLES, type Branch, type Member } from '@att/core';
import { Avatar, Button, Card, DataTable, IconButton, Menu, Modal, Notice, PageTitle, SelectField, StatusPill, TextField, useToast, type MenuAction } from '@att/ui';
import { MoreHorizontal, RefreshCw, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useDates, useMe } from '@/components/me';
import { t } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';

type Dialog = { kind: 'invite' } | { kind: 'role' | 'disable'; member: Member } | null;

export default function Team() {
  const me = useMe();
  const dates = useDates();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ users: Member[] }>(me.can('user.read') ? '/api/users' : null);
  const branches = useApi<{ branches: Branch[] }>('/api/branches').data?.branches ?? [];
  const [dialog, setDialog] = useState<Dialog>(null);
  const quick = useAction();
  if (!me.can('user.read')) return <Notice tone="error">{t('error.forbidden')}</Notice>;
  const done = () => { setDialog(null); void reload(); };
  const branchName = (m: Member) => m.branchId ? branches.find((b) => b.id === m.branchId)?.name ?? '–' : t(m.role === 'owner' || m.role === 'admin' ? 'team.allBranches' : 'team.noBranch');
  const actions = (m: Member): MenuAction[] => [
    { label: t('team.changeRole'), onSelect: () => setDialog({ kind: 'role', member: m }) },
    ...(m.status === 'invited' ? [{ label: t('team.resend'), onSelect: () => void quick.run(async () => { await api(`/api/users/${m.id}/resend-invite`, 'POST'); toast(t('team.sent', { email: m.email })); }) }] : []),
    m.status === 'disabled'
      ? { label: t('team.enable'), onSelect: () => void quick.run(async () => { await api(`/api/users/${m.id}/disabled`, 'PUT', { disabled: false }); toast(t('team.enabled')); await reload(); }) }
      : { label: t('team.disable'), danger: true, onSelect: () => setDialog({ kind: 'disable', member: m }) },
  ];
  return (
    <>
      <PageTitle actions={me.can('user.manage') && <Button onClick={() => setDialog({ kind: 'invite' })}><UserPlus size={17} aria-hidden />{t('team.invite')}</Button>}>{t('team.title')}</PageTitle>
      <Card actions={<IconButton icon={RefreshCw} label={t('common.refresh')} onClick={reload} disabled={loading} />}>
        {(error ?? quick.error) && <Notice tone="error">{(error ?? quick.error)!.message}</Notice>}
        {data && (
          <DataTable caption={t('team.title')} rows={data.users} empty={null} columns={[
            { key: 'name', header: t('common.name'), cell: (m) => (
              <span className="flex items-center gap-3"><Avatar name={m.name} /><span className="min-w-0 leading-snug"><span className="block font-medium">{m.name}{m.id === me.user.id && <span className="font-normal text-muted"> · {t('team.you')}</span>}</span><span className="block max-w-44 truncate text-[12.5px] text-muted sm:max-w-60">{m.email}</span></span></span>
            ) },
            { key: 'role', header: t('team.role'), cell: (m) => <span className="leading-snug"><span className="block whitespace-nowrap">{t(`role.${m.role}`)}</span><span className="block text-[12.5px] text-muted">{branchName(m)}</span></span>, className: 'hidden sm:table-cell' },
            { key: 'status', header: t('team.status'), cell: (m) => <StatusPill status={m.status} label={t(`status.${m.status}`)} /> },
            { key: 'login', header: t('team.lastLogin'), cell: (m) => m.lastLoginAt ? dates.full(m.lastLoginAt) : t('common.never'), className: 'hidden whitespace-nowrap 2xl:table-cell' },
            { key: 'menu', header: t('common.actions'), srOnlyHeader: true, className: 'w-10 pr-0', cell: (m) => m.canManage && <Menu icon={MoreHorizontal} label={t('team.menu', { name: m.name })} actions={actions(m)} /> },
          ]} />
        )}
      </Card>
      <Modal open={dialog?.kind === 'invite'} onClose={() => setDialog(null)} title={t('team.invite')} closeLabel={t('common.close')}><MemberForm branches={branches} onDone={done} /></Modal>
      <Modal open={dialog?.kind === 'role'} onClose={() => setDialog(null)} title={t('team.changeRole')} closeLabel={t('common.close')}>{dialog?.kind === 'role' && <MemberForm member={dialog.member} branches={branches} onDone={done} />}</Modal>
      <Modal open={dialog?.kind === 'disable'} onClose={() => setDialog(null)} title={t('team.disable')} closeLabel={t('common.close')}>{dialog?.kind === 'disable' && <DisableForm member={dialog.member} onDone={done} onCancel={() => setDialog(null)} />}</Modal>
    </>
  );
}

function MemberForm({ member, branches, onDone }: { member?: Member; branches: Branch[]; onDone: () => void }) {
  const me = useMe();
  const toast = useToast();
  const { busy, error, fields, run } = useAction();
  // Offers only the roles this person may give; the server checks again.
  const roles = STAFF_ROLES.filter((role) => [null, ...branches.map((b) => b.id)].some((branchId) => canGrant(me.user.roles, { role, branchId })));
  const [role, setRole] = useState<string>(member?.role ?? 'trainer');
  const perBranch = role === 'branch_admin' || role === 'trainer';
  const mustChoose = role === 'branch_admin' || !canGrant(me.user.roles, { role: 'trainer', branchId: null });
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const v = formValues(e.currentTarget);
      const body = { ...v, branchId: v.branchId || null };
      void run(async () => {
        await (member ? api(`/api/users/${member.id}/role`, 'PUT', body) : api('/api/users/invite', 'POST', body));
        toast(member ? t('common.saved') : t('team.sent', { email: v.email! }));
        onDone();
      });
    }}>
      {member ? <p className="font-medium">{member.name}</p> : (
        <>
          <TextField label={t('common.name')} name="name" required maxLength={120} autoFocus error={fields.name} />
          <TextField label={t('common.email')} name="email" type="email" required error={fields.email} />
        </>
      )}
      <SelectField label={t('team.role')} name="role" value={role} onChange={(e) => setRole(e.target.value)} options={roles.map((r) => ({ value: r, label: t(`role.${r}`) }))} error={fields.role} />
      {perBranch && <SelectField label={t('team.branch')} name="branchId" defaultValue={member?.branchId ?? ''} required={mustChoose} placeholder={t(mustChoose ? 'team.choose' : 'team.noBranch')} options={branches.map((b) => ({ value: b.id, label: b.name }))} error={fields.branchId} />}
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t(member ? 'common.save' : 'team.send')}</Button>
    </form>
  );
}

function DisableForm({ member, onDone, onCancel }: { member: Member; onDone: () => void; onCancel: () => void }) {
  const { busy, error, run } = useAction();
  const toast = useToast();
  return (
    <div className="grid gap-4">
      <p>{t('team.disableAsk', { name: member.name })}</p>
      {error && <Notice tone="error">{error.message}</Notice>}
      <div className="flex justify-end gap-2">
        <Button variant="neutral" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button variant="danger" busy={busy} onClick={() => run(async () => { await api(`/api/users/${member.id}/disabled`, 'PUT', { disabled: true }); toast(t('team.disabled')); onDone(); })}>{t('team.disable')}</Button>
      </div>
    </div>
  );
}
