'use client';
import { Button, Card, Notice, PageTitle, SelectField, TextField, useToast } from '@att/ui';
import { useMe } from '@/components/me';
import { t } from '@/i18n';
import { api, formValues, useAction } from '@/lib/api';

function AttendanceRules() {
  const me = useMe();
  const toast = useToast();
  const { busy, error, fields, run } = useAction();
  return (
    <Card title={t('settings.attendance')}>
      <form className="grid max-w-120 gap-4" onSubmit={(e) => {
        e.preventDefault();
        const values = Object.fromEntries(Object.entries(formValues(e.currentTarget)).map(([k, v]) => [k, Number(v)]));
        void run(async () => { await api('/api/tenant', 'PATCH', values); await me.reload(); toast(t('common.saved')); });
      }}>
        <TextField label={t('settings.window')} name="windowMinutes" type="number" min={1} max={60} required defaultValue={me.tenant.windowMinutes} error={fields.windowMinutes} />
        <TextField label={t('settings.maxWindow')} name="maxWindowMinutes" type="number" min={1} max={60} required defaultValue={me.tenant.maxWindowMinutes} error={fields.maxWindowMinutes} />
        <TextField label={t('settings.rotate')} name="rotateSeconds" type="number" min={5} max={60} required defaultValue={me.tenant.rotateSeconds} hint={t('settings.rotateHint')} error={fields.rotateSeconds} />
        {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
        <div><Button type="submit" busy={busy}>{t('common.save')}</Button></div>
      </form>
    </Card>
  );
}

export default function SettingsPage() {
  const me = useMe();
  const toast = useToast();
  const { busy, error, fields, run } = useAction();
  if (!me.can('settings.manage')) return <Notice tone="error">{t('error.forbidden')}</Notice>;
  const zones = [...new Set([me.tenant.timezone, 'Asia/Kolkata', 'UTC', ...Intl.supportedValuesOf('timeZone')])].sort();
  return (
    <>
      <PageTitle>{t('settings.title')}</PageTitle>
      <Card title={t('settings.institution')}>
        <form className="grid max-w-120 gap-4" onSubmit={(e) => {
          e.preventDefault();
          const values = formValues(e.currentTarget);
          void run(async () => { await api('/api/tenant', 'PATCH', values); await me.reload(); toast(t('common.saved')); });
        }}>
          <TextField label={t('signup.institution')} name="name" defaultValue={me.tenant.name} required error={fields.name} />
          <SelectField label={t('settings.timezone')} name="timezone" defaultValue={me.tenant.timezone} hint={t('settings.timezoneHint')} options={zones.map((z) => ({ value: z, label: z.replaceAll('_', ' ') }))} error={fields.timezone} />
          <TextField label={t('settings.address')} value={location.host} readOnly className="bg-chip" />
          {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
          <div><Button type="submit" busy={busy}>{t('common.save')}</Button></div>
        </form>
      </Card>
      <div className="mt-5"><AttendanceRules /></div>
    </>
  );
}
