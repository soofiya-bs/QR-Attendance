import '@fontsource-variable/outfit';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ToastProvider } from '@att/ui';
import { t } from '@/i18n';

export const metadata: Metadata = { title: t('app.name'), icons: '/icon.svg' };
export const viewport: Viewport = { themeColor: '#EDF1F4' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><ToastProvider>{children}</ToastProvider></body></html>;
}
