'use client';
import { Button, Modal, Notice, TextField, useToast } from '@att/ui';
import { t } from '@/i18n';
import { api, formValues, useAction } from '@/lib/api';

export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Modal open={open} onClose={onClose} title={t('password.title')} closeLabel={t('common.close')}><Form onClose={onClose} /></Modal>;
}
function Form({ onClose }: { onClose: () => void }) {
  const { busy, error, fields, run } = useAction();
  const toast = useToast();
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => { await api('/api/auth/change-password', 'POST', values); toast(t('password.done')); onClose(); });
    }}>
      <TextField label={t('password.current')} name="current" type="password" autoComplete="current-password" required error={fields.current} />
      <TextField label={t('password.new')} name="password" type="password" autoComplete="new-password" required hint={t('signup.passwordHint')} error={fields.password} />
      {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t('common.save')}</Button>
    </form>
  );
}
