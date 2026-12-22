'use client';
import type { SessionSummary } from '@att/core';
import { Card, Notice, PageTitle } from '@att/ui';
import { SessionGrid } from '@/components/session-card';
import { t } from '@/i18n';
import { useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';

export default function Live() {
  const { data, error, reload } = useApi<{ sessions: SessionSummary[] }>('/api/sessions?open=true');
  useLiveRefresh(reload);
  return <><PageTitle>{t('nav.live')}</PageTitle><Card>{error && <Notice tone="error">{error.message}</Notice>}{data && <SessionGrid sessions={data.sessions} empty="sessions.liveEmpty" hint="sessions.liveHint" />}</Card></>;
}
