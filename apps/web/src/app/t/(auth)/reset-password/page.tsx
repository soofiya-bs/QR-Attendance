import { ButtonLink, Notice } from '@att/ui';
import { AuthCard, TokenForm } from '@/components/auth';
import { t } from '@/i18n';

export default function ResetPassword() {
  return (
    <AuthCard title={t('reset.title')}>
      <TokenForm endpoint="/api/auth/reset-password" submit={t('reset.submit')} withPassword passwordLabel={t('reset.new')}>
        <Notice tone="success">{t('reset.done')}</Notice>
        <ButtonLink href="/login" full>{t('login.submit')}</ButtonLink>
      </TokenForm>
    </AuthCard>
  );
}
