import { AuthCard } from '@/components/auth';
import { ButtonLink } from '@att/ui';
import { t } from '@/i18n';

export default function NotFound() {
  return <AuthCard title={t('notFound.title')} lead={t('notFound.text')}><ButtonLink href="/" full>{t('common.back')}</ButtonLink></AuthCard>;
}
