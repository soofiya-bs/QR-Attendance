'use client';
import { Button, Notice, TextField } from '@att/ui';
import Link from 'next/link';
import { useState } from 'react';
import { AuthCard } from '@/components/auth';
import { t } from '@/i18n';
import { api, formValues, useAction } from '@/lib/api';

export default function ForgotPassword() {
  const { busy, error, fields, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <AuthCard title={t('forgot.title')} lead={sent ? undefined : t('forgot.lead')}>
      {sent ? <Notice tone="success">{t('forgot.sent')}</Notice> : (
        <form className="grid gap-4" onSubmit={(e) => {
          e.preventDefault();
          const values = formValues(e.currentTarget);
          void run(async () => { await api('/api/auth/forgot-password', 'POST', values); setSent(true); });
        }}>
          <TextField label={t('common.email')} name="email" type="email" autoComplete="username" required error={fields.email} />
          {error && <Notice tone="error">{error.message}</Notice>}
          <Button type="submit" busy={busy} full>{t('forgot.submit')}</Button>
        </form>
      )}
      <Link href="/login" className="text-center text-sm underline underline-offset-4">{t('forgot.back')}</Link>
    </AuthCard>
  );
}
