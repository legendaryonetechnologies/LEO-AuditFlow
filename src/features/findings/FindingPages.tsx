import clsx from 'clsx';
import { Grid3x3, List, Pencil, Plus, Repeat2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun } from '@/data/store';
import { decideFinding } from '@/domain/actions/findings';
import { formatDate, todayISO } from '@/domain/dates';
import { resultLabel, allItems } from '@/domain/scoring';
import { auditRef, closureDays, deptName, isFindingOpen, isFindingOverdue, repeatFindingIds, repeatGroups, userName } from '@/domain/selectors';
import type { Database, Finding } from '@/domain/types';
import { Badge, Details, Empty, label, PageHeader, Panel, SeverityBadge, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm } from '@/ui/form';
import { HistoryTabs } from '@/ui/History';
import { actionForm } from '../capa/actionForm';
import { NotFound, statusFilter, useRecordActions, userOptions, viewFilter } from '../common';
import { findingForm } from './findingForm';

export const FINDING_STATUSES = ['open', 'in_action', 'pending_verification', 'closed', 'dismissed'] as const;

function FindingNav({ active }: { active: 'list' | 'matrix' }) {
  return (
    <span className="inline-flex gap-1">
      <Link className={clsx('btn btn-sm', active === 'list' && 'border-amber')} to="/findings">
        <List size={13} /> Registry
      </Link>
      <Link className={clsx('btn btn-sm', active === 'matrix' && 'border-amber')} to="/findings/matrix">
        <Grid3x3 size={13} /> Severity matrix
      </Link>
    </span>
  );
}

