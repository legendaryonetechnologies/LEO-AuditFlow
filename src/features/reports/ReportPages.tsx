import { CopyPlus, FileDown, Pencil, Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, useStore, useUser } from '@/data/store';
import { buildSnapshot, decideReport, reviseReport, submitReport } from '@/domain/actions/reports';
import { formatDate, formatDateTime, todayISO } from '@/domain/dates';
import { auditRef, buildTasks, isActionOpen, userName, type Task } from '@/domain/selectors';
import type { Database, Report, ReportSnapshot } from '@/domain/types';
import { Badge, Empty, label, PageHeader, Panel, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm } from '@/ui/form';
import { HistoryTabs } from '@/ui/History';
import { buildPdf, type PdfSection } from '@/utils/export';
import { NotFound, statusFilter, useRecordActions, viewFilter } from '../common';
import { reportForm } from './reportForm';

const REPORT_STATUSES = ['draft', 'in_review', 'approved', 'rejected', 'superseded'] as const;

const openActionCount = (db: Database, r: Report): number => {
  const ids = new Set(db.findings.filter((f) => f.auditId === r.auditId && f.status !== 'dismissed').map((f) => f.id));
  return db.actions.filter((a) => ids.has(a.findingId) && isActionOpen(a)).length;
};

export function ReportsPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, dialog } = useRecordActions();
  const canWrite = useCan('report.write');

  const columns: Column<Report>[] = [
    { key: 'ref', header: 'Reference', value: (r) => r.ref, render: (r) => <Link className="link" to={`/reports/${r.id}`}>{r.ref}</Link> },
    { key: 'audit', header: 'Audit', value: (r) => auditRef(db, r.auditId), render: (r) => <Link className="link" to={`/audits/${r.auditId}`}>{auditRef(db, r.auditId)}</Link> },
    { key: 'reviewer', header: 'Reviewer', value: (r) => userName(db, r.reviewerId) },
    { key: 'approved', header: 'Approved date', value: (r) => r.approvedDate ?? '', render: (r) => formatDate(r.approvedDate, db.settings) },
    { key: 'summary', header: 'Result summary', value: (r) => r.resultSummary, wide: true },
    { key: 'version', header: 'Report version', value: (r) => r.version, render: (r) => `v${r.version}` },
    { key: 'period', header: 'Selected period', value: (r) => `${formatDate(r.periodFrom, db.settings)} to ${formatDate(r.periodTo, db.settings)}` },
    { key: 'open', header: 'Open actions', value: (r) => openActionCount(db, r) },
    { key: 'status', header: 'Status', value: (r) => label(r.status), render: (r) => <StatusBadge status={r.status} /> },
    { key: 'updated', header: 'Last updated', value: (r) => r.updatedAt.slice(0, 10), render: (r) => formatDate(r.updatedAt, db.settings), defaultHidden: true },
  ];

  return (
    <>
      <PageHeader
        title="Audit reports"
        crumbs={[{ label: 'Review & reports' }, { label: 'Audit reports' }]}
        actions={
          <>
            <Link className="btn btn-sm" to="/queue">
              Review queue
            </Link>
            {canWrite && (
              <button type="button" className="btn btn-primary" onClick={() => open(reportForm(db, run, { done: (id) => navigate(`/reports/${id}`) }))}>
                <Plus size={14} /> Draft report
              </button>
            )}
          </>
        }
      />
      <DataTable
        id="reports"
        title="Audit reports"
        rows={db.reports}
        rowId={(r) => r.id}
        columns={columns}
        defaultSort={{ key: 'ref', dir: 'desc' }}
        date={{ label: 'Period end', value: (r) => r.periodTo }}
        filters={[
          statusFilter<Report>(REPORT_STATUSES, label),
          { key: 'reviewer', label: 'Reviewer', options: db.users.filter((u) => u.role === 'reviewer' || u.role === 'audit_manager').map((u) => ({ value: u.id, label: u.name })), match: (r, v) => r.reviewerId === v },
          viewFilter<Report>(),
        ]}
        actions={(r) => (
          <span className="inline-flex gap-1">
            <Link className="btn btn-sm" to={`/reports/${r.id}`}>
              View
            </Link>
            {canWrite && (r.status === 'draft' || r.status === 'rejected') && (
              <button type="button" className="btn btn-sm" aria-label={`Edit ${r.ref}`} onClick={() => open(reportForm(db, run, { report: r }))}>
                <Pencil size={13} />
              </button>
            )}
            {archiveButton('report', r)}
          </span>
        )}
      />
      {form}
      {dialog}
    </>
  );
}

