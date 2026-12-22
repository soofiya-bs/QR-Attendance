import type { ReactNode } from 'react';
import { TenantGate } from '@/components/auth';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <TenantGate>{children}</TenantGate>;
}
