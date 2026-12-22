'use client';
import { ButtonLink, Card, EmptyState, PageTitle } from '@att/ui';
import { CircleHelp } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { SECTIONS } from '@/components/nav';
import { t } from '@/i18n';

/** Sections planned for later phases say so plainly; anything else is a missing page. */
export default function Section() {
  const path = usePathname();
  const s = SECTIONS.find((x) => x.phase && x.href === path);
  const name = s ? t(s.label) : t('notFound.title');
  return (
    <>
      <PageTitle>{name}</PageTitle>
      <Card>
        <EmptyState icon={s?.icon ?? CircleHelp} title={s ? t('soon.title') : t('notFound.title')} action={<ButtonLink href="/" variant="neutral">{t('common.back')}</ButtonLink>}>
          {s ? t('soon.text', { name, phase: s.phase! }) : t('notFound.text')}
        </EmptyState>
      </Card>
    </>
  );
}
