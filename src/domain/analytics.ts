import { format, parseISO } from 'date-fns';
import { auditScore, deptName, isActionOpen, isActionOverdue, programName, repeatFindingIds, userName } from './selectors';
import { round2 } from './scoring';
import type { Audit, CorrectiveAction, Database, Finding } from './types';

export interface Selection {
  from: string;
  to: string;
  department: string;
  program: string;
  category: string;
  search: string;
}

export const EMPTY_SELECTION: Selection = { from: '', to: '', department: '', program: '', category: '', search: '' };

export interface Selected {
  audits: Audit[];
  findings: Finding[];
  actions: CorrectiveAction[];
  repeats: Set<string>;
}

/**
 * One selection drives every figure: audits by planned date, department, program and
 * search; findings raised by those audits; actions on those findings.
 */
export function select(db: Database, s: Selection): Selected {
  const q = s.search.trim().toLowerCase();
  const audits = db.audits.filter(
    (a) =>
      !a.archived &&
      (!s.from || a.plannedDate >= s.from) &&
      (!s.to || a.plannedDate <= s.to) &&
      (!s.department || a.departmentId === s.department) &&
      (!s.program || a.programId === s.program) &&
      (!q || `${a.ref} ${a.title} ${deptName(db, a.departmentId)} ${userName(db, a.auditorId)}`.toLowerCase().includes(q)),
  );
  const auditIds = new Set(audits.map((a) => a.id));
  const findings = db.findings.filter((f) => !f.archived && auditIds.has(f.auditId) && f.status !== 'dismissed' && (!s.category || f.category === s.category));
  const findingIds = new Set(findings.map((f) => f.id));
  const actions = db.actions.filter((a) => !a.archived && findingIds.has(a.findingId) && a.status !== 'cancelled');
  return { audits, findings, actions, repeats: repeatFindingIds(findings) };
}

export const average = (values: number[]): number | null => (values.length ? round2(values.reduce((a, b) => a + b, 0) / values.length) : null);

export const actionTurnaround = (a: CorrectiveAction): number | null =>
  a.closedAt ? Math.round((Date.parse(a.closedAt) - Date.parse(a.createdAt)) / 86_400_000) : null;

export interface Metrics {
  scheduled: number;
  auditTotal: number;
  approved: number;
  completion: number | null;
  findings: number;
  overdueActions: number;
  openActions: number;
  verified: number;
  repeats: number;
  averageScore: number | null;
  averageTurnaround: number | null;
}

export function metrics(sel: Selected, today: string): Metrics {
  const live = sel.audits.filter((a) => a.status !== 'cancelled');
  const approved = live.filter((a) => a.status === 'approved');
  return {
    scheduled: live.filter((a) => a.status === 'scheduled').length,
    auditTotal: live.length,
    approved: approved.length,
    completion: live.length ? round2((approved.length / live.length) * 100) : null,
    findings: sel.findings.length,
    overdueActions: sel.actions.filter((a) => isActionOverdue(a, today)).length,
    openActions: sel.actions.filter(isActionOpen).length,
    verified: sel.actions.filter((a) => a.status === 'verified_closed').length,
    repeats: sel.repeats.size,
    averageScore: average(approved.map((a) => auditScore(a)?.percent).filter((n): n is number => n != null)),
    averageTurnaround: average(sel.actions.map(actionTurnaround).filter((n): n is number => n !== null)),
  };
}

export function countBy<T>(list: T[], key: (item: T) => string): { name: string; value: number }[] {
  const map = new Map<string, number>();
  for (const item of list) map.set(key(item), (map.get(key(item)) ?? 0) + 1);
  return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

/** Findings raised and actions verified per calendar month, with empty months kept. */
export function monthlyFlow(sel: Selected): { month: string; key: string; raised: number; verified: number }[] {
  const stamps = [...sel.findings.map((f) => f.createdAt), ...sel.actions.flatMap((a) => (a.closedAt ? [a.closedAt] : []))].map((s) => s.slice(0, 7)).sort();
  if (!stamps.length) return [];
  const out = [];
  let cursor = parseISO(`${stamps[0]}-01`);
  const last = stamps[stamps.length - 1]!;
  while (format(cursor, 'yyyy-MM') <= last) {
    const key = format(cursor, 'yyyy-MM');
    out.push({
      key,
      month: format(cursor, 'MMM yy'),
      raised: sel.findings.filter((f) => f.createdAt.startsWith(key)).length,
      verified: sel.actions.filter((a) => a.closedAt?.startsWith(key)).length,
    });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }
  return out;
}

export const GROUPINGS = ['department', 'program', 'auditor', 'month'] as const;
export type Grouping = (typeof GROUPINGS)[number];

export interface GroupRow {
  key: string;
  name: string;
  audits: number;
  approved: number;
  score: number | null;
  findings: number;
  openActions: number;
  overdue: number;
  verified: number;
  turnaround: number | null;
}

export function groupRows(db: Database, sel: Selected, grouping: Grouping, today: string): GroupRow[] {
  const keyOf = (a: Audit) =>
    grouping === 'department' ? a.departmentId : grouping === 'program' ? a.programId : grouping === 'auditor' ? a.auditorId : a.plannedDate.slice(0, 7);
  const nameOf = (key: string) =>
    grouping === 'department' ? deptName(db, key) : grouping === 'program' ? programName(db, key) : grouping === 'auditor' ? userName(db, key) : format(parseISO(`${key}-01`), 'MMM yyyy');
  const keys = [...new Set(sel.audits.map(keyOf))].sort();
  return keys.map((key) => {
    const audits = sel.audits.filter((a) => keyOf(a) === key);
    const ids = new Set(audits.map((a) => a.id));
    const findings = sel.findings.filter((f) => ids.has(f.auditId));
    const fids = new Set(findings.map((f) => f.id));
    const m = metrics({ audits, findings, actions: sel.actions.filter((a) => fids.has(a.findingId)), repeats: sel.repeats }, today);
    return {
      key,
      name: nameOf(key),
      audits: m.auditTotal,
      approved: m.approved,
      score: m.averageScore,
      findings: m.findings,
      openActions: m.openActions,
      overdue: m.overdueActions,
      verified: m.verified,
      turnaround: m.averageTurnaround,
    };
  });
}
