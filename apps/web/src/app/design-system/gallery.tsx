'use client';
import { Avatar, AvatarStack, Button, Card, DataTable, Dropdown, EmptyState, IconButton, Menu, Modal, NavGroup, NavItem, Notice, PageTitle, PastelTile, Pill, SearchField, SelectField, StatRow, StatusPill, TextField, TimelineItem, TopBar, useToast, type Status } from '@att/ui';
import { ArrowUpRight, Bell, Flag, GraduationCap, LayoutGrid, MoreHorizontal, Pencil, QrCode, RefreshCw, ShieldX, UserCheck } from 'lucide-react';
import { useState } from 'react';

// Internal reference page. The names and numbers are examples, never real records, so this text is not translated.
const COLOURS = ['bg-1', 'bg-2', 'bg-3', 'surface-solid', 'ink', 'ink-2', 'muted', 'chip', 'line', 'control-line', 'lime', 'lime-deep', 'teal', 'teal-deep', 'pink', 'pink-deep', 'success', 'danger', 'frame'];
const STATUSES: [Status, string][] = [['present', 'Present'], ['excused', 'Excused'], ['absent', 'Absent'], ['late', 'Late'], ['manual', 'Manual'], ['live', 'Live'], ['closed', 'Closed'], ['scheduled', 'Scheduled']];
const PERIODS = [{ value: 'month', label: 'This month' }, { value: 'week', label: 'This week' }];
const expand = <IconButton icon={ArrowUpRight} label="Open" className="border-ink/10 bg-transparent hover:bg-white/40" />;

