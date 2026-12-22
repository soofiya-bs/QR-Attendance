'use client';
import { SLUG_PATTERN } from '@att/core';
import { Button, ButtonLink, Card, TextField } from '@att/ui';
import { useEffect, useState } from 'react';
import { ProductMark } from '@/components/auth';
import { t } from '@/i18n';
import { formValues } from '@/lib/api';

export default function Home() {
  const [error, setError] = useState('');
  const [host, setHost] = useState('');
  useEffect(() => setHost(location.host), []);
  return (
    <main className="mx-auto grid min-h-dvh max-w-240 content-center gap-10 px-5 py-10 md:grid-cols-[1.3fr_1fr] md:items-center">
      <div>
        <ProductMark />
        <h1 className="mt-8 text-[44px] leading-[1.05] font-medium tracking-tight sm:text-[60px]">{t('site.title')}</h1>
        <p className="mt-5 mb-8 max-w-110 text-lg text-muted">{t('site.lead')}</p>
        <ButtonLink href="/signup">{t('site.create')}</ButtonLink>
      </div>
      <Card title={t('site.find')}>
        <form className="grid gap-4" noValidate onSubmit={(e) => {
          e.preventDefault();
          const slug = formValues(e.currentTarget).slug!.trim().toLowerCase().split('.')[0]!;
          if (!SLUG_PATTERN.test(slug)) return setError(t('site.findInvalid'));
          location.href = `${location.protocol}//${slug}.${location.host}/login`;
        }}>
          <TextField label={t('site.findLabel')} name="slug" autoCapitalize="none" spellCheck={false} suffix={host && `.${host}`} error={error} />
          <Button type="submit" variant="neutral" full>{t('site.findGo')}</Button>
        </form>
      </Card>
    </main>
  );
}
