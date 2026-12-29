import { isDateString, weekday } from '../dates';
import { checklistProgress, allItems, isVisible, resultFactor } from '../scoring';
import type { Audit, Database, ID, ItemResponse } from '../types';
import { assertFields, checkRev, type Ctx, diff, DomainError, labeller, log, must, need, newBase, statusEvent, touch } from './core';

export type AuditInput = Pick<
  Audit,
  'title' | 'programId' | 'templateId' | 'departmentId' | 'auditorId' | 'reviewerId' | 'plannedDate' | 'dueDate' | 'scopeNote'
>;

export interface Conflict {
  field: 'auditorId' | 'departmentId' | 'plannedDate';
  message: string;
  blocking: boolean;
}

export function findConflicts(db: Database, input: AuditInput, ignoreId?: ID): Conflict[] {
  const out: Conflict[] = [];
  const { rules, schedule } = db.settings;
  if (!isDateString(input.plannedDate)) return out;
  const sameDay = db.audits.filter((a) => a.id !== ignoreId && !a.archived && a.status !== 'cancelled' && a.plannedDate === input.plannedDate);
  const auditorLoad = sameDay.filter((a) => a.auditorId === input.auditorId);
  if (input.auditorId && auditorLoad.length >= rules.maxAuditsPerAuditorPerDay)
    out.push({
      field: 'auditorId',
      message: `Auditor is already at capacity on this date (${auditorLoad.map((a) => a.ref).join(', ')}).`,
      blocking: true,
    });
  const deptClash = sameDay.filter((a) => a.departmentId === input.departmentId);
  if (deptClash.length)
    out.push({
      field: 'departmentId',
      message: `Department already has ${deptClash.map((a) => a.ref).join(', ')} on this date.`,
      blocking: rules.blockDepartmentClash,
    });
  const auditor = db.users.find((u) => u.id === input.auditorId);
  if (auditor && auditor.departmentId === input.departmentId)
    out.push({ field: 'auditorId', message: 'Auditor belongs to the department being audited.', blocking: rules.blockOwnDepartment });
  if (!schedule.workingDays.includes(weekday(input.plannedDate)))
    out.push({ field: 'plannedDate', message: 'Planned date is not a configured working day.', blocking: schedule.blockNonWorking });
  return out;
}

function validate(ctx: Ctx, input: AuditInput, id?: ID): void {
  const e: Record<string, string> = {};
  if (!input.title.trim()) e.title = 'Audit title is required.';
  const program = ctx.db.programs.find((p) => p.id === input.programId);
  if (!program) e.programId = 'Choose a program.';
  else if (program.archived || !program.active) e.programId = 'This program is inactive or archived.';
  const template = ctx.db.templates.find((t) => t.id === input.templateId);
  if (!template) e.templateId = 'Choose a published checklist version.';
  else if (template.programId !== input.programId) e.templateId = 'This checklist belongs to a different program.';
  else if (template.status !== 'published' || template.archived) e.templateId = 'Only a published version can be scheduled.';
  if (!ctx.db.departments.some((d) => d.id === input.departmentId && !d.archived)) e.departmentId = 'Choose a department.';
  const auditor = ctx.db.users.find((u) => u.id === input.auditorId);
  if (!auditor?.active || !['auditor', 'audit_manager'].includes(auditor.role)) e.auditorId = 'Choose an active auditor.';
  const reviewer = ctx.db.users.find((u) => u.id === input.reviewerId);
  if (!reviewer?.active || !['reviewer', 'audit_manager'].includes(reviewer.role)) e.reviewerId = 'Choose an active reviewer.';
  if (input.auditorId && input.auditorId === input.reviewerId) e.reviewerId = 'The reviewer must differ from the auditor.';
  if (!isDateString(input.plannedDate)) e.plannedDate = 'Enter a valid planned date.';
  if (!isDateString(input.dueDate)) e.dueDate = 'Enter a valid due date.';
  else if (isDateString(input.plannedDate) && input.dueDate < input.plannedDate) e.dueDate = 'Due date cannot be before the planned date.';
  assertFields(e);
  const blocking = findConflicts(ctx.db, input, id).filter((c) => c.blocking);
  assertFields(Object.fromEntries(blocking.map((c) => [c.field, c.message])));
}

