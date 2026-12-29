import clsx from 'clsx';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, FileUp, List, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCan, useDb, useRun } from '@/data/store';
import { findConflicts } from '@/domain/actions/audits';
import { formatDate, todayISO } from '@/domain/dates';
import { auditScore, deptName, isAuditOverdue, userName } from '@/domain/selectors';
import type { Audit } from '@/domain/types';
import { Badge, label, PageHeader, Panel, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm } from '@/ui/form';
import { statusFilter, useRecordActions, userOptions, viewFilter } from '../common';
import { ImportWizard } from '../settings/ImportWizard';
import { auditForm } from './auditForm';

export const AUDIT_STATUSES = ['scheduled', 'in_progress', 'submitted', 'returned', 'approved', 'cancelled'] as const;

function ViewSwitch({ active }: { active: 'list' | 'calendar' }) {
  return (
    <span className="inline-flex gap-1">
      <Link className={clsx('btn btn-sm', active === 'list' && 'border-amber')} aria-current={active === 'list' ? 'page' : undefined} to="/audits">
        <List size={13} /> List
      </Link>
      <Link className={clsx('btn btn-sm', active === 'calendar' && 'border-amber')} aria-current={active === 'calendar' ? 'page' : undefined} to="/audits/calendar">
        <CalendarDays size={13} /> Calendar
      </Link>
    </span>
  );
}

export function AuditsPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archive, archiveButton, dialog, canArchive } = useRecordActions();
  const canSchedule = useCan('audit.schedule');
  const canImport = useCan('data.import');
  const [importing, setImporting] = useState(false);
  const today = todayISO();
  const template = (a: Audit) => {
    const t = db.templates.find((x) => x.id === a.templateId);
    return t ? `${t.ref} v${t.version}` : '—';
  };

  const columns: Column<Audit>[] = [
    { key: 'ref', header: 'Reference', value: (a) => a.ref, render: (a) => <Link className="link" to={`/audits/${a.id}`}>{a.ref}</Link> },
    { key: 'title', header: 'Audit', value: (a) => a.title, wide: true },
    { key: 'dept', header: 'Site / department', value: (a) => deptName(db, a.departmentId) },
    { key: 'template', header: 'Template', value: template },
    { key: 'auditor', header: 'Auditor', value: (a) => userName(db, a.auditorId) },
    { key: 'planned', header: 'Planned date', value: (a) => a.plannedDate, render: (a) => formatDate(a.plannedDate, db.settings) },
    {
      key: 'due',
      header: 'Due date',
      value: (a) => a.dueDate,
      render: (a) => (
        <>
          {formatDate(a.dueDate, db.settings)} {isAuditOverdue(a, today) && <Badge tone="bad">Overdue</Badge>}
        </>
      ),
    },
    { key: 'scope', header: 'Scope note', value: (a) => a.scopeNote, wide: true, defaultHidden: true },
    { key: 'status', header: 'Status', value: (a) => label(a.status), render: (a) => <StatusBadge status={a.status} /> },
    { key: 'updated', header: 'Last updated', value: (a) => a.updatedAt.slice(0, 10), render: (a) => formatDate(a.updatedAt, db.settings), defaultHidden: true },
  ];

  return (
    <>
      <PageHeader
        title="Audit schedule"
        crumbs={[{ label: 'Schedule & execution' }, { label: 'Schedule' }]}
        actions={
          <>
            <ViewSwitch active="list" />
            {canSchedule && canImport && (
              <button type="button" className="btn btn-sm" onClick={() => setImporting(true)}>
                <FileUp size={13} /> Import
              </button>
            )}
            {canSchedule && (
              <button type="button" className="btn btn-primary" onClick={() => open(auditForm(db, run, { done: (id) => navigate(`/audits/${id}`) }))}>
                <Plus size={14} /> Schedule audit
              </button>
            )}
          </>
        }
      />
      <DataTable
        id="audits"
        title="Audits"
        rows={db.audits}
        rowId={(a) => a.id}
        columns={columns}
        defaultSort={{ key: 'planned', dir: 'desc' }}
        date={{ label: 'Planned', value: (a) => a.plannedDate }}
        filters={[
          statusFilter<Audit>(AUDIT_STATUSES, label),
          { key: 'department', label: 'Department', options: db.departments.map((d) => ({ value: d.id, label: d.name })), match: (a, v) => a.departmentId === v },
          { key: 'auditor', label: 'Auditor', options: userOptions(db, ['auditor', 'audit_manager']), match: (a, v) => a.auditorId === v },
          { key: 'due', label: 'Due', options: [{ value: 'overdue', label: 'Overdue' }], match: (a) => isAuditOverdue(a, today) },
          viewFilter<Audit>(),
        ]}
        bulk={canArchive ? [{ label: 'Archive selected', run: (r) => archive('audit', r.map((a) => a.id), true) }] : undefined}
        actions={(a) => (
          <span className="inline-flex gap-1">
            <Link className="btn btn-sm" to={`/audits/${a.id}`}>
              View
            </Link>
            {canSchedule && a.status === 'scheduled' && (
              <button type="button" className="btn btn-sm" aria-label={`Edit ${a.ref}`} onClick={() => open(auditForm(db, run, { audit: a }))}>
                <Pencil size={13} />
              </button>
            )}
            {canSchedule && (
              <button type="button" className="btn btn-sm" aria-label={`Duplicate ${a.ref}`} title="Duplicate" onClick={() => open(auditForm(db, run, { audit: a, copy: true, done: (id) => navigate(`/audits/${id}`) }))}>
                <Copy size={13} />
              </button>
            )}
            {archiveButton('audit', a)}
          </span>
        )}
      />
      {importing && <ImportWizard target="audits" onClose={() => setImporting(false)} />}
      {form}
      {dialog}
    </>
  );
}

