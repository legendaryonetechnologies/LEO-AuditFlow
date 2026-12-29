import { ArrowDown, ArrowUp, Printer } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDb } from '@/data/store';
import { actionTurnaround, countBy, EMPTY_SELECTION, GROUPINGS, groupRows, metrics, monthlyFlow, select, type Grouping, type Selection } from '@/domain/analytics';
import { formatDate, todayISO } from '@/domain/dates';
import { auditScore, deptName, findingRef, isActionOverdue, programName, userName } from '@/domain/selectors';
import { Empty, label, PageHeader, Panel, Tabs } from '@/ui/base';
import { BarsChart, FlowChart, ScoreTrend } from '@/ui/charts';
import { ExportButtons } from '@/ui/ExportButtons';
import { departmentOptions, toOptions } from '../common';

interface Row {
  id: string;
  path?: string;
  cells: (string | number)[];
}

/** Sortable table whose rows, totals and exports all come from the same array. */
function ReportTable({ title, headers, rows, scope, totals }: { title: string; headers: string[]; rows: Row[]; scope: string; totals?: number[] }) {
  const [sort, setSort] = useState<{ i: number; dir: 1 | -1 } | null>(null);
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = a.cells[sort.i] ?? '';
        const y = b.cells[sort.i] ?? '';
        return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }));
      })
    : rows;
  const totalRow = totals ? headers.map((_, i) => (i === 0 ? 'Total' : totals.includes(i) ? rows.reduce((n, r) => n + Number(r.cells[i] || 0), 0) : '')) : null;
  return (
    <Panel title={`${title} (${rows.length})`} flush actions={<ExportButtons sheet={() => ({ title, scope, headers, rows: [...sorted.map((r) => r.cells), ...(totalRow && rows.length ? [totalRow] : [])] })} />}>
      {rows.length === 0 ? (
        <Empty title="No records in this selection" />
      ) : (
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-sunken">
              <tr>
                {headers.map((h, i) => (
                  <th key={h} className="th" aria-sort={sort?.i === i ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap" onClick={() => setSort({ i, dir: sort?.i === i && sort.dir === 1 ? -1 : 1 })}>
                      {h}
                      {sort?.i === i && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  {r.cells.map((c, i) => (
                    <td key={i} className="td">
                      {i === 0 && r.path ? (
                        <Link className="link" to={r.path}>
                          {c}
                        </Link>
                      ) : c === '' ? (
                        '—'
                      ) : (
                        c
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {totalRow && (
              <tfoot>
                <tr className="border-t-2 border-line font-semibold">
                  {totalRow.map((c, i) => (
                    <td key={i} className="td">
                      {c}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </Panel>
  );
}

const Filter = ({ title, children }: { title: string; children: ReactNode }) => (
  <label className="min-w-[8.5rem] flex-1">
    <span className="block text-[11px] text-muted">{title}</span>
    {children}
  </label>
);

export function AnalyticsPage() {
  const db = useDb();
  const navigate = useNavigate();
  const today = todayISO();
  const [s, setS] = useState<Selection>(EMPTY_SELECTION);
  const [grouping, setGrouping] = useState<Grouping>('department');
  const set = (patch: Partial<Selection>) => setS({ ...s, ...patch });
  const badRange = !!s.from && !!s.to && s.to < s.from;
  const sel = select(db, s);
  const m = metrics(sel, today);
  const date = (d: string | null) => formatDate(d, db.settings);
  const scope = [
    s.from || s.to ? `Audits planned ${s.from ? date(s.from) : 'start'} to ${s.to ? date(s.to) : 'end'}` : 'All planned dates',
    s.department && `department ${deptName(db, s.department)}`,
    s.program && `program ${programName(db, s.program)}`,
    s.category && `category ${s.category}`,
    s.search && `search "${s.search}"`,
  ]
    .filter(Boolean)
    .join('; ');

  const trend = sel.audits
    .filter((a) => a.status === 'approved' && auditScore(a)?.percent != null)
    .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate))
    .map((a) => ({ name: a.ref, date: date(a.plannedDate), score: auditScore(a)!.percent! }));

  const stats: [string, string | number][] = [
    ['Audits', m.auditTotal],
    ['Completion', m.completion === null ? '—' : `${m.completion}%`],
    ['Average approved score', m.averageScore === null ? '—' : `${m.averageScore}%`],
    ['Findings', m.findings],
    ['Open actions', m.openActions],
    ['Overdue actions', m.overdueActions],
    ['Verified closures', m.verified],
    ['Avg. days to verify', m.averageTurnaround ?? '—'],
    ['Repeat findings', m.repeats],
  ];

  const workload = db.users
    .map((u) => ({
      id: u.id,
      cells: [
        u.name,
        sel.audits.filter((a) => a.auditorId === u.id && a.status !== 'cancelled').length,
        sel.audits.filter((a) => a.auditorId === u.id && ['scheduled', 'in_progress', 'returned'].includes(a.status)).length,
        sel.actions.filter((a) => a.ownerId === u.id && a.status !== 'verified_closed').length,
        sel.actions.filter((a) => a.ownerId === u.id && isActionOverdue(a, today)).length,
        sel.actions.filter((a) => a.verifierId === u.id && a.status === 'pending_verification').length,
      ],
    }))
    .filter((r) => r.cells.slice(1).some((n) => Number(n) > 0));

  return (
    <>
      <PageHeader
        title="Reports centre"
        crumbs={[{ label: 'Review & reports' }, { label: 'Analytics' }]}
        meta={<span>{scope}</span>}
        actions={
          <button type="button" className="btn btn-sm" onClick={() => window.print()}>
            <Printer size={13} /> Print view
          </button>
        }
      />
      <div className="panel no-print mb-3 flex flex-wrap items-end gap-2 p-2">
        <Filter title="Planned from">
          <input type="date" className="input" value={s.from} onChange={(e) => set({ from: e.target.value })} />
        </Filter>
        <Filter title="Planned to">
          <input type="date" className="input" aria-invalid={badRange} value={s.to} onChange={(e) => set({ to: e.target.value })} />
        </Filter>
        {(
          [
            ['department', 'Department', departmentOptions(db)],
            ['program', 'Program', db.programs.map((p) => ({ value: p.id, label: p.name }))],
            ['category', 'Category', toOptions(db.settings.categories)],
          ] as const
        ).map(([key, title, options]) => (
          <Filter key={key} title={title}>
            <select className="input" value={s[key]} onChange={(e) => set({ [key]: e.target.value })}>
              <option value="">All</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Filter>
        ))}
        <Filter title="Search audits">
          <input className="input" value={s.search} placeholder="Reference, title, auditor…" onChange={(e) => set({ search: e.target.value })} />
        </Filter>
        <Filter title="Group summary by">
          <select className="input" value={grouping} onChange={(e) => setGrouping(e.target.value as Grouping)}>
            {GROUPINGS.map((g) => (
              <option key={g} value={g}>
                {label(g)}
              </option>
            ))}
          </select>
        </Filter>
        <button type="button" className="btn btn-sm" onClick={() => setS(EMPTY_SELECTION)}>
          Reset
        </button>
      </div>
      {badRange && (
        <p role="alert" className="mb-3 rounded-md bg-bad/10 px-3 py-2 text-bad">
          The end date is before the start date.
        </p>
      )}

      <dl className="panel mb-3 grid grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9">
        {stats.map(([k, v]) => (
          <div key={k} className="border-b border-r border-line px-3 py-2">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="text-lg font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mb-3 grid items-start gap-3 lg:grid-cols-2">
        <Panel title="Score trend (approved audits)">
          <ScoreTrend data={trend} />
        </Panel>
        <Panel title="Findings raised and actions verified">
          <FlowChart data={monthlyFlow(sel)} />
        </Panel>
        <Panel title="Findings by category">
          <BarsChart label="Findings by category" data={countBy(sel.findings, (f) => f.category)} onSelect={(c) => set({ category: c })} />
        </Panel>
        <Panel title="Action status breakdown">
          <BarsChart label="Actions by status" data={countBy(sel.actions, (a) => label(a.status))} onSelect={(n) => navigate(`/actions?status=${n.toLowerCase().replaceAll(' ', '_')}`)} />
        </Panel>
      </div>

      <Tabs
        tabs={[
          {
            id: 'summary',
            label: 'Summary',
            content: (
              <ReportTable
                title={`Summary by ${grouping}`}
                scope={scope}
                headers={[label(grouping), 'Audits', 'Approved', 'Avg score %', 'Findings', 'Open actions', 'Overdue', 'Verified', 'Avg days to verify']}
                totals={[1, 2, 4, 5, 6, 7]}
                rows={groupRows(db, sel, grouping, today).map((g) => ({ id: g.key, cells: [g.name, g.audits, g.approved, g.score ?? '', g.findings, g.openActions, g.overdue, g.verified, g.turnaround ?? ''] }))}
              />
            ),
          },
          {
            id: 'audits',
            label: 'Audits',
            content: (
              <ReportTable
                title="Audit register report"
                scope={scope}
                headers={['Audit', 'Title', 'Department', 'Auditor', 'Planned', 'Status', 'Score %', 'Findings']}
                totals={[7]}
                rows={sel.audits.map((a) => ({
                  id: a.id,
                  path: `/audits/${a.id}`,
                  cells: [a.ref, a.title, deptName(db, a.departmentId), userName(db, a.auditorId), a.plannedDate, label(a.status), auditScore(a)?.percent ?? '', sel.findings.filter((f) => f.auditId === a.id).length],
                }))}
              />
            ),
          },
          {
            id: 'findings',
            label: 'Findings',
            content: (
              <ReportTable
                title="Findings report"
                scope={scope}
                headers={['Finding', 'Category', 'Severity', 'Department', 'Owner', 'Target', 'Status', 'Repeat']}
                rows={sel.findings.map((f) => ({
                  id: f.id,
                  path: `/findings/${f.id}`,
                  cells: [f.ref, f.category, f.severity, deptName(db, f.departmentId), userName(db, f.ownerId), f.targetDate, label(f.status), sel.repeats.has(f.id) ? 'Yes' : 'No'],
                }))}
              />
            ),
          },
          {
            id: 'actions',
            label: 'Closure analysis',
            content: (
              <ReportTable
                title="Corrective action closure report"
                scope={scope}
                headers={['Action', 'Finding', 'Owner', 'Due', 'Status', 'Overdue', 'Days to verify']}
                rows={sel.actions.map((a) => ({
                  id: a.id,
                  path: `/actions/${a.id}`,
                  cells: [a.ref, findingRef(db, a.findingId), userName(db, a.ownerId), a.dueDate, label(a.status), isActionOverdue(a, today) ? 'Yes' : 'No', actionTurnaround(a) ?? ''],
                }))}
              />
            ),
          },
          {
            id: 'workload',
            label: 'Workload',
            content: (
              <ReportTable
                title="Workload report"
                scope={scope}
                headers={['Person', 'Audits assigned', 'Audits outstanding', 'Open actions', 'Overdue actions', 'To verify']}
                totals={[1, 2, 3, 4, 5]}
                rows={workload}
              />
            ),
          },
        ]}
      />
    </>
  );
}