export function saveAudit(ctx: Ctx, input: AuditInput, id?: ID, rev?: number): ID {
  need(ctx, 'audit.schedule');
  const current = id ? must(ctx.db.audits, id, 'Audit') : undefined;
  if (current) {
    checkRev(current, rev);
    if (current.status !== 'scheduled') throw new DomainError('Only a scheduled audit can be edited. Started audits are locked to their snapshot.');
  }
  validate(ctx, input, id);
  if (!current && input.plannedDate < ctx.today)
    assertFields({ plannedDate: 'A new audit cannot be planned in the past.' });
  const patch = { ...input, title: input.title.trim() };
  if (!current) {
    const record: Audit = {
      ...newBase(ctx, 'audit'),
      ...patch,
      status: 'scheduled',
      history: [statusEvent(ctx, '', 'scheduled')],
      snapshot: null,
      responses: {},
      startedAt: null,
      submittedAt: null,
      approvedAt: null,
    };
    ctx.db.audits.push(record);
    log(ctx, 'audit', record.id, 'created', `Scheduled ${record.ref} ${record.title} for ${record.plannedDate}`);
    return record.id;
  }
  const changes = diff(current, patch, labeller(ctx.db));
  Object.assign(current, patch);
  touch(ctx, current);
  log(ctx, 'audit', current.id, 'updated', `Updated schedule for ${current.ref}`, changes);
  return current.id;
}

function move(ctx: Ctx, audit: Audit, to: Audit['status'], note: string, verb: string): void {
  audit.history.push(statusEvent(ctx, audit.status, to, note));
  audit.status = to;
  touch(ctx, audit);
  log(ctx, 'audit', audit.id, verb, `${audit.ref} ${verb}${note ? `: ${note}` : ''}`);
}

export function cancelAudit(ctx: Ctx, id: ID, reason: string): void {
  need(ctx, 'audit.schedule');
  const audit = must(ctx.db.audits, id, 'Audit');
  if (!['scheduled', 'in_progress'].includes(audit.status)) throw new DomainError('Only scheduled or in-progress audits can be cancelled.');
  if (!reason.trim()) throw new DomainError('Give a cancellation reason.');
  if (ctx.db.findings.some((f) => f.auditId === id && f.status !== 'dismissed' && f.status !== 'closed'))
    throw new DomainError('Close or dismiss the open findings from this audit first.');
  move(ctx, audit, 'cancelled', reason.trim(), 'cancelled');
}

export function reinstateAudit(ctx: Ctx, id: ID): void {
  need(ctx, 'audit.schedule');
  const audit = must(ctx.db.audits, id, 'Audit');
  if (audit.status !== 'cancelled') throw new DomainError('Only a cancelled audit can be reinstated.');
  const blocking = findConflicts(ctx.db, audit, id).filter((c) => c.blocking);
  if (blocking.length) throw new DomainError(`Cannot reinstate: ${blocking[0]?.message}`);
  move(ctx, audit, audit.snapshot ? 'in_progress' : 'scheduled', 'Reinstated', 'reinstated');
}

function assertAssessor(ctx: Ctx, audit: Audit): void {
  need(ctx, 'audit.execute');
  if (ctx.user.role !== 'audit_manager' && audit.auditorId !== ctx.user.id)
    throw new DomainError('Only the assigned auditor or an audit manager can execute this audit.');
  if (audit.archived) throw new DomainError('Restore this audit first.');
}

/** Starting an audit freezes a copy of the checklist version. */
export function startAudit(ctx: Ctx, id: ID): void {
  const audit = must(ctx.db.audits, id, 'Audit');
  assertAssessor(ctx, audit);
  if (audit.status !== 'scheduled') throw new DomainError('This audit has already been started or closed.');
  const t = must(ctx.db.templates, audit.templateId, 'Checklist version');
  if (t.status !== 'published' && t.status !== 'retired') throw new DomainError('The linked checklist version is not published.');
  audit.snapshot = {
    templateId: t.id,
    templateRef: t.ref,
    name: t.name,
    version: t.version,
    scoring: { ...t.scoring },
    sections: structuredClone(t.sections),
    takenAt: ctx.now,
  };
  audit.startedAt = ctx.now;
  move(ctx, audit, 'in_progress', `Snapshot of ${t.ref} v${t.version}`, 'started');
}

export type ResponseInput = Pick<ItemResponse, 'result' | 'note' | 'evidenceRef' | 'evidenceData'>;

export const MAX_EVIDENCE_CHARS = 280_000;