export function AuditCalendarPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const canSchedule = useCan('audit.schedule');
  const today = todayISO();
  const [month, setMonth] = useState(() => startOfMonth(parseISO(today)));
  const [auditor, setAuditor] = useState('');
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const audits = db.audits.filter((a) => !a.archived && a.status !== 'cancelled' && (!auditor || a.auditorId === auditor));
  const on = (day: string) => audits.filter((a) => a.plannedDate === day);
  const monthKey = format(month, 'yyyy-MM');
  const agenda = audits.filter((a) => a.plannedDate.startsWith(monthKey)).sort((a, b) => a.plannedDate.localeCompare(b.plannedDate));
  const conflicted = (a: Audit) => findConflicts(db, a, a.id).some((c) => c.field !== 'plannedDate');
  const schedule = (date: string) => open(auditForm(db, run, { plannedDate: date, done: (id) => navigate(`/audits/${id}`) }));

  return (
    <>
      <PageHeader title="Audit calendar" crumbs={[{ label: 'Schedule', to: '/audits' }, { label: 'Calendar' }]} actions={<ViewSwitch active="calendar" />} />
      <Panel
        title={
          <span className="flex items-center gap-2">
            <button type="button" className="btn btn-sm" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
              <ChevronLeft size={14} />
            </button>
            <span className="min-w-[8.5rem] text-center">{format(month, 'MMMM yyyy')}</span>
            <button type="button" className="btn btn-sm" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
              <ChevronRight size={14} />
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setMonth(startOfMonth(parseISO(today)))}>
              Today
            </button>
          </span>
        }
        actions={
          <select aria-label="Filter by auditor" className="input w-48" value={auditor} onChange={(e) => setAuditor(e.target.value)}>
            <option value="">All auditors</option>
            {userOptions(db, ['auditor', 'audit_manager']).map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        }
        flush
      >
        <div className="hidden grid-cols-7 md:grid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="th border-b border-line bg-sunken">
              {d}
            </div>
          ))}
          {days.map((d) => {
            const iso = format(d, 'yyyy-MM-dd');
            const working = db.settings.schedule.workingDays.includes(d.getDay());
            return (
              <div key={iso} className={clsx('min-h-[6.5rem] border-b border-r border-line p-1', !working && 'bg-sunken/60', !iso.startsWith(monthKey) && 'opacity-45')}>
                <div className="flex items-center justify-between">
                  <span className={clsx('text-xs', iso === today && 'rounded bg-amber px-1.5 font-semibold text-[#1f1f22]')}>{format(d, 'd')}</span>
                  {canSchedule && working && iso >= today && (
                    <button type="button" className="rounded p-0.5 text-muted hover:bg-sunken" aria-label={`Schedule audit on ${iso}`} onClick={() => schedule(iso)}>
                      <Plus size={13} />
                    </button>
                  )}
                </div>
                {on(iso).map((a) => (
                  <Link key={a.id} to={`/audits/${a.id}`} title={`${a.title} · ${userName(db, a.auditorId)}`} className={clsx('mt-1 block rounded border-l-2 bg-sunken px-1 py-0.5 text-xs hover:brightness-95', conflicted(a) ? 'border-bad' : 'border-amber')}>
                    <span className="font-medium">{a.ref}</span> {deptName(db, a.departmentId)}
                    {conflicted(a) && <span className="text-bad"> · conflict</span>}
                  </Link>
                ))}
              </div>
            );
          })}
        </div>
        {/* Agenda list replaces the grid on narrow screens. */}
        <ul className="divide-y divide-line md:hidden">
          {agenda.length === 0 && <li className="p-3 text-muted">No audits this month.</li>}
          {agenda.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 p-3">
              <div>
                <Link className="link" to={`/audits/${a.id}`}>
                  {a.ref} {a.title}
                </Link>
                <p className="text-xs text-muted">
                  {formatDate(a.plannedDate, db.settings)} · {userName(db, a.auditorId)} {conflicted(a) && '· conflict'}
                </p>
              </div>
              <StatusBadge status={a.status} />
            </li>
          ))}
        </ul>
      </Panel>
      <p className="mt-2 text-xs text-muted">
        {agenda.length} audit(s) planned this month. Shaded days are non-working. Working hours {db.settings.schedule.startTime}–{db.settings.schedule.endTime}. Cancelled audits are not shown. Average score of approved audits this month:{' '}
        {(() => {
          const scores = agenda.filter((a) => a.status === 'approved').map((a) => auditScore(a)?.percent).filter((n): n is number => n != null);
          return scores.length ? `${(scores.reduce((x, y) => x + y, 0) / scores.length).toFixed(1)}%` : 'none yet';
        })()}
        .
      </p>
      {form}
    </>
  );
}
