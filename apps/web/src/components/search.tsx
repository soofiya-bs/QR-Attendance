'use client';
import type { Batch, Branch, Member, Student } from '@att/core';
import { Modal, Pill, TextField } from '@att/ui';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { t } from '@/i18n';
import { useApi } from '@/lib/api';
import { useMe } from './me';
import { SECTIONS } from './nav';

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Modal open={open} onClose={onClose} title={t('search.title')} closeLabel={t('common.close')}><Results onClose={onClose} /></Modal>;
}

function Results({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const [q, setQ] = useState('');
  const people = useApi<{ users: Member[] }>(me.can('user.read') ? '/api/users' : null).data?.users ?? [];
  const branches = useApi<{ branches: Branch[] }>('/api/branches').data?.branches ?? [];
  const batches = useApi<{ batches: Batch[] }>(me.can('class.read') ? '/api/batches' : null).data?.batches ?? [];
  const wanted = useDeferredValue(q.trim());
  const students = useApi<{ students: Student[] }>(me.can('class.read') && wanted ? `/api/students?limit=5&q=${encodeURIComponent(wanted)}` : null).data?.students ?? [];
  const hit = (...s: (string | null)[]) => s.some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()));
  const pages = SECTIONS.filter((s) => !s.phase && (!s.needs || me.can(s.needs)));
  const results = [
    ...pages.filter((s) => hit(t(s.label))).map((s) => ({ href: s.href, name: t(s.label), kind: t('search.page') })),
    ...(q.trim() ? people.filter((p) => hit(p.name, p.email)).map((p) => ({ href: '/team', name: p.name, kind: t('search.person') })) : []),
    ...(q.trim() ? students.map((s) => ({ href: `/students?q=${encodeURIComponent(s.rollNo)}`, name: s.name, kind: t('search.student') })) : []),
    ...(q.trim() ? batches.filter((b) => hit(b.name, b.courseName)).map((b) => ({ href: '/batches', name: b.name, kind: t('search.batch') })) : []),
    ...(q.trim() ? branches.filter((b) => hit(b.name, b.code)).map((b) => ({ href: '/branches', name: b.name, kind: t('search.branch') })) : []),
  ].slice(0, 10);
  return (
    <>
      <TextField label={t('search.placeholder')} autoFocus autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="mt-3 grid min-h-60 content-start gap-0.5">
        {results.map((r, i) => (
          <li key={i}><Link href={r.href} onClick={onClose} className="flex h-11 items-center justify-between rounded-full px-4 hover:bg-chip"><span className="truncate">{r.name}</span><Pill>{r.kind}</Pill></Link></li>
        ))}
        {!results.length && <li className="px-4 py-6 text-center text-muted">{t('search.none', { q })}</li>}
      </ul>
    </>
  );
}
