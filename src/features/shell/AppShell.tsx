import clsx from 'clsx';
import {
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Flag,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useDb, useRun, useStore, useUser } from '@/data/store';
import { setTheme } from '@/domain/actions/admin';
import { formatDate, todayISO } from '@/domain/dates';
import { visibleNotifications } from '@/domain/selectors';
import { ROLE_LABELS, ROLES } from '@/domain/types';
import { Toasts } from '@/ui/overlay';
import { GlobalSearch } from './GlobalSearch';

interface Group {
  id: string;
  label: string;
  icon: LucideIcon;
  links: [string, string][];
}

const GROUPS: Group[] = [
  { id: 'programs', label: 'Programs & templates', icon: ClipboardList, links: [['/programs', 'Audit programs'], ['/templates', 'Checklist versions']] },
  { id: 'schedule', label: 'Schedule & execution', icon: CalendarDays, links: [['/audits', 'Audit schedule'], ['/audits/calendar', 'Calendar'], ['/execution', 'Checklist execution'], ['/execution/observations', 'Observations']] },
  { id: 'findings', label: 'Findings & actions', icon: Flag, links: [['/findings', 'Findings registry'], ['/findings/matrix', 'Severity matrix'], ['/actions', 'Corrective actions'], ['/actions/board', 'Action board']] },
  { id: 'review', label: 'Review & reports', icon: BarChart3, links: [['/queue', 'Review queue'], ['/reports', 'Audit reports'], ['/analytics', 'Reports centre']] },
];

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const closed = useStore((s) => s.ui.closedGroups);
  const setUi = useStore((s) => s.setUi);
  const { pathname } = useLocation();
  const item = (active: boolean) => clsx('flex items-center gap-2 rounded-md px-2.5 py-1.5', active ? 'bg-rail-active text-amber' : 'text-rail-ink hover:bg-rail-active');
  const top = (to: string, text: string, Icon: LucideIcon) => (
    <NavLink to={to} end={to === '/'} onClick={onNavigate} title={collapsed ? text : undefined} className={({ isActive }) => item(isActive)}>
      <Icon size={16} aria-hidden />
      <span className={collapsed ? 'sr-only' : ''}>{text}</span>
    </NavLink>
  );
  // The most specific link wins, so /audits/calendar does not also light up /audits.
  const all = GROUPS.flatMap((g) => g.links.map((l) => l[0]));
  const current = all.filter((to) => pathname === to || pathname.startsWith(`${to}/`)).sort((a, b) => b.length - a.length)[0];

  return (
    <div className="flex h-full flex-col bg-rail text-rail-ink">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-2 border-b border-rail-active px-3 py-3">
        <img src="/logo.png" alt="Legendary One" className="h-9 w-9 shrink-0 rounded object-contain" />
        <span className={clsx('leading-tight', collapsed && 'sr-only')}>
          <span className="block font-semibold">LEO AuditFlow</span>
          <span className="block text-[11px] text-rail-muted">Where Innovation Meets Excellence</span>
        </span>
      </Link>
      <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto p-2">
        {top('/', 'Dashboard', LayoutDashboard)}
        {GROUPS.map((g) => {
          const open = !closed.includes(g.id);
          const holds = g.links.some((l) => l[0] === current);
          if (collapsed)
            return (
              <Link key={g.id} to={g.links[0]![0]} title={g.label} onClick={onNavigate} className={item(holds)}>
                <g.icon size={16} aria-hidden />
                <span className="sr-only">{g.label}</span>
              </Link>
            );
          return (
            <div key={g.id}>
              <button
                type="button"
                aria-expanded={open}
                className={clsx('flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-rail-active', holds && 'text-amber')}
                onClick={() => setUi({ closedGroups: open ? [...closed, g.id] : closed.filter((x) => x !== g.id) })}
              >
                <g.icon size={16} aria-hidden />
                <span className="flex-1">{g.label}</span>
                <ChevronDown size={14} className={clsx('transition-transform', !open && '-rotate-90')} aria-hidden />
              </button>
              {open && (
                <ul className="ml-[1.15rem] border-l border-rail-active pl-2">
                  {g.links.map(([to, text]) => (
                    <li key={to}>
                      <Link to={to} onClick={onNavigate} aria-current={to === current ? 'page' : undefined} className={clsx(item(to === current), 'text-[13px]')}>
                        {text}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {top('/settings', 'Settings', Settings)}
      </nav>
      <p className={clsx('border-t border-rail-active px-3 py-2 text-[11px] text-rail-muted', collapsed && 'sr-only')}>
        <a href="https://www.legendaryone.in" target="_blank" rel="noreferrer" className="hover:text-rail-ink">
          Powered by Legendary One
        </a>
        <span className="block">Demo · data stays in this browser</span>
      </p>
    </div>
  );
}

/** Button with a panel that closes on outside click, Escape or navigation. */
function Popover({ label, button, children }: { label: string; button: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className="btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && <div className="fixed inset-x-2 top-14 z-40 rounded-lg border border-line bg-panel shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1 sm:w-80">{children}</div>}
    </div>
  );
}

function Notifications() {
  const db = useDb();
  const user = useUser();
  const read = useStore((s) => s.ui.readTasks);
  const setUi = useStore((s) => s.setUi);
  const tasks = visibleNotifications(db, user, todayISO());
  const unread = tasks.filter((t) => !read.includes(t.id));
  return (
    <Popover
      label={`Notifications, ${unread.length} unread`}
      button={
        <>
          <Bell size={15} />
          {unread.length > 0 && <span className="rounded-full bg-amber px-1.5 text-[11px] font-semibold text-[#1f1f22]">{unread.length}</span>}
        </>
      }
    >
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <p className="font-semibold">Your reminders</p>
        <button type="button" className="link text-xs" disabled={!unread.length} onClick={() => setUi({ readTasks: tasks.map((t) => t.id) })}>
          Mark all read
        </button>
      </div>
      <ul className="max-h-80 divide-y divide-line overflow-auto">
        {tasks.length === 0 && <li className="p-3 text-muted">Nothing needs your role right now.</li>}
        {tasks.map((t) => (
          <li key={t.id}>
            <Link to={t.path} onClick={() => setUi({ readTasks: [...new Set([...read, t.id])] })} className={clsx('block px-3 py-2 hover:bg-sunken', read.includes(t.id) && 'opacity-60')}>
              <span className="block font-medium">{t.title}</span>
              <span className="block truncate text-xs text-muted">
                {formatDate(t.date, db.settings)} · {t.detail}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/queue" className="link block border-t border-line px-3 py-2 text-xs">
        Open the full review queue
      </Link>
    </Popover>
  );
}

function ProfileMenu() {
  const db = useDb();
  const user = useUser();
  const switchUser = useStore((s) => s.switchUser);
  const toast = useStore((s) => s.toast);
  const active = db.users.filter((u) => u.active && !u.archived).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
  return (
    <Popover
      label={`Profile: ${user.name}, ${ROLE_LABELS[user.role]}`}
      button={
        <>
          <UserRound size={15} />
          <span className="hidden text-left leading-tight md:block">
            <span className="block text-xs">{user.name}</span>
            <span className="block text-[10px] text-muted">{ROLE_LABELS[user.role]}</span>
          </span>
        </>
      }
    >
      <div className="border-b border-line px-3 py-2">
        <p className="font-semibold">{user.name}</p>
        <p className="text-xs text-muted">{user.email}</p>
      </div>
      <label className="block px-3 py-2">
        <span className="mb-1 block text-xs font-medium">Switch demo role</span>
        <select
          className="input"
          value={user.id}
          onChange={(e) => {
            switchUser(e.target.value);
            const next = db.users.find((u) => u.id === e.target.value);
            if (next) toast('info', `Now viewing as ${next.name} (${ROLE_LABELS[next.role]}).`);
          }}
        >
          {active.map((u) => (
            <option key={u.id} value={u.id}>
              {ROLE_LABELS[u.role]} — {u.name}
            </option>
          ))}
        </select>
      </label>
      <p className="px-3 pb-2 text-xs text-muted">Simulated permissions for demonstration. No sign-in, password or real security.</p>
      <div className="flex gap-3 border-t border-line px-3 py-2 text-xs">
        <Link className="link" to="/settings/permissions">
          Permission matrix
        </Link>
        <Link className="link" to="/settings/preferences">
          Preferences
        </Link>
      </div>
    </Popover>
  );
}

export function AppShell() {
  const theme = useDb().settings.theme;
  const collapsed = useStore((s) => s.ui.sidebarCollapsed);
  const setUi = useStore((s) => s.setUi);
  const problem = useStore((s) => s.problem);
  const run = useRun();
  const [drawer, setDrawer] = useState(false);
  const { pathname } = useLocation();
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const dark = theme === 'dark' || (theme === 'system' && media.matches);

  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, media]);

  useEffect(() => {
    setDrawer(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="min-h-screen lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-amber focus:px-3 focus:py-1 focus:text-[#1f1f22]">
        Skip to content
      </a>
      <aside className={clsx('no-print sticky top-0 hidden h-screen shrink-0 lg:block', collapsed ? 'w-14' : 'w-60')}>
        <Sidebar collapsed={collapsed} onNavigate={() => undefined} />
      </aside>
      {drawer && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation" onKeyDown={(e) => e.key === 'Escape' && setDrawer(false)}>
          <button type="button" className="absolute inset-0 bg-black/50" aria-label="Close navigation" onClick={() => setDrawer(false)} />
          <div className="relative h-full w-64 max-w-[85vw]">
            <Sidebar collapsed={false} onNavigate={() => setDrawer(false)} />
            <button type="button" autoFocus className="absolute right-2 top-3 rounded p-1 text-rail-ink" aria-label="Close navigation" onClick={() => setDrawer(false)}>
              <X size={16} />
            </button>
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-panel px-3 py-2">
          <button type="button" className="btn lg:hidden" aria-label="Open navigation" onClick={() => setDrawer(true)}>
            <Menu size={15} />
          </button>
          <button type="button" className="btn hidden lg:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setUi({ sidebarCollapsed: !collapsed })}>
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
          <GlobalSearch />
          <span className="ml-auto" />
          <button type="button" className="btn" aria-label={dark ? 'Use light appearance' : 'Use dark appearance'} title="Appearance" onClick={() => run((ctx) => setTheme(ctx, dark ? 'light' : 'dark'))}>
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <Notifications />
          <ProfileMenu />
        </header>
        {problem && (
          <p role="alert" className="no-print border-b border-bad/40 bg-bad/10 px-4 py-2 text-bad">
            {problem}{' '}
            <Link className="underline" to="/settings/data">
              Open data settings
            </Link>
          </p>
        )}
        <main id="main" className="min-w-0 flex-1 p-3 sm:p-4">
          <Outlet />
        </main>
      </div>
      <Toasts />
    </div>
  );
}
