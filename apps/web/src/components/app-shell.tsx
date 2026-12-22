'use client';
import type { Me, SessionSummary } from '@att/core';
import { Avatar, AvatarStack, Button, cx, IconButton, Menu, Modal, NavGroup, NavItem, Notice, SearchField, Sidebar, TabBar, tabClass, TopBar, useToast } from '@att/ui';
import { Activity, CalendarClock, LayoutGrid, Menu as MenuIcon, MoreVertical, PanelLeft, QrCode, Settings, Smartphone } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { t } from '@/i18n';
import { api, useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';
import { Feed } from './feed';
import { MeContext } from './me';
import { DASHBOARD, GROUPS, INTEGRATIONS, type Section } from './nav';
import { PasswordDialog } from './password';
import { SearchDialog } from './search';

export function AppShell({ children }: { children: ReactNode }) {
  const { data, error, reload } = useApi<Me>('/api/auth/me');
  const value = useMemo(() => data && { ...data, can: (p: Me['permissions'][number]) => data.permissions.includes(p), reload }, [data, reload]);
  if (error) return <main className="mx-auto grid min-h-dvh max-w-100 content-center gap-4 p-6"><Notice tone="error">{error.message}</Notice><Button onClick={reload}>{t('common.retry')}</Button></main>;
  if (!value) return <p role="status" className="sr-only">{t('common.loading')}</p>;
  return <MeContext value={value}><Shell me={value}>{children}</Shell></MeContext>;
}

type Panel = 'menu' | 'feed' | 'search' | 'password' | null;

function Shell({ me, children }: { me: Me & { can: (p: Me['permissions'][number]) => boolean }; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const close = () => setPanel(null);
  useEffect(() => setCollapsed(localStorage.getItem('sidebar') === 'collapsed'), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPanel('search'); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const toast = useToast();
  const { data: live, reload: reloadLive } = useApi<{ sessions: SessionSummary[] }>(me.can('attendance.read') ? '/api/sessions?open=true' : null);
  useLiveRefresh(reloadLive, 3000);
  const openNow = live?.sessions.filter((s) => s.open) ?? [];
  const shareApp = async () => {
    const url = `${location.origin}/student`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    toast(t('app.copied', { url }));
  };
  const toggle = () => setCollapsed((c) => { localStorage.setItem('sidebar', c ? 'open' : 'collapsed'); return !c; });

  const allowed = (s: Section) => !s.needs || me.can(s.needs);
  const item = (s: Section, small: boolean) => (
    <NavItem key={s.href} href={s.href} label={t(s.label)} icon={s.icon} active={path === s.href || (s.href !== '/' && path.startsWith(`${s.href}/`))} soon={s.phase ? t('nav.soon') : undefined} collapsed={small} onClick={close} />
  );
  const logout = async () => { await api('/api/auth/logout', 'POST').catch(() => {}); location.replace('/login'); };
  const account = <Menu up icon={MoreVertical} label={t('top.account')} actions={[{ label: t('top.password'), onSelect: () => setPanel('password') }, { label: t('top.logout'), onSelect: logout }]} />;

  const sidebar = (small: boolean, toggleButton?: ReactNode) => (
    <Sidebar menuLabel={t('nav.menu')} collapsed={small} toggle={toggleButton}
      brand={
        <Link href="/" onClick={close} className="flex items-center gap-2.5 rounded-full">
          <img src="/icon.svg" alt="" width={40} height={40} className="shrink-0" />
          <span className={small ? 'sr-only' : 'truncate text-lg font-medium'}>{t('app.name')}</span>
        </Link>
      }
      footer={small ? <div className="grid justify-items-start gap-2">{account}</div> : (
        <div className="rounded-card border border-white bg-solid/80 p-3 shadow-soft">
          <div className="mb-3 flex gap-1.5">
            <IconButton icon={Activity} label={t('top.feed')} onClick={() => setPanel('feed')} />
            <IconButton icon={Smartphone} label={t('nav.app')} onClick={shareApp} />
            {me.can('settings.manage') && <IconButton icon={Settings} label={t('nav.settings')} onClick={() => { close(); router.push('/settings'); }} />}
          </div>
          <div className="flex items-center gap-2.5">
            <Avatar name={me.user.name} />
            <div className="min-w-0 flex-1 leading-snug">
              <p className="truncate text-sm font-medium">{me.user.name}</p>
              <p className="truncate text-xs text-muted">{me.user.email}</p>
            </div>
            {account}
          </div>
        </div>
      )}>
      {item(DASHBOARD, small)}
      {GROUPS.map((g) => {
        const items = g.items.filter(allowed);
        return items.length > 0 && <NavGroup key={g.title} title={t(g.title)} collapsed={small}>{items.map((s) => item(s, small))}</NavGroup>;
      })}
    </Sidebar>
  );

  const pill = 'hidden h-10 items-center gap-2 rounded-full border border-white/70 bg-solid/70 px-4 text-sm transition duration-150 hover:bg-solid lg:inline-flex';
  const tabs = [{ ...DASHBOARD, icon: LayoutGrid }, { href: '/take-attendance', label: 'nav.attendance' as const, icon: QrCode }, { href: '/sessions', label: 'nav.sessions' as const, icon: CalendarClock }];
  return (
    <div className="mx-auto max-w-400 gap-6 px-4 md:grid md:grid-cols-[auto_minmax(0,1fr)] md:px-5">
      <a href="#content" className="sr-only z-50 rounded-full bg-ink-2 px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">{t('nav.skip')}</a>
      <aside className={cx('sticky top-0 hidden h-dvh md:block', collapsed ? 'w-11' : 'w-60')}>
        {sidebar(collapsed, <IconButton icon={PanelLeft} label={t(collapsed ? 'nav.expand' : 'nav.collapse')} aria-expanded={!collapsed} onClick={toggle} className="border-transparent bg-transparent" />)}
      </aside>
      <div className="min-w-0">
        <TopBar search={<SearchField label={t('top.search')} shortcut={t('top.shortcut')} onOpen={() => setPanel('search')} />}>
          {allowed(INTEGRATIONS) && <Link href={INTEGRATIONS.href} className={pill}><INTEGRATIONS.icon size={15} strokeWidth={1.75} aria-hidden />{t('nav.integrations')}</Link>}
          <Link href="/live" className={pill}>{t('top.liveNow')} <span className="text-muted">({openNow.length})</span>{openNow.length > 0 && <AvatarStack label={openNow.map((s) => s.trainerName).join(', ')} names={openNow.map((s) => s.trainerName)} />}</Link>
          <span className="xl:hidden"><IconButton icon={Activity} label={t('top.feed')} onClick={() => setPanel('feed')} /></span>
        </TopBar>
        <div className="gap-5 xl:grid xl:grid-cols-[minmax(0,1fr)_340px]">
          <main id="content" tabIndex={-1} className="min-w-0 pb-28 outline-none md:pb-10">{children}</main>
          <aside className="frosted mb-10 hidden self-start rounded-card p-5 xl:block"><Feed key={path} /></aside>
        </div>
      </div>
      <TabBar label={t('nav.tabs')}>
        {tabs.map((s) => <Link key={s.href} href={s.href} aria-current={path === s.href ? 'page' : undefined} className={tabClass(path === s.href)}><s.icon size={18} strokeWidth={1.75} aria-hidden />{t(s.label)}</Link>)}
        <button type="button" onClick={() => setPanel('menu')} className={tabClass(false)}><MenuIcon size={18} strokeWidth={1.75} aria-hidden />{t('nav.more')}</button>
      </TabBar>
      <Modal side="left" open={panel === 'menu'} onClose={close} title={t('nav.more')} closeLabel={t('common.close')}><div className="min-h-0 flex-1">{sidebar(false)}</div></Modal>
      <Modal side="right" open={panel === 'feed'} onClose={close} title={t('feed.title')} closeLabel={t('common.close')}><Feed heading={false} /></Modal>
      <SearchDialog open={panel === 'search'} onClose={close} />
      <PasswordDialog open={panel === 'password'} onClose={close} />
    </div>
  );
}
