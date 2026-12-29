import { isDateString } from '../dates';
import { allItems, isVisible, resultLabel, scoreItems } from '../scoring';
import { auditProgress, auditScore, deptName, programName, userName } from '../selectors';
import type { Audit, Database, ID, Report, ReportSnapshot } from '../types';
import { assertFields, checkRev, type Ctx, diff, DomainError, labeller, log, must, need, newBase, statusEvent, touch } from './core';

export type ReportInput = Pick<Report, 'auditId' | 'reviewerId' | 'periodFrom' | 'periodTo' | 'includeOpenActions' | 'resultSummary'>;

export function buildSnapshot(db: Database, audit: Audit, report: ReportInput, takenAt: string): ReportSnapshot {
  if (!audit.snapshot) throw new DomainError('The audit has no checklist snapshot.');
  const findings = db.findings.filter((f) => f.auditId === audit.id && f.status !== 'dismissed');
  const ids = new Set(findings.map((f) => f.id));
  const actions = db.actions.filter(
    (a) => ids.has(a.findingId) && a.status !== 'cancelled' && (report.includeOpenActions || a.status === 'verified_closed'),
  );
  const progress = auditProgress(audit)!;
  const department = db.departments.find((d) => d.id === audit.departmentId);
  return {
    takenAt,
    auditRef: audit.ref,
    auditTitle: audit.title,
    programName: programName(db, audit.programId),
    departmentName: deptName(db, audit.departmentId),
    site: department?.site ?? '',
    auditorName: userName(db, audit.auditorId),
    reviewerName: userName(db, report.reviewerId),
    templateLabel: `${audit.snapshot.templateRef} v${audit.snapshot.version} — ${audit.snapshot.name}`,
    auditDate: audit.plannedDate,
    score: auditScore(audit)?.percent ?? null,
    passMark: audit.snapshot.scoring.passMark,
    answered: progress.answered,
    total: progress.total,
    sections: audit.snapshot.sections.map((s) => ({
      title: s.title,
      score: scoreItems(s.items, audit.responses).percent,
      items: allItems([s])
        .filter((i) => isVisible(i, audit.responses))
        .map((i) => ({
          code: i.code,
          text: i.text,
          result: resultLabel(i, audit.responses[i.id]?.result ?? ''),
          note: audit.responses[i.id]?.note ?? '',
          evidenceRef: audit.responses[i.id]?.evidenceRef ?? '',
        })),
    })),
    findings: findings.map((f) => ({
      ref: f.ref,
      category: f.category,
      severity: f.severity,
      description: f.description,
      status: f.status.replaceAll('_', ' '),
      owner: userName(db, f.ownerId),
      targetDate: f.targetDate,
    })),
    actions: actions.map((a) => ({
      ref: a.ref,
      findingRef: findings.find((f) => f.id === a.findingId)?.ref ?? '',
      plan: a.actionPlan,
      owner: userName(db, a.ownerId),
      dueDate: a.dueDate,
      status: a.status.replaceAll('_', ' '),
    })),
  };
}

export function saveReport(ctx: Ctx, input: ReportInput, id?: ID, rev?: number): ID {
  need(ctx, 'report.write');
  const current = id ? must(ctx.db.reports, id, 'Report') : undefined;
  if (current) {
    checkRev(current, rev);
    if (current.status !== 'draft' && current.status !== 'rejected') throw new DomainError('Only draft or rejected reports can be edited.');
  }
  const auditId = current?.auditId ?? input.auditId;
  const audit = ctx.db.audits.find((a) => a.id === auditId);
  const e: Record<string, string> = {};
  if (!audit) e.auditId = 'Choose an audit.';
  else if (audit.status !== 'approved') e.auditId = 'A report needs an approved audit.';
  if (!current && ctx.db.reports.some((r) => r.auditId === auditId && (r.status === 'draft' || r.status === 'in_review' || r.status === 'rejected') && !r.archived))
    e.auditId = 'This audit already has a report in progress.';
  if (!current && ctx.db.reports.some((r) => r.auditId === auditId && r.status === 'approved'))
    e.auditId = 'An approved report exists. Use “New version” on that report.';
  const reviewer = ctx.db.users.find((u) => u.id === input.reviewerId);
  if (!reviewer?.active || !ctx.db.settings.permissions[reviewer.role].includes('report.approve')) e.reviewerId = 'Choose a reviewer who can approve reports.';
  if (!isDateString(input.periodFrom)) e.periodFrom = 'Enter the period start.';
  if (!isDateString(input.periodTo)) e.periodTo = 'Enter the period end.';
  else if (isDateString(input.periodFrom) && input.periodTo < input.periodFrom) e.periodTo = 'Period end cannot precede the start.';
  else if (audit && (audit.plannedDate < input.periodFrom || audit.plannedDate > input.periodTo))
    e.periodTo = `The period must include the audit date ${audit.plannedDate}.`;
  if (input.resultSummary.trim().length < 20) e.resultSummary = 'Write a result summary of at least 20 characters.';
  assertFields(e);
  const patch = {
    reviewerId: input.reviewerId,
    periodFrom: input.periodFrom,
    periodTo: input.periodTo,
    includeOpenActions: input.includeOpenActions,
    resultSummary: input.resultSummary.trim(),
  };
  if (!current) {
    const version = 1 + Math.max(0, ...ctx.db.reports.filter((r) => r.auditId === auditId).map((r) => r.version));
    const record: Report = {
      ...newBase(ctx, 'report'),
      ...patch,
      auditId,
      version,
      status: 'draft',
      approvedDate: null,
      reviewNote: '',
      history: [statusEvent(ctx, '', 'draft')],
      snapshot: null,
    };
    ctx.db.reports.push(record);
    log(ctx, 'report', record.id, 'created', `Drafted ${record.ref} v${version} for ${audit!.ref}`);
    return record.id;
  }
  const changes = diff(current, patch, labeller(ctx.db));
  Object.assign(current, patch);
  touch(ctx, current);
  log(ctx, 'report', current.id, 'updated', `Updated ${current.ref}`, changes);
  return current.id;
}

