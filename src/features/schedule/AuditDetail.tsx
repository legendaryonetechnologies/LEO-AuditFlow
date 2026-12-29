import { ClipboardCheck, Copy, FileText, Pencil, Play } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, useUser } from '@/data/store';
import { cancelAudit, findConflicts, reinstateAudit, reopenAudit, reviewAudit, startAudit } from '@/domain/actions/audits';
import { formatDate, todayISO } from '@/domain/dates';
import { auditProgress, auditScore, deptName, isAuditOverdue, programName, userName } from '@/domain/selectors';
import { Badge, Details, Empty, PageHeader, Panel, Progress, SeverityBadge, StatusBadge } from '@/ui/base';
import { useForm } from '@/ui/form';
import { HistoryTabs } from '@/ui/History';
import { NotFound, useRecordActions } from '../common';
import { reportForm } from '../reports/reportForm';
import { auditForm } from './auditForm';

export function AuditDetail() {
  const { id } = useParams();
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, dialog, ask } = useRecordActions();
  const canSchedule = useCan('audit.schedule');
  const canExecute = useCan('audit.execute');
  const canReview = useCan('audit.review');
  const canReport = useCan('report.write');
  const audit = db.audits.find((a) => a.id === id);
  if (!audit) return <NotFound what="audit" back="/audits" />;

  const template = db.templates.find((t) => t.id === audit.templateId);
  const score = auditScore(audit);
  const progress = auditProgress(audit);
  const findings = db.findings.filter((f) => f.auditId === audit.id);
  const actions = db.actions.filter((a) => findings.some((f) => f.id === a.findingId));
  const reports = db.reports.filter((r) => r.auditId === audit.id);
  const conflicts = audit.status === 'scheduled' ? findConflicts(db, audit, audit.id) : [];
  const mine = user.role === 'audit_manager' || audit.auditorId === user.id;
  const executable = canExecute && mine && !audit.archived;
  const passMark = audit.snapshot?.scoring.passMark ?? 0;

  const review = (approve: boolean) =>
    ask({
      title: approve ? 'Approve audit' : 'Return audit',
      message: approve ? 'Approval locks the observations and allows a report to be drafted.' : 'The auditor will be able to revise observations and resubmit.',
      confirmLabel: approve ? 'Approve' : 'Return',
      reason: { label: approve ? 'Review note' : 'Reason', required: !approve },
      onConfirm: (note) => run((ctx) => reviewAudit(ctx, audit.id, approve, note), approve ? 'Audit approved' : 'Audit returned').ok,
    });

  return (
    <>
      <PageHeader
        title={audit.title}
        crumbs={[{ label: 'Schedule', to: '/audits' }, { label: audit.ref }]}
        meta={
          <>
            <StatusBadge status={audit.status} />
            {isAuditOverdue(audit, todayISO()) && <Badge tone="bad">Overdue</Badge>}
            {audit.archived && <Badge>Archived</Badge>}
          </>
        }
        actions={
          <>
            {executable && audit.status === 'scheduled' && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (run((ctx) => startAudit(ctx, audit.id), 'Audit started; checklist frozen').ok) navigate(`/execution/${audit.id}`);
                }}
              >
                <Play size={13} /> Start audit
              </button>
            )}
            {audit.snapshot && (
              <Link className="btn btn-sm" to={`/execution/${audit.id}`}>
                <ClipboardCheck size={13} /> Checklist workbench
              </Link>
            )}
            {canReview && audit.status === 'submitted' && audit.auditorId !== user.id && (
              <>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => review(true)}>
                  Approve
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => review(false)}>
                  Return
                </button>
              </>
            )}
            {canReview && audit.status === 'approved' && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  ask({
                    title: 'Reopen approved audit',
                    message: 'This reverses the approval. The audit returns to the auditor.',
                    confirmLabel: 'Reopen',
                    reason: { label: 'Reason', required: true },
                    onConfirm: (note) => run((ctx) => reopenAudit(ctx, audit.id, note), 'Approval reversed').ok,
                  })
                }
              >
                Reopen
              </button>
            )}
            {canReport && audit.status === 'approved' && !reports.some((r) => r.status !== 'superseded') && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => open(reportForm(db, run, { auditId: audit.id, done: (r) => navigate(`/reports/${r}`) }))}>
                <FileText size={13} /> Draft report
              </button>
            )}
            {canSchedule && audit.status === 'scheduled' && (
              <button type="button" className="btn btn-sm" onClick={() => open(auditForm(db, run, { audit }))}>
                <Pencil size={13} /> Edit / reassign
              </button>
            )}
            {canSchedule && (
              <button type="button" className="btn btn-sm" onClick={() => open(auditForm(db, run, { audit, copy: true, done: (a) => navigate(`/audits/${a}`) }))}>
                <Copy size={13} /> Duplicate
              </button>
            )}
            {canSchedule && (audit.status === 'scheduled' || audit.status === 'in_progress') && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() =>
                  ask({
                    title: 'Cancel audit',
                    message: 'The record and history are kept. It can be reinstated if no conflict arises.',
                    confirmLabel: 'Cancel audit',
                    danger: true,
                    reason: { label: 'Reason', required: true },
                    onConfirm: (note) => run((ctx) => cancelAudit(ctx, audit.id, note), 'Audit cancelled').ok,
                  })
                }
              >
                Cancel audit
              </button>
            )}
            {canSchedule && audit.status === 'cancelled' && (
              <button type="button" className="btn btn-sm" onClick={() => run((ctx) => reinstateAudit(ctx, audit.id), 'Audit reinstated')}>
                Reinstate
              </button>
            )}
            {archiveButton('audit', audit)}
          </>
        }
      />
      <div className="space-y-3">
        {conflicts.map((c) => (
          <p key={c.message} role="status" className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
            {c.message}
          </p>
        ))}
        <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
          <Panel title="Assignment and scope">
            <Details
              items={[
                ['Reference', audit.ref],
                ['Program', <Link key="p" className="link" to={`/programs/${audit.programId}`}>{programName(db, audit.programId)}</Link>],
                ['Site / department', `${deptName(db, audit.departmentId)} · ${db.departments.find((d) => d.id === audit.departmentId)?.site ?? ''}`],
                ['Checklist version', <Link key="t" className="link" to={`/templates/${audit.templateId}`}>{template ? `${template.ref} v${template.version}` : '—'}</Link>],
                ['Auditor', userName(db, audit.auditorId)],
                ['Reviewer', userName(db, audit.reviewerId)],
                ['Planned date', formatDate(audit.plannedDate, db.settings)],
                ['Due date', formatDate(audit.dueDate, db.settings)],
                ['Snapshot', audit.snapshot ? `Frozen ${formatDate(audit.snapshot.takenAt, db.settings)}` : 'Taken when the audit starts'],
                ['Scope note', audit.scopeNote],
              ]}
            />
          </Panel>
          <Panel title="Configured score">
            {progress && score ? (
              <>
                <p className="text-3xl font-semibold tabular-nums">{score.percent === null ? '—' : `${score.percent}%`}</p>
                <p className="text-xs text-muted">
                  {score.earned} of {score.possible} applicable points · pass mark {passMark}%
                </p>
                {score.percent !== null && (
                  <p className="mt-1">
                    <Badge tone={score.percent >= passMark ? 'ok' : 'bad'}>{score.percent >= passMark ? 'Meets configured threshold' : 'Below configured threshold'}</Badge>
                  </p>
                )}
                <p className="mb-1 mt-3 text-xs">
                  {progress.answered} of {progress.total} items answered
                </p>
                <Progress value={progress.percent} label="Checklist completion" />
                <p className="mt-2 text-xs text-muted">Arithmetic on the configured weights; not an official assessment or certification.</p>
              </>
            ) : (
              <Empty title="Not started" hint="Score appears once observations are recorded." />
            )}
          </Panel>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          <Panel title={`Findings (${findings.length})`} flush>
            {findings.length === 0 && <p className="p-3 text-muted">None raised.</p>}
            <ul className="divide-y divide-line">
              {findings.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link className="link" to={`/findings/${f.id}`}>
                    {f.ref}
                  </Link>
                  <SeverityBadge severity={f.severity} />
                  <StatusBadge status={f.status} />
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={`Corrective actions (${actions.length})`} flush>
            {actions.length === 0 && <p className="p-3 text-muted">None assigned.</p>}
            <ul className="divide-y divide-line">
              {actions.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link className="link" to={`/actions/${a.id}`}>
                    {a.ref}
                  </Link>
                  <span className="text-xs text-muted">due {formatDate(a.dueDate, db.settings)}</span>
                  <StatusBadge status={a.status} />
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={`Reports (${reports.length})`} flush>
            {reports.length === 0 && <p className="p-3 text-muted">{audit.status === 'approved' ? 'No report drafted yet.' : 'Available after approval.'}</p>}
            <ul className="divide-y divide-line">
              {reports.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link className="link" to={`/reports/${r.id}`}>
                    {r.ref} v{r.version}
                  </Link>
                  <StatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        <HistoryTabs entityType="audit" entityId={audit.id} events={audit.history} />
      </div>
      {form}
      {dialog}
    </>
  );
}