export function saveResponse(ctx: Ctx, auditId: ID, itemId: ID, input: ResponseInput): void {
  const audit = must(ctx.db.audits, auditId, 'Audit');
  assertAssessor(ctx, audit);
  if (audit.status !== 'in_progress' && audit.status !== 'returned')
    throw new DomainError('Observations can only be recorded while the audit is in progress or returned.');
  const item = audit.snapshot && allItems(audit.snapshot.sections).find((i) => i.id === itemId);
  if (!item) throw new DomainError('This item is not part of the audit checklist snapshot.');
  const { result } = input;
  if (result !== '') {
    if (item.responseType === 'numeric' && !Number.isFinite(Number(result))) throw new DomainError('Enter a number.', { result: 'Enter a number.' });
    if (item.responseType === 'rating_1_5' && !['1', '2', '3', '4', '5'].includes(result)) throw new DomainError('Rating must be 1 to 5.');
    if (item.responseType === 'pass_fail' && !['pass', 'fail'].includes(result)) throw new DomainError('Choose Pass or Fail.');
    if (item.responseType === 'yes_no_na' && !['yes', 'no', 'na'].includes(result)) throw new DomainError('Choose Yes, No or N/A.');
    if (item.responseType !== 'text' && item.responseType !== 'numeric' && resultFactor(item, result) === null && result !== 'na')
      throw new DomainError('Unsupported result.');
  }
  if (input.evidenceData.length > MAX_EVIDENCE_CHARS) throw new DomainError('Evidence image is too large. Use an image under 200 KB.');
  const previous = audit.responses[itemId];
  audit.responses[itemId] = { itemId, ...input, assessorId: ctx.user.id, updatedAt: ctx.now };
  touch(ctx, audit);
  // Changes to an earlier entry are kept as revisions on the audit.
  const changes = previous
    ? (['result', 'note', 'evidenceRef'] as const)
        .filter((k) => previous[k] !== input[k])
        .map((k) => ({ field: `${item.code} ${k === 'evidenceRef' ? 'evidence' : k}`, from: previous[k] || '(blank)', to: input[k] || '(blank)' }))
    : [];
  log(ctx, 'audit', audit.id, 'observed', `${audit.ref}: ${previous ? 'revised' : 'recorded'} item ${item.code}`, changes);
}

export function submitAudit(ctx: Ctx, id: ID): void {
  const audit = must(ctx.db.audits, id, 'Audit');
  assertAssessor(ctx, audit);
  if (audit.status !== 'in_progress' && audit.status !== 'returned') throw new DomainError('This audit is not open for submission.');
  if (!audit.snapshot) throw new DomainError('Start the audit first.');
  const progress = checklistProgress(audit.snapshot, audit.responses);
  if (progress.missing.length)
    throw new DomainError(`${progress.missing.length} requirement(s) outstanding. ${progress.missing[0]}.`);
  // Answers to items hidden by a changed condition are not part of the result.
  for (const item of allItems(audit.snapshot.sections)) {
    if (!isVisible(item, audit.responses)) delete audit.responses[item.id];
  }
  audit.submittedAt = ctx.now;
  move(ctx, audit, 'submitted', '', 'submitted');
}

export function reviewAudit(ctx: Ctx, id: ID, approve: boolean, note: string): void {
  need(ctx, 'audit.review');
  const audit = must(ctx.db.audits, id, 'Audit');
  if (audit.status !== 'submitted') throw new DomainError('This audit is not awaiting review.');
  if (audit.auditorId === ctx.user.id) throw new DomainError('You cannot review an audit you executed.');
  if (!approve && !note.trim()) throw new DomainError('Give a reason for returning the audit.');
  if (approve) audit.approvedAt = ctx.now;
  move(ctx, audit, approve ? 'approved' : 'returned', note.trim(), approve ? 'approved' : 'returned');
}

/** Controlled reversal of an approval. Blocked while an approved report relies on it. */
export function reopenAudit(ctx: Ctx, id: ID, reason: string): void {
  need(ctx, 'audit.review');
  const audit = must(ctx.db.audits, id, 'Audit');
  if (audit.status !== 'approved') throw new DomainError('Only an approved audit can be reopened.');
  if (!reason.trim()) throw new DomainError('Give a reason for reopening.');
  if (ctx.db.reports.some((r) => r.auditId === id && (r.status === 'approved' || r.status === 'in_review')))
    throw new DomainError('An approved or in-review report depends on this audit. Reject or supersede it first.');
  audit.approvedAt = null;
  move(ctx, audit, 'returned', reason.trim(), 'reopened');
}
