import { CalendarPlus, ClipboardList, Flag, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCan, useDb, useRun, useUser } from '@/data/store';
import { countBy, EMPTY_SELECTION, metrics, monthlyFlow, select } from '@/domain/analytics';
import { formatDate, shiftDate, todayISO } from '@/domain/dates';
import { auditScore, buildTasks, deptName, isFindingOpen, repeatGroups, userName } from '@/domain/selectors';
import { Badge, Empty, label, PageHeader, Panel, StatusBadge } from '@/ui/base';
import { BarsChart, FlowChart } from '@/ui/charts';
import { useForm } from '@/ui/form';
import { ActivityList } from '@/ui/History';
import { actionForm } from '../capa/actionForm';
import { departmentOptions } from '../common';
import { findingForm } from '../findings/findingForm';
import { SeverityMatrix } from '../findings/FindingPages';
import { templateForm } from '../programs/ProgramPages';
import { auditForm } from '../schedule/auditForm';

const PERIODS = [
  { value: '', label: 'All dates' },
  { value: '90', label: 'Last 90 days + upcoming' },
  { value: '180', label: 'Last 180 days + upcoming' },
];

export function Dashboard() {
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const canSchedule = useCan('audit.schedule');
  const canTemplate = useCan('template.write');
  const canFinding = useCan('finding.write');
  const canAction = useCan('action.write');
  const [department, setDepartment] = useState('');
  const [period, setPeriod] = useState('');
  const today = todayISO();
  const from = period ? shiftDate(today, -Number(period)) : '';
  const selection = select(db, { ...EMPTY_SELECTION, department, from });
  const m = metrics(selection, today);
  const openFindings = selection.findings.filter(isFindingOpen);
  const order = { overdue: 0, reopened: 1, approval: 2, upcoming: 3 };
  const queue = buildTasks(db, user, today).sort((a, b) => Number(b.mine) - Number(a.mine) || order[a.kind] - order[b.kind] || a.date.localeCompare(b.date));
  const upcoming = selection.audits.filter((a) => a.status === 'scheduled' && a.plannedDate >= today).sort((a, b) => a.plannedDate.localeCompare(b.plannedDate));
  const below = selection.audits.filter((a) => {
    const s = auditScore(a)?.percent;
    return a.status === 'approved' && s != null && s < a.snapshot!.scoring.passMark;
  });
  const repeats = repeatGroups(selection.findings);
  const notices = db.templates.filter((t) => t.status === 'draft' && !t.archived);
  const query = (extra: Record<string, string>) => `?${new URLSearchParams({ ...(department ? { department } : {}), ...(from ? { from } : {}), ...extra })}`;

  const kpis: { label: string; value: string | number; note: string; to: string; alert?: boolean }[] = [
    { label: 'Audits scheduled', value: m.scheduled, note: `${m.auditTotal} audits in selection`, to: `/audits${query({ status: 'scheduled' })}` },
    { label: 'Completion', value: m.completion === null ? '—' : `${m.completion}%`, note: `${m.approved} of ${m.auditTotal} approved`, to: `/audits${query({ status: 'approved' })}` },
    { label: 'Open findings', value: openFindings.length, note: `${m.findings} raised in selection`, to: `/findings${query({ state: 'open' })}` },
    { label: 'Overdue actions', value: m.overdueActions, note: `${m.openActions} actions open`, to: '/actions?state=overdue', alert: m.overdueActions > 0 },
    { label: 'Verified closures', value: m.verified, note: m.averageTurnaround === null ? 'No closures yet' : `${m.averageTurnaround} days on average`, to: '/actions?status=verified_closed' },
    { label: 'Repeat issues', value: m.repeats, note: `Findings in ${repeats.length} repeat group(s)`, to: '/findings?state=repeat', alert: m.repeats > 0 },
  ];

  return (
    <>
      <PageHeader
        title="Audit workbench"
        meta={<span>{formatDate(today, db.settings)} · signed in as {user.name}</span>}
        actions={
          <>
            <select aria-label="Dashboard department" className="input w-44" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">All departments</option>
              {departmentOptions(db).map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
            <select aria-label="Dashboard period" className="input w-48" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIODS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Quick actions">
        {canTemplate && (
          <button type="button" className="btn" onClick={() => open(templateForm(db, run, (id) => navigate(`/templates/${id}`)))}>
            <ClipboardList size={14} /> New checklist
          </button>
        )}
        {canSchedule && (
          <button type="button" className="btn btn-primary" onClick={() => open(auditForm(db, run, { done: (id) => navigate(`/audits/${id}`) }))}>
            <CalendarPlus size={14} /> Schedule audit
          </button>
        )}
        {canFinding && (
          <button type="button" className="btn" onClick={() => open(findingForm(db, run, { done: (id) => navigate(`/findings/${id}`) }))}>
            <Flag size={14} /> Raise finding
          </button>
        )}
        {canAction && (
          <button type="button" className="btn" onClick={() => open(actionForm(db, run, { done: (id) => navigate(`/actions/${id}`) }))}>
            <Wrench size={14} /> Assign action
          </button>
        )}
      </div>

      <div className="panel mb-3 grid grid-cols-2 overflow-hidden md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Link key={k.label} to={k.to} className="border-b border-r border-line px-3 py-2 hover:bg-sunken">
            <p className="text-xs text-muted">{k.label}</p>
            <p className={`text-2xl font-semibold tabular-nums ${k.alert ? 'text-bad' : ''}`}>{k.value}</p>
            <p className="truncate text-xs text-muted">{k.note}</p>
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title={`Work queue (${queue.length})`} flush actions={<Link className="btn btn-sm" to="/queue">Open queue</Link>}>
          {queue.length === 0 && <Empty title="Nothing waiting" />}
          <ul className="max-h-[24rem] divide-y divide-line overflow-auto">
            {queue.map((t) => (
              <li key={t.id}>
                <Link to={t.path} className={`flex gap-2 border-l-4 px-3 py-2 hover:bg-sunken ${t.kind === 'overdue' || t.kind === 'reopened' ? 'border-bad' : t.kind === 'approval' ? 'border-amber' : 'border-line'}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{t.title}</span>
                    <span className="block truncate text-xs text-muted">{t.detail}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs">
                    {formatDate(t.date, db.settings)}
                    {t.mine && (
                      <span className="block">
                        <Badge tone="amber">Yours</Badge>
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Finding severity matrix (open)" actions={<Link className="btn btn-sm" to="/findings/matrix">Full matrix</Link>}>
          {openFindings.length ? <SeverityMatrix findings={openFindings} db={db} /> : <Empty title="No open findings" />}
        </Panel>
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        <Panel title="Findings by category">
          <BarsChart label="Findings by category" data={countBy(selection.findings, (f) => f.category)} onSelect={(c) => navigate(`/findings${query({ category: c })}`)} />
        </Panel>
        <Panel title="Raised and verified by month">
          <FlowChart data={monthlyFlow(selection)} />
        </Panel>
        <Panel title="Audits by stage">
          <BarsChart
            label="Audits by stage"
            data={countBy(selection.audits, (a) => label(a.status))}
            onSelect={(name) => navigate(`/audits${query({ status: name.toLowerCase().replaceAll(' ', '_') })}`)}
          />
        </Panel>
        <Panel title="Upcoming audits" flush actions={<Link className="btn btn-sm" to="/audits/calendar">Calendar</Link>}>
          {upcoming.length === 0 && <Empty title="No upcoming audits" />}
          <ul className="divide-y divide-line">
            {upcoming.slice(0, 5).map((a) => (
              <li key={a.id} className="flex justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <Link className="link" to={`/audits/${a.id}`}>
                    {a.ref}
                  </Link>
                  <span className="block truncate text-xs text-muted">
                    {deptName(db, a.departmentId)} · {userName(db, a.auditorId)}
                  </span>
                </span>
                <span className="shrink-0 text-xs">{formatDate(a.plannedDate, db.settings)}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Exceptions and notices" flush>
          <ul className="divide-y divide-line">
            {below.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Badge tone="bad">Below pass mark</Badge>
                <Link className="link" to={`/audits/${a.id}`}>
                  {a.ref}
                </Link>
                <span className="text-xs">{auditScore(a)?.percent}%</span>
              </li>
            ))}
            {repeats.slice(0, 4).map((g) => (
              <li key={g.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Badge tone="warn">Repeat</Badge>
                <Link className="link" to={`/findings?department=${g.departmentId}&category=${encodeURIComponent(g.category)}`}>
                  {deptName(db, g.departmentId)} · {g.category}
                </Link>
                <span className="text-xs">{g.findings.length}</span>
              </li>
            ))}
            {notices.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <StatusBadge status="draft" />
                <Link className="link" to={`/templates/${t.id}`}>
                  {t.ref} v{t.version} not yet submitted
                </Link>
              </li>
            ))}
            {!below.length && !repeats.length && !notices.length && <li className="p-3 text-muted">No exceptions in this selection.</li>}
          </ul>
        </Panel>
        <Panel title="Recent activity">
          <ActivityList limit={7} />
        </Panel>
      </div>
      {form}
    </>
  );
}
