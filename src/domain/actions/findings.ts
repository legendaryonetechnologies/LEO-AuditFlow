import { isDateString, shiftDate } from '../dates';
import { allItems, isAnswered, resultLabel } from '../scoring';
import type { CorrectiveAction, Finding, FindingStatus, ID } from '../types';
import { assertFields, checkRev, type Ctx, diff, DomainError, labeller, log, must, need, newBase, statusEvent, touch } from './core';

export type FindingInput = Pick<Finding, 'auditId' | 'itemId' | 'category' | 'severity' | 'description' | 'ownerId' | 'targetDate'>;

export const suggestedTarget = (today: string, targetDays: number): string => shiftDate(today, targetDays);

/** A dept owner may only work on findings raised against their own department. */
function assertDeptScope(ctx: Ctx, departmentId: ID): void {
  if (ctx.user.role === 'dept_owner' && ctx.user.departmentId !== departmentId)
    throw new DomainError('Department owners can only work on their own department.');
}

export function saveFinding(ctx: Ctx, input: FindingInput, id?: ID, rev?: number): ID {
  need(ctx, 'finding.write');
  const e: Record<string, string> = {};
  const current = id ? must(ctx.db.findings, id, 'Finding') : undefined;
  if (current) {
    checkRev(current, rev);
    if (current.status === 'closed' || current.status === 'dismissed') throw new DomainError('Closed or dismissed findings are locked.');
  }
  const audit = ctx.db.audits.find((a) => a.id === (current?.auditId ?? input.auditId));
  const itemId = current?.itemId ?? input.itemId;
  const item = audit?.snapshot ? allItems(audit.snapshot.sections).find((i) => i.id === itemId) : undefined;
  if (!audit) e.auditId = 'Choose an audit.';
  else if (!current && (audit.status === 'scheduled' || audit.status === 'cancelled'))
    e.auditId = 'Findings come from recorded observations; this audit has none.';
  else if (!item) e.itemId = 'Choose a checklist item from this audit.';
  else if (!current) {
    const r = audit.responses[itemId];
    if (!r || (!isAnswered(r) && !r.note.trim())) e.itemId = 'Record an observation for this item first.';
    const dup = ctx.db.findings.find((f) => f.auditId === audit.id && f.itemId === itemId && f.status !== 'dismissed');
    if (dup) e.itemId = `${dup.ref} already covers this observation.`;
  }
  if (!ctx.db.settings.categories.includes(input.category) && input.category !== current?.category) e.category = 'Choose a category.';
  if (!ctx.db.settings.severities.some((s) => s.name === input.severity) && input.severity !== current?.severity)
    e.severity = 'Assign a severity.';
  if (input.description.trim().length < 10) e.description = 'Describe the finding (at least 10 characters).';
  if (!ctx.db.users.some((u) => u.id === input.ownerId && u.active)) e.ownerId = 'Choose an active owner.';
  if (!isDateString(input.targetDate)) e.targetDate = 'Enter a valid target date.';
  else if (!current && input.targetDate < ctx.today) e.targetDate = 'Target date cannot be in the past.';
  assertFields(e);
  if (!audit || !item) throw new DomainError('Audit item not found.');
  assertDeptScope(ctx, audit.departmentId);

  const patch = {
    category: input.category,
    severity: input.severity,
    description: input.description.trim(),
    ownerId: input.ownerId,
    targetDate: input.targetDate,
  };
  if (!current) {
    const record: Finding = {
      ...newBase(ctx, 'finding'),
      ...patch,
      auditId: audit.id,
      itemId: item.id,
      itemCode: item.code,
      itemText: item.text,
      departmentId: audit.departmentId,
      status: 'open',
      history: [statusEvent(ctx, '', 'open', `Observation: ${resultLabel(item, audit.responses[item.id]?.result ?? '')}`)],
      closedAt: null,
    };
    ctx.db.findings.push(record);
    log(ctx, 'finding', record.id, 'created', `Raised ${record.ref} (${record.severity}) from ${audit.ref} item ${item.code}`);
    return record.id;
  }
  const changes = diff(current, patch, labeller(ctx.db));
  Object.assign(current, patch);
  touch(ctx, current);
  log(ctx, 'finding', current.id, 'updated', `Updated ${current.ref}`, changes);
  return current.id;
}

export function deriveFindingStatus(actions: CorrectiveAction[]): Exclude<FindingStatus, 'dismissed'> {
  const live = actions.filter((a) => a.status !== 'cancelled');
  if (!live.length) return 'open';
  if (live.every((a) => a.status === 'verified_closed')) return 'closed';
  if (live.every((a) => a.status === 'verified_closed' || a.status === 'pending_verification')) return 'pending_verification';
  return 'in_action';
}

