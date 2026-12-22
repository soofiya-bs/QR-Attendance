'use client';
import type { StudentHome } from '@att/core';
import { Button } from '@att/ui';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AuthCard } from '@/components/auth';
import { Result } from '@/components/scanner';
import { t } from '@/i18n';
import { api, ApiError } from '@/lib/api';

/** Where the phone's own camera lands. Without a login here nothing is sent, so it never counts as a wrong-phone attempt. */
export default function DeepLink() {
  const code = decodeURIComponent(useParams<{ code: string }>().code);
  const [zone, setZone] = useState<string | null>(null);
  const [out, setOut] = useState(false);
  useEffect(() => {
    api<StudentHome>('/api/student/home').then((h) => setZone(h.timezone), (e) => ((e as ApiError).status === 401 ? setOut(true) : setZone('UTC')));
  }, []);
  const noLogin = useCallback(() => setOut(true), []);
  if (out) return <AuthCard title={t('deep.title')} lead={t('deep.text')}><Button variant="neutral" full onClick={() => { sessionStorage.setItem('pending-code', code); location.assign('/student/login'); }}>{t('deep.here')}</Button></AuthCard>;
  if (zone) return <Result text={code} timezone={zone} onLogin={noLogin} onDone={() => location.replace('/student')} />;
  return <p role="status" className="sr-only">{t('common.loading')}</p>;
}
