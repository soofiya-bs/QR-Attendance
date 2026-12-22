'use client';
import { AuthCard, TokenForm, useTenant } from '@/components/auth';
import { t } from '@/i18n';

export default function AcceptInvite() {
  const tenant = useTenant();
  return <AuthCard title={t('invite.title', { institution: tenant.name })} lead={t('invite.lead')}><TokenForm endpoint="/api/auth/accept-invite" submit={t('invite.submit')} withPassword /></AuthCard>;
}
