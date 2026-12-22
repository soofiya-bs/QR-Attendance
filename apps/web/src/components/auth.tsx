'use client';
import { Button, ButtonLink, Notice, TextField } from '@att/ui';
import type { TenantPublic } from '@att/core';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { t } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';

export function ProductMark() {
  return (
    <span className="inline-flex items-center gap-2.5 text-[17px] font-medium">
      <img src="/icon.svg" alt="" width={36} height={36} />
      {t('app.name')}
    </span>
  );
}

export function AuthCard({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="frosted w-full max-w-110 animate-rise rounded-card p-7 sm:p-9">
        <ProductMark />
        <h1 className="mt-7 text-[30px] leading-tight font-medium tracking-tight">{title}</h1>
        {lead && <p className="mt-2 text-muted">{lead}</p>}
        <div className="mt-6 grid gap-4">{children}</div>
      </div>
    </main>
  );
}

const TenantContext = createContext<TenantPublic>({ slug: '', name: '' });
export const useTenant = () => useContext(TenantContext);

/** Confirms the address belongs to an institution before showing any form. */
export function TenantGate({ children }: { children: ReactNode }) {
  const { data, error, reload } = useApi<TenantPublic>('/api/tenant');
  if (error?.code === 'unknown_institution') {
    return <AuthCard title={t('login.unknown')} lead={t('login.unknownHint')}><RootLink path="/signup">{t('site.create')}</RootLink></AuthCard>;
  }
  if (error) return <AuthCard title={error.message}><Button onClick={reload}>{t('common.retry')}</Button></AuthCard>;
  if (!data) return <p role="status" className="sr-only">{t('common.loading')}</p>;
  return <TenantContext value={data}>{children}</TenantContext>;
}

function RootLink({ path, children }: { path: string; children: ReactNode }) {
  return <ButtonLink href={`${location.protocol}//${location.host.split('.').slice(1).join('.')}${path}`} full>{children}</ButtonLink>;
}

/** The token sits after "#" and is removed from the address bar once read. */
function useLinkToken() {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const found = new URLSearchParams(location.hash.slice(1)).get('token');
    if (found) history.replaceState(null, '', location.pathname);
    setToken((prev) => prev ?? found);
  }, []);
  return token;
}

export function TokenForm({ endpoint, submit, withPassword, passwordLabel, children }: { endpoint: string; submit: string; withPassword?: boolean; passwordLabel?: string; children?: ReactNode }) {
  const token = useLinkToken();
  const { busy, error, fields, run } = useAction();
  const [done, setDone] = useState(false);
  if (token === undefined) return null;
  if (!token) return <><Notice tone="error">{t('verify.missing')}</Notice><ButtonLink href="/login" variant="neutral" full>{t('forgot.back')}</ButtonLink></>;
  if (done) return <>{children}</>;
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => {
        await api(endpoint, 'POST', { token, ...values });
        if (children) setDone(true);
        else location.replace('/');
      });
    }}>
      {withPassword && <TextField label={passwordLabel ?? t('common.password')} name="password" type="password" autoComplete="new-password" required hint={t('signup.passwordHint')} error={fields.password} />}
      {error && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{submit}</Button>
    </form>
  );
}
