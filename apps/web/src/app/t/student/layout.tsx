import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { manifest: '/student.webmanifest', icons: { icon: '/icon.svg', apple: '/icon-192.png' }, appleWebApp: { capable: true, title: 'Attendance' } };
export default function StudentLayout({ children }: { children: ReactNode }) {
  return children;
}
