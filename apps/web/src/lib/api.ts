'use client';
import type { ApiErrorBody } from '@att/core';
import { useCallback, useEffect, useState } from 'react';
import { t, tMaybe } from '@/i18n';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, ...(method !== 'GET' && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }) });
  } catch {
    throw new ApiError(0, 'network', t('error.network'));
  }
  const json = (await res.json().catch(() => null)) as (T & Partial<ApiErrorBody>) | null;
  if (res.ok && json) return json;
  const e = json?.error;
  const code = e?.code ?? 'server_error';
  throw new ApiError(res.status, code, tMaybe(`error.${code}`, e?.message ?? t('error.server_error')), e?.fields);
}

export function useApi<T>(path: string | null, loginPath = '/login') {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      // Session ended elsewhere: go back to login rather than showing a broken page.
      if ((e as ApiError).status === 401) return location.replace(loginPath);
      setError(e as ApiError);
    }
    setLoading(false);
  }, [path, loginPath]);
  useEffect(() => void reload(), [reload]);
  return { data, error, loading, reload };
}

/** Runs a form action, tracking progress and errors. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'server_error', t('error.server_error')));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, fields: error?.fields ?? {}, run, reset: () => setError(null) };
}

export const formValues = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;