export function syncFinding(ctx: Ctx, findingId: ID): void {
  const finding = must(ctx.db.findings, findingId, 'Finding');
  if (finding.status === 'dismissed') return;
  const next = deriveFindingStatus(ctx.db.actions.filter((a) => a.findingId === findingId));
  if (next === finding.status) return;
  finding.history.push(statusEvent(ctx, finding.status, next, 'Derived from corrective actions'));
  finding.status = next;
  finding.closedAt = next === 'closed' ? ctx.now : null;
  touch(ctx, finding);
  log(ctx, 'finding', finding.id, next === 'closed' ? 'closed' : 'status', `${finding.ref} is now ${next.replaceAll('_', ' ')}`);
}

export function decideFinding(ctx: Ctx, id: ID, dismiss: boolean, reason: string): void {
  need(ctx, 'finding.decide');
  const f = must(ctx.db.findings, id, 'Finding');
  if (!reason.trim()) throw new DomainError('Record the reason for this decision.');
  if (dismiss) {
    if (f.status !== 'open') throw new DomainError('Only an open finding without live actions can be dismissed. Cancel its actions first.');
    f.history.push(statusEvent(ctx, f.status, 'dismissed', reason.trim()));
    f.status = 'dismissed';
    touch(ctx, f);
    log(ctx, 'finding', id, 'rejected', `Dismissed ${f.ref}: ${reason.trim()}`);
    return;
  }
  if (f.status !== 'dismissed') throw new DomainError('Only a dismissed finding can be reinstated.');
  if (ctx.db.findings.some((o) => o.id !== id && o.auditId === f.auditId && o.itemId === f.itemId && o.status !== 'dismissed'))
    throw new DomainError('Another finding now covers this observation.');
  f.history.push(statusEvent(ctx, 'dismissed', 'open', reason.trim()));
  f.status = 'open';
  touch(ctx, f);
  log(ctx, 'finding', id, 'reinstated', `Reinstated ${f.ref}`);
  syncFinding(ctx, id);
}

export type ActionInput = Pick<
  CorrectiveAction,
  'findingId' | 'causeNote' | 'actionPlan' | 'ownerId' | 'dueDate' | 'evidenceNote' | 'evidenceRef' | 'verifierId'
>;

function assertActionOwner(ctx: Ctx, action: { ownerId: ID; findingId: ID }): void {
  need(ctx, 'action.write');
  if (ctx.user.role === 'action_owner' && action.ownerId !== ctx.user.id)
    throw new DomainError('Action owners can only work on actions assigned to them.');
  assertDeptScope(ctx, must(ctx.db.findings, action.findingId, 'Finding').departmentId);
}

export function saveAction(ctx: Ctx, input: ActionInput, id?: ID, rev?: number): ID {
  const current = id ? must(ctx.db.actions, id, 'Corrective action') : undefined;
  if (current) {
    checkRev(current, rev);
    if (!['planned', 'in_progress', 'reopened'].includes(current.status))
      throw new DomainError('This action is locked while awaiting verification or after closure.');
  }
  const findingId = current?.findingId ?? input.findingId;
  const finding = ctx.db.findings.find((f) => f.id === findingId);
  const e: Record<string, string> = {};
  if (!finding) e.findingId = 'Choose a finding.';
  else if (!current && (finding.status === 'closed' || finding.status === 'dismissed'))
    e.findingId = 'This finding is closed or dismissed.';
  if (input.causeNote.trim().length < 5) e.causeNote = 'Record the cause note.';
  if (input.actionPlan.trim().length < 5) e.actionPlan = 'Enter the action plan.';
  if (!ctx.db.users.some((u) => u.id === input.ownerId && u.active)) e.ownerId = 'Choose an active owner.';
  const verifier = ctx.db.users.find((u) => u.id === input.verifierId);
  if (!verifier?.active || !can(ctx, verifier.role)) e.verifierId = 'Choose a verifier whose role can verify.';
  if (input.ownerId && input.ownerId === input.verifierId) e.verifierId = 'The verifier must differ from the owner.';
  if (!isDateString(input.dueDate)) e.dueDate = 'Enter a valid due date.';
  else if ((!current || current.dueDate !== input.dueDate) && input.dueDate < ctx.today) e.dueDate = 'Due date cannot be in the past.';
  if (
    finding &&
    ctx.db.actions.some(
      (a) => a.id !== id && a.findingId === findingId && a.status !== 'cancelled' && a.actionPlan.trim().toLowerCase() === input.actionPlan.trim().toLowerCase(),
    )
  )
    e.actionPlan = 'This finding already has an action with the same plan.';
  assertFields(e);
  assertActionOwner(ctx, { ownerId: current?.ownerId ?? input.ownerId, findingId });

  const patch = {
    causeNote: input.causeNote.trim(),
    actionPlan: input.actionPlan.trim(),
    ownerId: input.ownerId,
    dueDate: input.dueDate,
    evidenceNote: input.evidenceNote.trim(),
    evidenceRef: input.evidenceRef.trim(),
    verifierId: input.verifierId,
  };
  if (!current) {
    const record: CorrectiveAction = {
      ...newBase(ctx, 'action'),
      ...patch,
      findingId,
      closureDecision: '',
      verificationNote: '',
      status: 'planned',
      history: [statusEvent(ctx, '', 'planned')],
      submittedAt: null,
      closedAt: null,
    };
    ctx.db.actions.push(record);
    log(ctx, 'action', record.id, 'created', `Assigned ${record.ref} for ${finding?.ref}`);
    syncFinding(ctx, findingId);
    return record.id;
  }
  const changes = diff(current, patch, labeller(ctx.db));
  Object.assign(current, patch);
  touch(ctx, current);
  log(ctx, 'action', current.id, 'updated', `Updated ${current.ref}`, changes);
  return current.id;
}

