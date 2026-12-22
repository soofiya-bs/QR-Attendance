'use client';
import type { AttendanceStatus, RosterRow, SessionDetail } from '@att/core';
import { Avatar, Button, ButtonLink, Card, DataTable, EmptyState, IconButton, Modal, Notice, PageTitle, SelectField, StatRow, StatusPill, TextField, useToast, type Status } from '@att/ui';
import { Pencil, ShieldCheck } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Confirm } from '@/components/confirm';
import { useDates } from '@/components/me';
import { t, type TextKey } from '@/i18n';
import { api, formValues, useAction, useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';

const PILL: Record<RosterRow['status'], Status> = { present: 'present', absent: 'absent', excused: 'excused', waiting: 'scheduled' };

export default function SessionPage() {
  const { id } = useParams<{ id: string }>();
  const dates = useDates();
  const toast = useToast();
  const { data, error, reload } = useApi<SessionDetail>(`/api/sessions/${id}`);
  useLiveRefresh(reload);
  const [row, setRow] = useState<RosterRow | null>(null);
  const [closing, setClosing] = useState(false);
  if (error) return <Notice tone="error">{error.message}</Notice>;
  if (!data) return null;
  const s = data.session;
  return (
    <>
      <PageTitle actions={s.open && <div className="flex gap-2"><ButtonLink href={`/projector/${id}`}>{t('session.projector')}</ButtonLink><Button variant="neutral" onClick={() => setClosing(true)}>{t('session.close')}</Button></div>}>{s.batchName}</PageTitle>
      <div className="grid gap-5">
        <Card>
          <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <StatusPill status={s.open ? 'live' : 'closed'} label={t(s.open ? 'status.live' : 'status.closed')} />
            <span>{[s.courseName, s.subject].filter(Boolean).join(' · ')}</span>
            <span className="text-muted">{dates.full(s.startedAt)} – {dates.time(s.closedAt ?? s.endsAt)} · {t('session.by', { name: s.trainerName })}</span>
          </div>
          <StatRow stats={[{ label: t(s.open ? 'status.waiting' : 'status.absent'), value: s.total - s.present - s.excused }, { label: t('status.excused'), value: s.excused }, { label: t('status.present'), value: `${s.present} / ${s.total}` }]} />
        </Card>
        <Card title={t('session.register')}>
          <DataTable caption={t('session.register')} rows={data.roster.map((r) => ({ ...r, id: r.studentId }))} empty={null} columns={[
            { key: 'n', header: t('common.name'), cell: (r) => <span className="flex items-center gap-3"><Avatar name={r.name} /><span className="leading-snug"><span className="block font-medium">{r.name}</span><span className="block text-[12.5px] text-muted">{r.rollNo}</span></span></span> },
            { key: 's', header: t('team.status'), cell: (r) => <span className="flex flex-wrap gap-1.5"><StatusPill status={PILL[r.status]} label={t(`status.${r.status}`)} />{r.method === 'manual' && <StatusPill status="manual" label={t('status.manual')} />}</span> },
            { key: 't', header: t('session.time'), cell: (r) => r.markedAt ? <span className="leading-snug"><span className="block whitespace-nowrap tabular-nums">{dates.clock(r.markedAt)}</span>{r.reason && <span className="block text-[12.5px] text-muted">{r.reason} · {r.markedBy}</span>}</span> : '–', className: 'hidden sm:table-cell' },
            { key: 'a', header: t('common.actions'), srOnlyHeader: true, className: 'w-10', cell: (r) => data.canCorrect && <IconButton icon={Pencil} label={t('session.correctFor', { name: r.name })} onClick={() => setRow(r)} /> },
          ]} />
        </Card>
        <Card title={t('session.rejected')}>
          <DataTable caption={t('session.rejected')} rows={data.rejected} empty={<EmptyState icon={ShieldCheck} title={t('session.noRejected')} />} columns={[
            { key: 'n', header: t('rejected.student'), cell: (r) => <span className="font-medium">{r.studentName} <span className="font-normal text-muted">{r.rollNo}</span></span> },
            { key: 'r', header: t('rejected.filter'), cell: (r) => <StatusPill status="late" label={t(`reason.${r.reason}` as TextKey)} /> },
            { key: 't', header: t('session.time'), cell: (r) => <span className="tabular-nums">{dates.clock(r.at)}</span> },
          ]} />
        </Card>
      </div>
      <Modal open={!!row} onClose={() => setRow(null)} title={t('session.correct')} closeLabel={t('common.close')}>
        {row && <CorrectForm row={row} sessionId={id} canExcuse={data.canExcuse} onDone={() => { setRow(null); toast(t('common.saved')); void reload(); }} />}
      </Modal>
      {closing && <Confirm title={t('session.close')} text={t('session.closeAsk')} action={t('session.close')} onClose={() => setClosing(false)} onConfirm={async () => { await api(`/api/sessions/${id}/close`, 'POST'); setClosing(false); toast(t('session.closed')); await reload(); }} />}
    </>
  );
}

interface Change { id: string; at: string; from: AttendanceStatus | null; to: AttendanceStatus; reason: string; by: string | null }
function CorrectForm({ row, sessionId, canExcuse, onDone }: { row: RosterRow; sessionId: string; canExcuse: boolean; onDone: () => void }) {
  const dates = useDates();
  const { busy, error, fields, run } = useAction();
  const url = `/api/sessions/${sessionId}/records/${row.studentId}`;
  const history = useApi<{ changes: Change[] }>(row.changes ? `${url}/changes` : null).data?.changes ?? [];
  const options = (['present', 'absent', ...(canExcuse ? ['excused' as const] : [])] as AttendanceStatus[]).filter((s) => s !== row.status);
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const v = formValues(e.currentTarget); void run(async () => { await api(url, 'PUT', v); onDone(); }); }}>
      <p className="font-medium">{row.name} <span className="font-normal text-muted">{row.rollNo}</span></p>
      <SelectField label={t('session.newStatus')} name="status" options={options.map((s) => ({ value: s, label: t(`status.${s}`) }))} />
      <TextField label={t('common.reason')} name="reason" required minLength={3} maxLength={300} hint={t('session.reasonHint')} error={fields.reason} />
      {error && !fields.reason && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" busy={busy} full>{t('common.save')}</Button>
      {history.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">{t('session.history')}</h3>
          <ul className="grid gap-2 text-sm">{history.map((h) => <li key={h.id} className="rounded-tile bg-solid px-4 py-2.5"><span className="block">{t('session.change', { from: t(h.from ? `status.${h.from}` : 'session.noStatus'), to: t(`status.${h.to}`) })}: {h.reason}</span><span className="text-[12.5px] text-muted">{h.by ?? t('session.byScan')} · {dates.full(h.at)}</span></li>)}</ul>
        </div>
      )}
    </form>
  );
}
