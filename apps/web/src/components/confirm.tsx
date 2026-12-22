'use client';
import type { ActivationCode } from '@att/core';
import { Button, Modal, Notice, TextField } from '@att/ui';
import { t } from '@/i18n';
import { formValues, useAction } from '@/lib/api';
import { downloadCsv } from '@/lib/download';

interface Props { title: string; text: string; action: string; danger?: boolean; withReason?: boolean; onClose: () => void; onConfirm: (reason: string) => Promise<void> }
export function Confirm({ title, text, action, danger, withReason, onClose, onConfirm }: Props) {
  const { busy, error, fields, run } = useAction();
  return (
    <Modal open onClose={onClose} title={title} closeLabel={t('common.close')}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const { reason = '' } = formValues(e.currentTarget); void run(() => onConfirm(reason)); }}>
        <p>{text}</p>
        {withReason && <TextField label={t('common.reason')} name="reason" required minLength={3} maxLength={300} error={fields.reason} />}
        {error && !fields.reason && <Notice tone="error">{error.message}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="neutral" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy}>{action}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Codes are stored only in scrambled form, so this is the one chance to copy them. */
export function CodeList({ codes }: { codes: ActivationCode[] }) {
  return (
    <div className="grid gap-4">
      <Notice tone="info">{t('codes.once')}</Notice>
      <ul className="max-h-60 overflow-y-auto rounded-tile bg-solid px-4">
        {codes.map((c) => <li key={c.rollNo} className="flex min-h-11 items-center justify-between gap-3 border-b border-line last:border-0"><span className="min-w-0 truncate">{c.name} <span className="text-muted">{c.rollNo}</span></span><code className="font-sans font-medium tracking-wider tabular-nums">{c.code}</code></li>)}
      </ul>
      <p className="text-sm text-muted">{t('codes.how', { url: `${location.host}/student` })}</p>
      <Button full onClick={() => downloadCsv('activation-codes.csv', [[t('students.roll'), t('common.name'), t('codes.code')], ...codes.map((c) => [c.rollNo, c.name, c.code])])}>{t('codes.download')}</Button>
    </div>
  );
}
export function CodesModal({ codes, onClose }: { codes: ActivationCode[] | null; onClose: () => void }) {
  return <Modal open={!!codes} onClose={onClose} title={t('codes.title')} closeLabel={t('common.close')}>{codes?.length ? <CodeList codes={codes} /> : <p>{t('batches.codesNone')}</p>}</Modal>;
}