const can = (ctx: Ctx, role: keyof Ctx['db']['settings']['permissions']) => ctx.db.settings.permissions[role].includes('action.verify');

function moveAction(ctx: Ctx, a: CorrectiveAction, to: CorrectiveAction['status'], note: string, verb: string): void {
  a.history.push(statusEvent(ctx, a.status, to, note));
  a.status = to;
  touch(ctx, a);
  log(ctx, 'action', a.id, verb, `${a.ref} ${verb}${note ? `: ${note}` : ''}`);
  syncFinding(ctx, a.findingId);
}

export function startAction(ctx: Ctx, id: ID): void {
  const a = must(ctx.db.actions, id, 'Corrective action');
  assertActionOwner(ctx, a);
  if (a.status !== 'planned' && a.status !== 'reopened') throw new DomainError('Only planned or reopened actions can be started.');
  moveAction(ctx, a, 'in_progress', '', 'started');
}

export function submitAction(ctx: Ctx, id: ID, evidenceNote: string, evidenceRef: string): void {
  const a = must(ctx.db.actions, id, 'Corrective action');
  assertActionOwner(ctx, a);
  if (a.status !== 'in_progress') throw new DomainError('Start the action before submitting it for verification.');
  if (evidenceNote.trim().length < 5)
    throw new DomainError('An evidence note is required before verification.', { evidenceNote: 'Describe the evidence.' });
  a.evidenceNote = evidenceNote.trim();
  a.evidenceRef = evidenceRef.trim();
  a.submittedAt = ctx.now;
  a.closureDecision = '';
  moveAction(ctx, a, 'pending_verification', '', 'submitted');
}

export function verifyAction(ctx: Ctx, id: ID, decision: 'effective' | 'not_effective', note: string): void {
  need(ctx, 'action.verify');
  const a = must(ctx.db.actions, id, 'Corrective action');
  if (a.status !== 'pending_verification') throw new DomainError('This action is not awaiting verification.');
  if (a.ownerId === ctx.user.id) throw new DomainError('You cannot verify your own action.');
  if (ctx.user.role !== 'audit_manager' && a.verifierId !== ctx.user.id)
    throw new DomainError('Only the assigned verifier or an audit manager can decide.');
  if (note.trim().length < 5) throw new DomainError('Record a verification note.', { verificationNote: 'Required.' });
  a.closureDecision = decision;
  a.verificationNote = note.trim();
  if (decision === 'effective') {
    a.closedAt = ctx.now;
    moveAction(ctx, a, 'verified_closed', note.trim(), 'verified');
  } else {
    a.closedAt = null;
    moveAction(ctx, a, 'reopened', note.trim(), 'reopened');
  }
}

export function reopenAction(ctx: Ctx, id: ID, reason: string): void {
  need(ctx, 'action.verify');
  const a = must(ctx.db.actions, id, 'Corrective action');
  if (a.status !== 'verified_closed') throw new DomainError('Only a verified action can be reopened.');
  if (!reason.trim()) throw new DomainError('Give a reason for reopening.');
  a.closedAt = null;
  a.closureDecision = 'not_effective';
  a.verificationNote = reason.trim();
  moveAction(ctx, a, 'reopened', reason.trim(), 'reopened');
}

export function cancelAction(ctx: Ctx, id: ID, reason: string): void {
  const a = must(ctx.db.actions, id, 'Corrective action');
  assertActionOwner(ctx, a);
  if (a.status === 'verified_closed' || a.status === 'cancelled') throw new DomainError('This action can no longer be cancelled.');
  if (!reason.trim()) throw new DomainError('Give a cancellation reason.');
  moveAction(ctx, a, 'cancelled', reason.trim(), 'cancelled');
}
