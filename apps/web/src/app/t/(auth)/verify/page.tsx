import { AuthCard, TokenForm } from '@/components/auth';
import { t } from '@/i18n';

// Needs a click, so mail scanners that open links automatically cannot use up the token.
export default function Verify() {
  return <AuthCard title={t('verify.title')} lead={t('verify.lead')}><TokenForm endpoint="/api/auth/verify-email" submit={t('verify.submit')} /></AuthCard>;
}
