'use client';
import { Button, Notice, TextField } from '@att/ui';
import Link from 'next/link';
import { useState } from 'react';
import { AuthCard, useTenant } from '@/components/auth';
import { t } from '@/i18n';
import { api, formValues, useAction } from '@/lib/api';

export default function Login() {
  const tenant = useTenant();
  const { busy, error, run, reset } = useAction();
  const [email, setEmail] = useState('');
  const [resent, setResent] = useState(false);
  return (
    <AuthCard title={t('login.title')} lead={t('login.lead', { institution: tenant.name })}>
      <form className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        setResent(false);
        void run(async () => {
          await api('/api/auth/login', 'POST', values);
          location.replace('/');
        });
      }}>
        <TextField label={t('common.email')} name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label={t('common.password')} name="password" type="password" autoComplete="current-password" required />
        {error && <Notice tone="error">{error.message}</Notice>}
        {resent && <Notice tone="success">{t('login.resent')}</Notice>}
        <Button type="submit" busy={busy} full>{t('login.submit')}</Button>
        {error?.code === 'email_unverified' && (
          <Button variant="neutral" full onClick={() => run(async () => { await api('/api/auth/resend-verification', 'POST', { email }); reset(); setResent(true); })}>{t('login.resend')}</Button>
        )}
      </form>
      <Link href="/forgot-password" className="text-center text-sm underline underline-offset-4">{t('login.forgot')}</Link>
      <Link href="/student/login" className="text-center text-sm underline underline-offset-4">{t('student.link')}</Link>
    </AuthCard>
  );
}
