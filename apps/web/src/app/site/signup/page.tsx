'use client';
import { suggestSlug } from '@att/core';
import { Button, ButtonLink, Notice, TextField } from '@att/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthCard } from '@/components/auth';
import { t } from '@/i18n';
import { api, formValues, useAction } from '@/lib/api';

type Check = { available: boolean; reason?: 'taken' | 'invalid' } | null;

export default function SignUp() {
  const { busy, error, fields, run } = useAction();
  const [slug, setSlug] = useState('');
  const [edited, setEdited] = useState(false);
  const [check, setCheck] = useState<Check>(null);
  const [host, setHost] = useState('');
  const [sent, setSent] = useState<{ email: string; url: string } | null>(null);
  useEffect(() => setHost(location.host), []);

  useEffect(() => {
    setCheck(null);
    if (!slug) return;
    let current = true;
    const timer = setTimeout(() => api<Check>(`/api/signup/address/${encodeURIComponent(slug)}`).then((r) => current && setCheck(r), () => {}), 350);
    return () => { current = false; clearTimeout(timer); };
  }, [slug]);

  if (sent) {
    return <AuthCard title={t('signup.sentTitle')} lead={t('signup.sent', { email: sent.email })}><ButtonLink href={sent.url} variant="neutral" full>{t('signup.goLogin')}</ButtonLink></AuthCard>;
  }
  const slugError = fields.slug ?? (check && !check.available ? t(check.reason === 'taken' ? 'signup.addressTaken' : 'signup.addressInvalid') : undefined);
  return (
    <AuthCard title={t('signup.title')} lead={t('signup.lead')}>
      <form className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        void run(async () => {
          const { url } = await api<{ url: string }>('/api/signup', 'POST', values);
          setSent({ email: values.email!, url });
        });
      }}>
        <TextField label={t('signup.institution')} name="institutionName" autoComplete="organization" required error={fields.institutionName}
          onChange={(e) => !edited && setSlug(suggestSlug(e.target.value))} />
        <TextField label={t('signup.address')} name="slug" autoCapitalize="none" spellCheck={false} required value={slug} suffix={host && `.${host}`}
          onChange={(e) => { setEdited(true); setSlug(e.target.value.toLowerCase()); }} error={slugError} hint={check?.available ? t('signup.addressFree') : undefined} />
        <TextField label={t('signup.yourName')} name="name" autoComplete="name" required error={fields.name} />
        <TextField label={t('common.email')} name="email" type="email" autoComplete="email" required error={fields.email} />
        <TextField label={t('common.password')} name="password" type="password" autoComplete="new-password" minLength={10} required hint={t('signup.passwordHint')} error={fields.password} />
        {error && <Notice tone="error">{error.message}</Notice>}
        <Button type="submit" busy={busy} full>{t('signup.submit')}</Button>
      </form>
      <Link href="/" className="text-center text-sm underline underline-offset-4">{t('signup.haveAccount')}</Link>
    </AuthCard>
  );
}