export function Gallery() {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <main className="mx-auto max-w-330 px-4 pb-12">
      <TopBar search={<SearchField label="Search students, batches, sessions…" shortcut="Ctrl K" onOpen={() => toast('Search opened')} />}>
        <span className="hidden items-center gap-3 text-sm sm:flex">Live now (5) <AvatarStack label="Five trainers" names={['Asha Nair', 'Ravi Kumar', 'Meera Das', 'John Paul', 'Sara Ali']} /></span>
      </TopBar>
      <PageTitle actions={<Pill tone="chip">Example content</Pill>}>Component library</PageTitle>
      <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)_340px]">
        <div>
          <NavItem href="/design-system" label="Dashboard" icon={LayoutGrid} active />
          <NavGroup title="Attendance"><NavItem href="/design-system" label="Take attendance" icon={QrCode} /><NavItem href="/design-system" label="Rejected scans" icon={ShieldX} soon="Soon" /></NavGroup>
          <NavGroup title="People"><NavItem href="/design-system" label="Students" icon={GraduationCap} /></NavGroup>
        </div>
        <div className="grid min-w-0 content-start gap-5">
          <Card title="Institution profile" actions={<IconButton icon={Pencil} label="Edit" />}>
            <StatRow stats={[{ label: 'Total students', value: '1,203' }, { label: 'Sessions this month', value: 912 }, { label: 'Average attendance', value: '92%' }]} />
          </Card>
          <Card title="Today’s Summary" actions={<><Dropdown label="Period" options={PERIODS} /><IconButton icon={RefreshCw} label="Refresh" /></>}>
            <div className="grid gap-2 sm:grid-cols-3">
              <PastelTile tone="lime" title="Present today" note={<>Updated:<br />16 Mar, 1:34 pm</>} count={231} action={expand} />
              <PastelTile tone="teal" title="On leave & excused" note={<>Updated:<br />16 Mar, 1:34 pm</>} count={23} action={expand} />
              <PastelTile tone="pink" title="Absent & late" note={<>Updated:<br />16 Mar, 1:34 pm</>} count={98} action={expand} />
            </div>
          </Card>
          <Card title="Status pills"><div className="flex flex-wrap gap-2">{STATUSES.map(([s, l]) => <StatusPill key={s} status={s} label={l} />)}</div></Card>
          <Card title="Table">
            <DataTable caption="Example table" empty={null} rows={[{ id: '1', name: 'Asha Nair', status: 'present' as Status, label: 'Present' }, { id: '2', name: 'Vivek Sharma', status: 'late' as Status, label: 'Late' }]}
              columns={[
                { key: 'n', header: 'Name', cell: (r) => <span className="flex items-center gap-3 font-medium"><Avatar name={r.name} />{r.name}</span> },
                { key: 's', header: 'Status', cell: (r) => <StatusPill status={r.status} label={r.label} /> },
                { key: 'm', header: 'Actions', srOnlyHeader: true, className: 'w-10 pr-0', cell: (r) => <Menu icon={MoreHorizontal} label={`Actions for ${r.name}`} actions={[{ label: 'Edit', onSelect: () => toast('Edit') }, { label: 'Remove', danger: true, onSelect: () => toast('Remove') }]} /> },
              ]} />
          </Card>
          <Card title="Buttons">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setOpen(true)}>Open dialog</Button><Button variant="neutral" onClick={() => toast('Changes saved')}>Show message</Button><Button variant="danger">Delete</Button><Button busy>Saving</Button><Button disabled>Disabled</Button><IconButton icon={Bell} label="Notifications" badge={2} />
            </div>
          </Card>
          <Card title="Form fields">
            <div className="grid gap-4 sm:grid-cols-2"><TextField label="Name" placeholder="Asha Nair" /><TextField label="Web address" defaultValue="st-marys" suffix=".example.com" hint="This address is available" /><TextField label="Email" defaultValue="asha@" error="Enter a valid email address" /><SelectField label="Role" options={[{ value: 't', label: 'Trainer' }, { value: 'a', label: 'Admin' }]} /></div>
          </Card>
          <Card title="Messages"><div className="grid gap-2"><Notice tone="success">Password saved.</Notice><Notice tone="info">Your trial ends in 5 days.</Notice><Notice tone="error">Wrong email or password.</Notice></div></Card>
          <Card title="Empty state"><EmptyState icon={GraduationCap} title="No students yet" action={<Button>Import students</Button>}>Import a spreadsheet to add everyone at once.</EmptyState></Card>
          <Card title="Colours">
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">{COLOURS.map((c) => <li key={c} className="text-xs"><span className="mb-1.5 block h-12 rounded-xl border border-ink/10" style={{ background: `var(--${c})` }} />{c}</li>)}</ul>
          </Card>
        </div>
        <div className="frosted self-start rounded-card p-5">
          <div className="mb-4 flex items-center justify-between"><h2 className="text-card font-medium">Live Feed</h2><IconButton icon={RefreshCw} label="Refresh feed" /></div>
          <ol className="grid gap-3">
            <TimelineItem icon={Flag} date="Tu. 25.03" time="1:20 pm"><p className="font-medium">Session started</p><p className="text-[12.5px] text-muted">Web Dev Batch A · Ravi Kumar</p><div className="mt-3 flex items-center justify-between"><StatusPill status="live" label="Live" /><AvatarStack label="Eleven students" names={Array.from({ length: 11 }, (_, i) => `Student ${i}`)} /></div></TimelineItem>
            <TimelineItem icon={UserCheck} date="Tu. 25.03" time="1:23 pm"><div className="flex items-center gap-2.5"><Avatar name="Asha Nair" /><div><p className="font-medium">Asha Nair</p><p className="text-[12.5px] text-muted">Python Basics</p></div></div><div className="mt-3 flex gap-1.5"><StatusPill status="present" label="Present" /><Pill>13:23:39</Pill><Pill>QR</Pill></div></TimelineItem>
            <TimelineItem icon={ShieldX} date="Tu. 25.03" time="1:26 pm"><div className="flex items-center gap-2.5"><Avatar name="Vivek Sharma" /><div><p className="font-medium">Vivek Sharma</p><p className="text-[12.5px] text-muted">Late scan rejected</p></div></div><div className="mt-3"><StatusPill status="late" label="Late" /></div></TimelineItem>
          </ol>
        </div>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Dialog" closeLabel="Close"><p className="mb-4">Dialogs keep keyboard focus inside and close with Escape.</p><Button full onClick={() => setOpen(false)}>Done</Button></Modal>
    </main>
  );
}
