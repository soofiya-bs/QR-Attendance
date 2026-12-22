import type { Permission } from '@att/core';
import type { Icon } from '@att/ui';
import { Activity, BarChart3, BookOpen, Building2, CalendarClock, Code2, CreditCard, Download, GraduationCap, LayoutGrid, Plug, QrCode, ScrollText, Settings, ShieldX, Upload, Users, UsersRound } from 'lucide-react';
import type { TextKey } from '@/i18n';

/** `phase` marks a section that is not built yet; it opens a page saying so. */
export interface Section { href: string; label: TextKey; icon: Icon; phase?: number; needs?: Permission }
export const DASHBOARD: Section = { href: '/', label: 'nav.dashboard', icon: LayoutGrid };
export const INTEGRATIONS: Section = { href: '/integrations', label: 'nav.integrations', icon: Plug, phase: 5, needs: 'settings.manage' };
export const GROUPS: { title: TextKey; items: Section[] }[] = [
  { title: 'nav.attendance', items: [
    { href: '/live', label: 'nav.live', icon: Activity, needs: 'attendance.read' },
    { href: '/take-attendance', label: 'nav.take', icon: QrCode, needs: 'attendance.take' },
    { href: '/sessions', label: 'nav.sessions', icon: CalendarClock, needs: 'attendance.read' },
    { href: '/rejected-scans', label: 'nav.rejected', icon: ShieldX, needs: 'attendance.read' },
  ] },
  { title: 'nav.people', items: [
    { href: '/students', label: 'nav.students', icon: GraduationCap, needs: 'class.read' },
    { href: '/batches', label: 'nav.batches', icon: UsersRound, needs: 'class.read' },
    { href: '/courses', label: 'nav.courses', icon: BookOpen, needs: 'class.read' },
    { href: '/team', label: 'nav.team', icon: Users, needs: 'user.read' },
    { href: '/import', label: 'nav.import', icon: Upload, needs: 'class.manage' },
  ] },
  { title: 'nav.data', items: [
    { href: '/reports', label: 'nav.reports', icon: BarChart3, phase: 3 },
    { href: '/exports', label: 'nav.exports', icon: Download, phase: 3 },
    { href: '/api-webhooks', label: 'nav.api', icon: Code2, phase: 5, needs: 'settings.manage' },
  ] },
  { title: 'nav.admin', items: [
    { href: '/branches', label: 'nav.branches', icon: Building2 },
    { href: '/settings', label: 'nav.settings', icon: Settings, needs: 'settings.manage' },
    { href: '/billing', label: 'nav.billing', icon: CreditCard, phase: 4, needs: 'billing.manage' },
    { href: '/audit-log', label: 'nav.audit', icon: ScrollText, needs: 'audit.read' },
  ] },
];
export const SECTIONS = [DASHBOARD, ...GROUPS.flatMap((g) => g.items), INTEGRATIONS];
