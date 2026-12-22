'use client';
import { Button, cx, Notice, TextField } from '@att/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthCard, TenantGate, useTenant } from '@/components/auth';
import { t } from '@/i18n';
import { api, formValues, useAction } from '@/lib/api';
import { deviceKey } from '@/lib/device';

export default function StudentLogin() {
  return <TenantGate><Form /></TenantGate>;
}

function Form() {
  const tenant = useTenant();
  const [first, setFirst] = useState(false);
  const [roll, setRoll] = useState('');
  const { busy, error, fields, run, reset } = useAction();
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => setCode(sessionStorage.getItem('pending-code')), []);
  return (
    <AuthCard title={t('student.title')} lead={tenant.name}>
      <div role="tablist" className="grid grid-cols-2 rounded-full bg-chip p-1">
        {[false, true].map((v) => <button key={String(v)} type="button" role="tab" aria-selected={first === v} onClick={() => { setFirst(v); reset(); }} className={cx('h-10 rounded-full text-sm font-medium', first === v ? 'bg-solid' : 'text-ink')}>{t(v ? 'student.first' : 'student.login')}</button>)}
      </div>
      <form key={String(first)} className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        const v = formValues(e.currentTarget);
        void run(async () => {
          await api(first ? '/api/student/activate' : '/api/student/login', 'POST', { ...v, device: await deviceKey() });
          sessionStorage.removeItem('pending-code');
          location.replace(code ? `/m/${code}` : '/student');
        });
      }}>
        <TextField label={t('students.roll')} name="rollNo" required maxLength={40} autoComplete="username" autoCapitalize="characters" value={roll} onChange={(e) => setRoll(e.target.value)} error={fields.rollNo} />
        {first && <TextField label={t('student.code')} name="code" required minLength={8} maxLength={12} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} hint={t('student.codeHint')} error={fields.code} />}
        <TextField label={t(first ? 'student.newPassword' : 'common.password')} name="password" type="password" required autoComplete={first ? 'new-password' : 'current-password'} hint={first ? t('signup.passwordHint') : undefined} error={fields.password} />
        {first && <Notice tone="info">{t('student.phoneNote')}</Notice>}
        {error && !Object.keys(fields).length && <Notice tone="error">{error.message}</Notice>}
        <Button type="submit" busy={busy} full>{t(first ? 'student.activate' : 'student.login')}</Button>
      </form>
      <Link href="/login" className="text-center text-sm underline underline-offset-4">{t('student.staff')}</Link>
    </AuthCard>
  );
}