/** Severity (rows) by category (columns); every cell drills into the registry. */
export function SeverityMatrix({ findings, db }: { findings: Finding[]; db: Database }) {
  const severities = [...db.settings.severities].reverse().map((s) => s.name);
  const categories = [...new Set([...db.settings.categories, ...findings.map((f) => f.category)])];
  const count = (s: string, c: string) => findings.filter((f) => f.severity === s && f.category === c).length;
  const max = Math.max(1, ...severities.flatMap((s) => categories.map((c) => count(s, c))));
  const tone: Record<string, string> = { Critical: 'bad', High: 'warn' };
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] border-separate border-spacing-1 text-xs">
        <caption className="sr-only">Open findings by severity and category</caption>
        <thead>
          <tr>
            <th className="th">Severity</th>
            {categories.map((c) => (
              <th key={c} className="px-0.5 py-1 text-center text-[11px] font-semibold text-muted">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {severities.map((s) => (
            <tr key={s}>
              <th scope="row" className="th">
                {s}
              </th>
              {categories.map((c) => {
                const n = count(s, c);
                const color = tone[s] ?? 'amber';
                return (
                  <td key={c} className="text-center">
                    {n ? (
                      <Link
                        to={`/findings?severity=${encodeURIComponent(s)}&category=${encodeURIComponent(c)}&state=open`}
                        className="block rounded py-2 text-base font-semibold hover:ring-2 hover:ring-amber"
                        style={{ background: `rgb(var(--${color}) / ${0.18 + (0.42 * n) / max})` }}
                        aria-label={`${n} open ${s} findings in ${c}`}
                      >
                        {n}
                      </Link>
                    ) : (
                      <span className="block rounded bg-sunken/60 py-2 text-muted">·</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FindingsPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archive, archiveButton, dialog, canArchive } = useRecordActions();
  const canWrite = useCan('finding.write');
  const today = todayISO();
  const repeats = repeatFindingIds(db.findings);

  const columns: Column<Finding>[] = [
    { key: 'ref', header: 'Finding ID', value: (f) => f.ref, render: (f) => <Link className="link" to={`/findings/${f.id}`}>{f.ref}</Link> },
    { key: 'item', header: 'Audit item', value: (f) => `${auditRef(db, f.auditId)} / ${f.itemCode}` },
    {
      key: 'category',
      header: 'Category',
      value: (f) => f.category,
      render: (f) => (
        <>
          {f.category} {repeats.has(f.id) && <Badge tone="warn">Repeat</Badge>}
        </>
      ),
    },
    { key: 'severity', header: 'Severity', value: (f) => f.severity, render: (f) => <SeverityBadge severity={f.severity} /> },
    { key: 'description', header: 'Description', value: (f) => f.description, wide: true },
    { key: 'owner', header: 'Owner', value: (f) => userName(db, f.ownerId) },
    { key: 'dept', header: 'Department', value: (f) => deptName(db, f.departmentId), defaultHidden: true },
    {
      key: 'target',
      header: 'Target date',
      value: (f) => f.targetDate,
      render: (f) => (
        <>
          {formatDate(f.targetDate, db.settings)} {isFindingOverdue(f, today) && <Badge tone="bad">Overdue</Badge>}
        </>
      ),
    },
    { key: 'status', header: 'Status', value: (f) => label(f.status), render: (f) => <StatusBadge status={f.status} /> },
    { key: 'updated', header: 'Last updated', value: (f) => f.updatedAt.slice(0, 10), render: (f) => formatDate(f.updatedAt, db.settings), defaultHidden: true },
  ];

  return (
    <>
      <PageHeader
        title="Findings registry"
        crumbs={[{ label: 'Findings & actions' }, { label: 'Findings' }]}
        actions={
          <>
            <FindingNav active="list" />
            {canWrite && (
              <button type="button" className="btn btn-primary" onClick={() => open(findingForm(db, run, { done: (id) => navigate(`/findings/${id}`) }))}>
                <Plus size={14} /> Raise finding
              </button>
            )}
          </>
        }
      />
      <DataTable
        id="findings"
        title="Findings"
        rows={db.findings}
        rowId={(f) => f.id}
        columns={columns}
        defaultSort={{ key: 'ref', dir: 'desc' }}
        date={{ label: 'Raised', value: (f) => f.createdAt }}
        filters={[
          statusFilter<Finding>(FINDING_STATUSES, label),
          {
            key: 'state',
            label: 'State',
            options: [
              { value: 'open', label: 'All not closed' },
              { value: 'overdue', label: 'Overdue' },
              { value: 'repeat', label: 'Repeat issues' },
            ],
            match: (f, v) => (v === 'open' ? isFindingOpen(f) : v === 'overdue' ? isFindingOverdue(f, today) : repeats.has(f.id)),
          },
          { key: 'severity', label: 'Severity', options: db.settings.severities.map((s) => ({ value: s.name, label: s.name })), match: (f, v) => f.severity === v },
          { key: 'category', label: 'Category', options: db.settings.categories.map((c) => ({ value: c, label: c })), match: (f, v) => f.category === v },
          { key: 'department', label: 'Department', options: db.departments.map((d) => ({ value: d.id, label: d.name })), match: (f, v) => f.departmentId === v },
          { key: 'owner', label: 'Owner', options: userOptions(db), match: (f, v) => f.ownerId === v },
          viewFilter<Finding>(),
        ]}
        bulk={canArchive ? [{ label: 'Archive selected', run: (r) => archive('finding', r.map((f) => f.id), true) }] : undefined}
        actions={(f) => (
          <span className="inline-flex gap-1">
            <Link className="btn btn-sm" to={`/findings/${f.id}`}>
              View
            </Link>
            {canWrite && isFindingOpen(f) && (
              <button type="button" className="btn btn-sm" aria-label={`Edit ${f.ref}`} onClick={() => open(findingForm(db, run, { finding: f }))}>
                <Pencil size={13} />
              </button>
            )}
            {archiveButton('finding', f)}
          </span>
        )}
      />
      {form}
      {dialog}
    </>
  );
}

export function FindingMatrixPage() {
  const db = useDb();
  const [department, setDepartment] = useState('');
  const scoped = db.findings.filter((f) => !f.archived && isFindingOpen(f) && (!department || f.departmentId === department));
  const groups = repeatGroups(db.findings.filter((f) => !department || f.departmentId === department));
  return (
    <>
      <PageHeader title="Severity matrix" crumbs={[{ label: 'Findings', to: '/findings' }, { label: 'Matrix' }]} actions={<FindingNav active="matrix" />} />
      <div className="space-y-3">
        <Panel
          title={`Open findings by severity and category (${scoped.length})`}
          actions={
            <select aria-label="Department" className="input w-52" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">All departments</option>
              {db.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          }
        >
          {scoped.length ? <SeverityMatrix findings={scoped} db={db} /> : <Empty title="No open findings in this selection" />}
        </Panel>
        <Panel title={`Repeat issue groups (${groups.length})`} flush>
          {groups.length === 0 && <Empty title="No repeats" hint="A group appears when the same department and category is raised by two or more audits." />}
          <ul className="divide-y divide-line">
            {groups.map((g) => (
              <li key={g.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Repeat2 size={14} className="text-warn" aria-hidden />
                <Link className="link" to={`/findings?department=${g.departmentId}&category=${encodeURIComponent(g.category)}`}>
                  {deptName(db, g.departmentId)} · {g.category}
                </Link>
                <span className="text-xs text-muted">
                  {g.findings.length} findings across {g.auditCount} audits
                </span>
                <span className="ml-auto flex flex-wrap gap-1">
                  {g.findings.map((f) => (
                    <Link key={f.id} to={`/findings/${f.id}`}>
                      <Badge tone={isFindingOpen(f) ? 'warn' : 'neutral'}>{f.ref}</Badge>
                    </Link>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

export function FindingDetail() {
  const { id } = useParams();
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, dialog, ask } = useRecordActions();
  const canWrite = useCan('finding.write');
  const canDecide = useCan('finding.decide');
  const canAction = useCan('action.write');
  const f = db.findings.find((x) => x.id === id);
  if (!f) return <NotFound what="finding" back="/findings" />;
  const audit = db.audits.find((a) => a.id === f.auditId);
  const item = audit?.snapshot && allItems(audit.snapshot.sections).find((i) => i.id === f.itemId);
  const response = audit?.responses[f.itemId];
  const actions = db.actions.filter((a) => a.findingId === f.id);
  const group = repeatGroups(db.findings).find((g) => g.findings.some((x) => x.id === f.id));
  const days = closureDays(f);

  const decide = (dismiss: boolean) =>
    ask({
      title: dismiss ? 'Dismiss finding' : 'Reinstate finding',
      message: dismiss ? 'The finding is kept in history and excluded from open counts.' : 'The finding returns to the open registry.',
      confirmLabel: dismiss ? 'Dismiss' : 'Reinstate',
      danger: dismiss,
      reason: { label: 'Decision reason', required: true },
      onConfirm: (reason) => run((ctx) => decideFinding(ctx, f.id, dismiss, reason), dismiss ? 'Finding dismissed' : 'Finding reinstated').ok,
    });

  return (
    <>
      <PageHeader
        title={`${f.ref} · ${f.category}`}
        crumbs={[{ label: 'Findings', to: '/findings' }, { label: f.ref }]}
        meta={
          <>
            <SeverityBadge severity={f.severity} />
            <StatusBadge status={f.status} />
            {isFindingOverdue(f, todayISO()) && <Badge tone="bad">Overdue</Badge>}
            {group && <Badge tone="warn">Repeat issue</Badge>}
            {f.archived && <Badge>Archived</Badge>}
          </>
        }
        actions={
          <>
            {canAction && isFindingOpen(f) && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => open(actionForm(db, run, { findingId: f.id, done: (a) => navigate(`/actions/${a}`) }))}>
                <Plus size={13} /> Assign corrective action
              </button>
            )}
            {canWrite && isFindingOpen(f) && (
              <button type="button" className="btn btn-sm" onClick={() => open(findingForm(db, run, { finding: f }))}>
                <Pencil size={13} /> Edit
              </button>
            )}
            {canDecide && f.status === 'open' && (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => decide(true)}>
                Dismiss
              </button>
            )}
            {canDecide && f.status === 'dismissed' && (
              <button type="button" className="btn btn-sm" onClick={() => decide(false)}>
                Reinstate
              </button>
            )}
            {archiveButton('finding', f)}
          </>
        }
      />
      <div className="space-y-3">
        <Panel title="Finding">
          <Details
            items={[
              ['Finding ID', f.ref],
              ['Audit', <Link key="a" className="link" to={`/audits/${f.auditId}`}>{auditRef(db, f.auditId)}</Link>],
              ['Audit item', `${f.itemCode} ${f.itemText}`],
              ['Category', f.category],
              ['Severity (manually assigned)', f.severity],
              ['Department', deptName(db, f.departmentId)],
              ['Owner', userName(db, f.ownerId)],
              ['Target date', formatDate(f.targetDate, db.settings)],
              ['Closed', f.closedAt ? `${formatDate(f.closedAt, db.settings)} (${days} days)` : '—'],
              ['Description', f.description],
              ['Source result', item && response ? resultLabel(item, response.result) : '—'],
              ['Source observation', response?.note ?? '—'],
            ]}
          />
        </Panel>
        <div className="grid gap-3 lg:grid-cols-2">
          <Panel title={`Corrective actions (${actions.length})`} flush>
            {actions.length === 0 && <Empty title="No action assigned" hint="A finding closes only when its actions are verified." />}
            <ul className="divide-y divide-line">
              {actions.map((a) => (
                <li key={a.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="link" to={`/actions/${a.id}`}>
                      {a.ref}
                    </Link>
                    <StatusBadge status={a.status} />
                    <span className="text-xs text-muted">
                      {userName(db, a.ownerId)} · due {formatDate(a.dueDate, db.settings)}
                    </span>
                  </div>
                  <p>{a.actionPlan}</p>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Related findings in this department and category" flush>
            {!group && <p className="p-3 text-muted">Not part of a repeat group.</p>}
            <ul className="divide-y divide-line">
              {group?.findings
                .filter((x) => x.id !== f.id)
                .map((x) => (
                  <li key={x.id} className="flex items-center gap-2 px-3 py-2">
                    <Link className="link" to={`/findings/${x.id}`}>
                      {x.ref}
                    </Link>
                    <span className="text-xs text-muted">{auditRef(db, x.auditId)}</span>
                    <StatusBadge status={x.status} />
                  </li>
                ))}
            </ul>
          </Panel>
        </div>
        <HistoryTabs entityType="finding" entityId={f.id} events={f.history} />
      </div>
      {form}
      {dialog}
    </>
  );
}
