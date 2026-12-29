import { daysBetween } from './dates';
import { allItems, checklistProgress, isNonconforming, scoreItems, type Score } from './scoring';
import type { Audit, CorrectiveAction, Database, Finding, ID, Role, User } from './types';

export const userName = (db: Database, id: ID | null): string => db.users.find((u) => u.id === id)?.name ?? '—';
export const deptName = (db: Database, id: ID): string => db.departments.find((d) => d.id === id)?.name ?? '—';
export const programName = (db: Database, id: ID): string => db.programs.find((p) => p.id === id)?.name ?? '—';
export const auditRef = (db: Database, id: ID): string => db.audits.find((a) => a.id === id)?.ref ?? '—';
export const findingRef = (db: Database, id: ID): string => db.findings.find((f) => f.id === id)?.ref ?? '—';

export const auditScore = (audit: Audit): Score | null =>
  audit.snapshot ? scoreItems(allItems(audit.snapshot.sections), audit.responses) : null;

export const auditProgress = (audit: Audit) => (audit.snapshot ? checklistProgress(audit.snapshot, audit.responses) : null);

export const isFindingOpen = (f: Finding): boolean => f.status !== 'closed' && f.status !== 'dismissed';
export const isActionOpen = (a: CorrectiveAction): boolean => a.status !== 'verified_closed' && a.status !== 'cancelled';
export const isActionOverdue = (a: CorrectiveAction, today: string): boolean => isActionOpen(a) && a.dueDate < today;
export const isFindingOverdue = (f: Finding, today: string): boolean => isFindingOpen(f) && f.targetDate < today;
export const isAuditOverdue = (a: Audit, today: string): boolean =>
  ['scheduled', 'in_progress', 'returned'].includes(a.status) && a.dueDate < today;

export interface RepeatGroup {
  key: string;
  departmentId: ID;
  category: string;
  findings: Finding[];
  auditCount: number;
}

/** Repeat issue: same department and category raised by two or more different audits. */
export function repeatGroups(findings: Finding[]): RepeatGroup[] {
  const map = new Map<string, Finding[]>();
  for (const f of findings) {
    if (f.status === 'dismissed') continue;
    const key = `${f.departmentId}|${f.category}`;
    map.set(key, [...(map.get(key) ?? []), f]);
  }
  return [...map.entries()]
    .map(([key, list]) => ({
      key,
      departmentId: list[0]!.departmentId,
      category: list[0]!.category,
      findings: list,
      auditCount: new Set(list.map((f) => f.auditId)).size,
    }))
    .filter((g) => g.auditCount >= 2)
    .sort((a, b) => b.findings.length - a.findings.length);
}

export const repeatFindingIds = (findings: Finding[]): Set<ID> => new Set(repeatGroups(findings).flatMap((g) => g.findings.map((f) => f.id)));

/** Days from a finding being raised to verified closure. */
export const closureDays = (f: Finding): number | null => (f.closedAt ? daysBetween(f.createdAt, f.closedAt) : null);

export function nonconformingItems(audit: Audit) {
  if (!audit.snapshot) return [];
  const scoring = audit.snapshot.scoring;
  return allItems(audit.snapshot.sections).filter((i) => {
    const r = audit.responses[i.id];
    return !!r && isNonconforming(i, r.result, scoring);
  });
}

export interface Task {
  id: string;
  kind: 'overdue' | 'approval' | 'upcoming' | 'reopened';
  title: string;
  detail: string;
  date: string;
  path: string;
  /** Whether the current role can act on it. */
  mine: boolean;
}

/** Work queue and notifications, derived from records so they never go stale. */
export function buildTasks(db: Database, user: User, today: string): Task[] {
  const tasks: Task[] = [];
  const role: Role = user.role;
  const allowed = db.settings.permissions[role];
  const manager = role === 'audit_manager';
  const active = <T extends { archived: boolean }>(list: T[]) => list.filter((r) => !r.archived);

  for (const t of active(db.templates)) {
    if (t.status === 'in_review')
      tasks.push({ id: `tpl-${t.id}`, kind: 'approval', title: `${t.ref} v${t.version} awaiting publication`, detail: t.name, date: t.updatedAt.slice(0, 10), path: `/templates/${t.id}`, mine: allowed.includes('template.approve') });
  }
  for (const a of active(db.audits)) {
    if (a.status === 'submitted')
      tasks.push({ id: `aud-${a.id}`, kind: 'approval', title: `${a.ref} awaiting review`, detail: a.title, date: (a.submittedAt ?? a.updatedAt).slice(0, 10), path: `/audits/${a.id}`, mine: allowed.includes('audit.review') && a.auditorId !== user.id });
    if (isAuditOverdue(a, today))
      tasks.push({ id: `audo-${a.id}`, kind: 'overdue', title: `${a.ref} audit is past due`, detail: a.title, date: a.dueDate, path: `/audits/${a.id}`, mine: manager || a.auditorId === user.id });
    else if (a.status === 'scheduled' && daysBetween(today, a.plannedDate) >= 0 && daysBetween(today, a.plannedDate) <= db.settings.rules.reminderDays)
      tasks.push({ id: `audu-${a.id}`, kind: 'upcoming', title: `${a.ref} planned soon`, detail: a.title, date: a.plannedDate, path: `/audits/${a.id}`, mine: manager || a.auditorId === user.id });
  }
  for (const c of active(db.actions)) {
    const finding = db.findings.find((f) => f.id === c.findingId);
    const owns = manager || c.ownerId === user.id || (role === 'dept_owner' && finding?.departmentId === user.departmentId);
    if (c.status === 'pending_verification')
      tasks.push({ id: `ver-${c.id}`, kind: 'approval', title: `${c.ref} awaiting verification`, detail: c.actionPlan, date: (c.submittedAt ?? c.updatedAt).slice(0, 10), path: `/actions/${c.id}`, mine: allowed.includes('action.verify') && c.ownerId !== user.id && (manager || c.verifierId === user.id) });
    if (c.status === 'reopened')
      tasks.push({ id: `reo-${c.id}`, kind: 'reopened', title: `${c.ref} reopened after verification`, detail: c.verificationNote, date: c.updatedAt.slice(0, 10), path: `/actions/${c.id}`, mine: owns });
    if (isActionOverdue(c, today))
      tasks.push({ id: `acto-${c.id}`, kind: 'overdue', title: `${c.ref} action is overdue`, detail: c.actionPlan, date: c.dueDate, path: `/actions/${c.id}`, mine: owns });
  }
  for (const r of active(db.reports)) {
    if (r.status === 'in_review')
      tasks.push({ id: `rpt-${r.id}`, kind: 'approval', title: `${r.ref} report awaiting approval`, detail: r.resultSummary, date: r.updatedAt.slice(0, 10), path: `/reports/${r.id}`, mine: allowed.includes('report.approve') });
  }
  return tasks.sort((a, b) => a.date.localeCompare(b.date));
}

export function visibleNotifications(db: Database, user: User, today: string): Task[] {
  const prefs = db.settings.notifications;
  const enabled = { overdue: prefs.overdue, approval: prefs.approvals, upcoming: prefs.upcoming, reopened: prefs.reopened };
  return buildTasks(db, user, today).filter((t) => t.mine && enabled[t.kind]);
}