const sectionsForPdf = (r: Report, s: ReportSnapshot, db: Database): PdfSection[] => {
  const date = (d: string) => formatDate(d, db.settings);
  return [
    {
      heading: 'Audit',
      headers: ['Field', 'Value'],
      rows: [
        ['Audit', `${s.auditRef} ${s.auditTitle}`],
        ['Program', s.programName],
        ['Department / site', `${s.departmentName} / ${s.site}`],
        ['Checklist', s.templateLabel],
        ['Audit date', date(s.auditDate)],
        ['Selected period', `${date(r.periodFrom)} to ${date(r.periodTo)}`],
        ['Auditor', s.auditorName],
        ['Reviewer', s.reviewerName],
        ['Report version', `v${r.version} (${label(r.status)})`],
        ['Configured score', s.score === null ? 'Not scored' : `${s.score}% against a pass mark of ${s.passMark}%`],
        ['Items answered', `${s.answered} of ${s.total}`],
      ],
    },
    { heading: 'Result summary', text: r.resultSummary },
    ...s.sections.map((sec) => ({
      heading: `${sec.title}${sec.score === null ? '' : ` (${sec.score}%)`}`,
      headers: ['Item', 'Question', 'Result', 'Observation', 'Evidence'],
      rows: sec.items.map((i) => [i.code, i.text, i.result, i.note, i.evidenceRef]),
    })),
    { heading: `Findings (${s.findings.length})`, headers: ['ID', 'Category', 'Severity', 'Description', 'Owner', 'Target', 'Status'], rows: s.findings.map((f) => [f.ref, f.category, f.severity, f.description, f.owner, date(f.targetDate), f.status]) },
    { heading: `Corrective actions (${s.actions.length})`, headers: ['ID', 'Finding', 'Action plan', 'Owner', 'Due', 'Status'], rows: s.actions.map((a) => [a.ref, a.findingRef, a.plan, a.owner, date(a.dueDate), a.status]) },
  ];
};

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-sunken">
            {head.map((h) => (
              <th key={h} className="th">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="td text-muted" colSpan={head.length}>
                No records
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={i} className="print-break-avoid border-t border-line">
              {r.map((c, j) => (
                <td key={j} className="td">
                  {c || '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportDetail() {
  const { id } = useParams();
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const navigate = useNavigate();
  const toast = useStore((s) => s.toast);
  const { open, form } = useForm();
  const { archiveButton, deleteButton, dialog, ask } = useRecordActions();
  const canWrite = useCan('report.write');
  const canApprove = useCan('report.approve');
  const canExport = useCan('data.export');
  const [busy, setBusy] = useState(false);
  const r = db.reports.find((x) => x.id === id);
  if (!r) return <NotFound what="report" back="/reports" />;
  const audit = db.audits.find((a) => a.id === r.auditId);
  // Approved reports show the frozen snapshot; drafts preview current records.
  const s = r.snapshot ?? (audit?.snapshot ? buildSnapshot(db, audit, r, new Date().toISOString()) : null);
  const { company, print } = db.settings;
  const date = (d: string) => formatDate(d, db.settings);

  const decide = (approve: boolean) =>
    ask({
      title: approve ? 'Approve report' : 'Reject report',
      message: approve ? 'The report content is frozen at approval and replaces any earlier approved version.' : 'The author can revise and resubmit.',
      confirmLabel: approve ? 'Approve' : 'Reject',
      danger: !approve,
      reason: { label: approve ? 'Review note' : 'Reason', required: !approve },
      onConfirm: (note) => run((ctx) => decideReport(ctx, r.id, approve, note), approve ? 'Report approved' : 'Report rejected').ok,
    });

  const pdf = async () => {
    if (!s) return;
    setBusy(true);
    try {
      await buildPdf(`Audit report ${r.ref} v${r.version}${r.status === 'approved' ? '' : ` - ${label(r.status).toUpperCase()}`}`, sectionsForPdf(r, s, db), db.settings, false, ['Auditor', 'Reviewer', 'Department owner']);
      toast('success', 'PDF prepared.');
    } catch (e) {
      console.error(e);
      toast('error', 'The PDF could not be created.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={`${r.ref} · version ${r.version}`}
        crumbs={[{ label: 'Audit reports', to: '/reports' }, { label: r.ref }]}
        meta={
          <>
            <StatusBadge status={r.status} />
            {r.archived && <Badge>Archived</Badge>}
            {!r.snapshot && <span>Live preview — content freezes on approval</span>}
          </>
        }
        actions={
          <>
            {canWrite && (r.status === 'draft' || r.status === 'rejected') && (
              <>
                <button type="button" className="btn btn-sm" onClick={() => open(reportForm(db, run, { report: r }))}>
                  <Pencil size={13} /> Edit
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => run((ctx) => submitReport(ctx, r.id), 'Submitted for approval')}>
                  Submit for approval
                </button>
              </>
            )}
            {canApprove && r.status === 'in_review' && (user.role === 'audit_manager' || r.reviewerId === user.id) && (
              <>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => decide(true)}>
                  Approve
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => decide(false)}>
                  Reject
                </button>
              </>
            )}
            {canWrite && r.status === 'approved' && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const res = run((ctx) => reviseReport(ctx, r.id), 'New report version drafted');
                  if (res.ok) navigate(`/reports/${res.value}`);
                }}
              >
                <CopyPlus size={13} /> New version
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => window.print()}>
              <Printer size={13} /> Print
            </button>
            {canExport && (
              <button type="button" className="btn btn-sm" disabled={busy || !s} onClick={() => void pdf()}>
                <FileDown size={13} /> PDF
              </button>
            )}
            {archiveButton('report', r)}
            {canWrite && r.status === 'draft' && deleteButton('report', r.id, '/reports')}
          </>
        }
      />
      {r.status === 'rejected' && <p className="no-print mb-3 rounded-md border border-bad/40 bg-bad/10 px-3 py-2">Rejected: {r.reviewNote}</p>}
      {!s ? (
        <Panel>
          <Empty title="Nothing to preview" hint="The linked audit has no checklist snapshot." />
        </Panel>
      ) : (
        <article className="panel space-y-4 p-4 sm:p-6">
          <header className="flex flex-wrap items-start gap-3 border-b-2 border-amber pb-3">
            {print.showLogo && <img src="/logo.png" alt="Legendary One logo" className="h-12 w-12 object-contain" />}
            <div className="flex-1">
              <p className="text-base font-semibold">{company.name}</p>
              <p className="text-xs text-muted">
                {company.address} · {company.phone} · {company.email}
              </p>
              <p className="text-xs text-muted">{company.legalLine}</p>
            </div>
            <div className="text-right text-xs">
              <p className="font-semibold">Fictional audit report</p>
              <p>
                {r.ref} v{r.version} · {label(r.status)}
              </p>
              <p>{r.approvedDate ? `Approved ${date(r.approvedDate)}` : 'Not approved'}</p>
            </div>
          </header>
          <dl className="grid gap-2 text-xs sm:grid-cols-3">
            {[
              ['Audit', `${s.auditRef} ${s.auditTitle}`],
              ['Program', s.programName],
              ['Department / site', `${s.departmentName} · ${s.site}`],
              ['Checklist', s.templateLabel],
              ['Audit date', date(s.auditDate)],
              ['Selected period', `${date(r.periodFrom)} – ${date(r.periodTo)}`],
              ['Auditor', s.auditorName],
              ['Reviewer', s.reviewerName],
              ['Configured score', s.score === null ? 'Not scored' : `${s.score}% (pass mark ${s.passMark}%) · ${s.answered}/${s.total} answered`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h2 className="panel-title mb-1">Result summary</h2>
            <p className="whitespace-pre-wrap">{r.resultSummary}</p>
          </section>
          {s.sections.map((sec) => (
            <section key={sec.title}>
              <h2 className="panel-title mb-1">
                {sec.title} {sec.score !== null && <span className="text-muted">({sec.score}%)</span>}
              </h2>
              <Table head={['Item', 'Question', 'Result', 'Observation', 'Evidence']} rows={sec.items.map((i) => [i.code, i.text, i.result, i.note, i.evidenceRef])} />
            </section>
          ))}
          <section>
            <h2 className="panel-title mb-1">Findings ({s.findings.length})</h2>
            <Table head={['ID', 'Category', 'Severity', 'Description', 'Owner', 'Target', 'Status']} rows={s.findings.map((f) => [f.ref, f.category, f.severity, f.description, f.owner, date(f.targetDate), f.status])} />
          </section>
          <section>
            <h2 className="panel-title mb-1">
              Corrective actions ({s.actions.length}){!r.includeOpenActions && ' — verified only'}
            </h2>
            <Table head={['ID', 'Finding', 'Action plan', 'Owner', 'Due', 'Status']} rows={s.actions.map((a) => [a.ref, a.findingRef, a.plan, a.owner, date(a.dueDate), a.status])} />
          </section>
          {print.showSignatureLines && (
            <div className="print-break-avoid grid grid-cols-3 gap-6 pt-8 text-xs">
              {['Auditor', 'Reviewer', 'Department owner'].map((x) => (
                <p key={x} className="border-t border-ink pt-1">
                  {x}
                </p>
              ))}
            </div>
          )}
          <footer className="flex flex-wrap justify-between gap-2 border-t border-line pt-2 text-[11px] text-muted">
            <span>{print.footer}</span>
            <span>
              Powered by Legendary One · Generated {formatDateTime(s.takenAt, db.settings)}
            </span>
          </footer>
        </article>
      )}
      <div className="no-print mt-3">
        <HistoryTabs entityType="report" entityId={r.id} events={r.history} />
      </div>
      {form}
      {dialog}
    </>
  );
}

const TASK_GROUPS: { kind: Task['kind']; title: string }[] = [
  { kind: 'approval', title: 'Pending approvals and verifications' },
  { kind: 'overdue', title: 'Overdue' },
  { kind: 'reopened', title: 'Reopened after verification' },
  { kind: 'upcoming', title: 'Upcoming' },
];

export function QueuePage() {
  const db = useDb();
  const user = useUser();
  const [mine, setMine] = useState(false);
  const tasks = buildTasks(db, user, todayISO()).filter((t) => !mine || t.mine);
  return (
    <>
      <PageHeader
        title="Review queue"
        crumbs={[{ label: 'Review & reports' }, { label: 'Queue' }]}
        actions={
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only what my role can act on
          </label>
        }
      />
      {tasks.length === 0 ? (
        <Panel>
          <Empty title="The queue is clear" />
        </Panel>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {TASK_GROUPS.map((g) => {
            const list = tasks.filter((t) => t.kind === g.kind);
            if (!list.length) return null;
            return (
              <Panel key={g.kind} title={`${g.title} (${list.length})`} flush>
                <ul className="divide-y divide-line">
                  {list.map((t) => (
                    <li key={t.id} className="flex items-start justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <Link className="link" to={t.path}>
                          {t.title}
                        </Link>
                        <p className="truncate text-xs text-muted">{t.detail}</p>
                      </div>
                      <div className="shrink-0 text-right text-xs">
                        <p>{formatDate(t.date, db.settings)}</p>
                        {t.mine && <Badge tone="amber">Yours to act</Badge>}
                      </div>
                    </li>
                  ))}
                </ul>
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