export function submitReport(ctx: Ctx, id: ID): void {
  need(ctx, 'report.write');
  const r = must(ctx.db.reports, id, 'Report');
  if (r.status !== 'draft' && r.status !== 'rejected') throw new DomainError('Only a draft or rejected report can be submitted.');
  if (must(ctx.db.audits, r.auditId, 'Audit').status !== 'approved') throw new DomainError('The audit is no longer approved.');
  r.history.push(statusEvent(ctx, r.status, 'in_review'));
  r.status = 'in_review';
  touch(ctx, r);
  log(ctx, 'report', id, 'submitted', `Submitted ${r.ref} for approval`);
}

export function decideReport(ctx: Ctx, id: ID, approve: boolean, note: string): void {
  need(ctx, 'report.approve');
  const r = must(ctx.db.reports, id, 'Report');
  if (r.status !== 'in_review') throw new DomainError('This report is not awaiting approval.');
  if (ctx.user.role !== 'audit_manager' && r.reviewerId !== ctx.user.id)
    throw new DomainError('Only the named reviewer or an audit manager can decide.');
  if (!approve && !note.trim()) throw new DomainError('Give a reason for rejection.');
  const audit = must(ctx.db.audits, r.auditId, 'Audit');
  if (approve) {
    if (audit.status !== 'approved') throw new DomainError('The audit is no longer approved.');
    for (const other of ctx.db.reports) {
      if (other.id !== id && other.auditId === r.auditId && other.status === 'approved') {
        other.history.push(statusEvent(ctx, 'approved', 'superseded', `Replaced by ${r.ref}`));
        other.status = 'superseded';
        touch(ctx, other);
      }
    }
    r.snapshot = buildSnapshot(ctx.db, audit, r, ctx.now);
    r.approvedDate = ctx.today;
  }
  const to = approve ? 'approved' : 'rejected';
  r.history.push(statusEvent(ctx, 'in_review', to, note.trim()));
  r.status = to;
  r.reviewNote = note.trim();
  touch(ctx, r);
  log(ctx, 'report', id, to, `${r.ref} ${to}${note.trim() ? `: ${note.trim()}` : ''}`);
}

export function reviseReport(ctx: Ctx, id: ID): ID {
  need(ctx, 'report.write');
  const source = must(ctx.db.reports, id, 'Report');
  if (source.status !== 'approved') throw new DomainError('Only an approved report can be versioned.');
  if (ctx.db.reports.some((r) => r.auditId === source.auditId && (r.status === 'draft' || r.status === 'in_review' || r.status === 'rejected') && !r.archived))
    throw new DomainError('A newer version is already in progress.');
  const record: Report = {
    ...newBase(ctx, 'report'),
    auditId: source.auditId,
    reviewerId: source.reviewerId,
    periodFrom: source.periodFrom,
    periodTo: source.periodTo,
    includeOpenActions: source.includeOpenActions,
    resultSummary: source.resultSummary,
    version: 1 + Math.max(0, ...ctx.db.reports.filter((r) => r.auditId === source.auditId).map((r) => r.version)),
    status: 'draft',
    approvedDate: null,
    reviewNote: '',
    history: [statusEvent(ctx, '', 'draft', `Revision of ${source.ref}`)],
    snapshot: null,
  };
  ctx.db.reports.push(record);
  log(ctx, 'report', record.id, 'created', `Created ${record.ref} v${record.version} revising ${source.ref}`);
  return record.id;
}
