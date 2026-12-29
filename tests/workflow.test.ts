import { describe, expect, it } from 'vitest';
import { buildSeed } from '@/data/seed';
import { exportBackup, load, readBackup, DB_KEY } from '@/data/repository';
import { findConflicts, reopenAudit, reviewAudit, saveAudit, saveResponse, startAudit, submitAudit, type AuditInput } from '@/domain/actions/audits';
import { DomainError, makeCtx } from '@/domain/actions/core';
import { cancelAction, decideFinding, saveAction, saveFinding, startAction, submitAction, verifyAction } from '@/domain/actions/findings';
import { decideReport, saveReport, submitReport } from '@/domain/actions/reports';
import { blankItem, createTemplate, decideTemplate, saveProgram, saveTemplate, submitTemplate, templateProblems } from '@/domain/actions/templates';
import { setArchived } from '@/domain/actions/admin';
import { commitImport, previewImport } from '@/domain/import';
import { shiftDate, weekday } from '@/domain/dates';
import { allItems, scoreItems } from '@/domain/scoring';
import { checkIntegrity, parseDatabase } from '@/domain/schema';
import { repeatGroups } from '@/domain/selectors';
import type { ChecklistItem, Database, ItemResponse } from '@/domain/types';

const TODAY = '2026-12-28';

const item = (id: string, patch: Partial<ChecklistItem>): ChecklistItem => ({ ...blankItem(id), id, text: id, ...patch });
const answer = (itemId: string, result: string): ItemResponse => ({ itemId, result, note: '', evidenceRef: '', evidenceData: '', assessorId: 'u', updatedAt: '' });

describe('scoring', () => {
  const items = [
    item('a', { responseType: 'pass_fail', weight: 10 }),
    item('b', { responseType: 'rating_1_5', weight: 10 }),
    item('c', { responseType: 'yes_no_na', weight: 5 }),
    item('d', { responseType: 'numeric', weight: 5, min: 0, max: 2 }),
    item('e', { responseType: 'text', weight: 0 }),
    item('f', { responseType: 'pass_fail', weight: 20, showIfItemId: 'a', showIfValue: 'fail' }),
  ];

  it('computes the worked case: (10 + 6 + 0) / 25 = 64%', () => {
    const responses = { a: answer('a', 'pass'), b: answer('b', '3'), c: answer('c', 'na'), d: answer('d', '5'), e: answer('e', 'ok') };
    expect(scoreItems(items, responses)).toEqual({ earned: 16, possible: 25, percent: 64 });
  });

  it('includes a conditional item only when its trigger matches, and ignores stale hidden answers', () => {
    expect(scoreItems(items, { a: answer('a', 'pass'), f: answer('f', 'pass') }).possible).toBe(10);
    expect(scoreItems(items, { a: answer('a', 'fail'), f: answer('f', 'pass') })).toEqual({ earned: 20, possible: 30, percent: 66.67 });
  });

  it('returns no percentage when nothing is scorable', () => {
    expect(scoreItems(items, { c: answer('c', 'na') }).percent).toBeNull();
  });
});

describe('seed data', () => {
  const db = buildSeed(TODAY);

  it('passes schema and referential integrity', () => {
    expect(checkIntegrity(db)).toEqual([]);
    expect(parseDatabase(JSON.parse(JSON.stringify(db))).ok).toBe(true);
  });

  it('builds on any weekday without tripping business rules', () => {
    for (let i = 0; i < 14; i++) expect(() => buildSeed(shiftDate(TODAY, i))).not.toThrow();
  });

  it('covers the realistic states', () => {
    const states = (list: { status: string }[]) => new Set(list.map((r) => r.status));
    expect([...states(db.audits)].sort()).toEqual(['approved', 'cancelled', 'in_progress', 'returned', 'scheduled', 'submitted']);
    expect(states(db.actions)).toContain('reopened');
    expect(states(db.findings)).toContain('pending_verification');
    expect(repeatGroups(db.findings).length).toBeGreaterThan(0);
  });
});

function nextWorkingDay(db: Database, from: string): string {
  let d = from;
  while (!db.settings.schedule.workingDays.includes(weekday(d))) d = shiftDate(d, 1);
  return d;
}

describe('end-to-end journey', () => {
  const db = buildSeed(TODAY);
  const manager = db.users[0]!;
  const auditor = db.users[1]!;
  const reviewer = db.users[3]!;
  const owner = db.users[9]!;
  const m = () => makeCtx(db, manager, TODAY);
  const a = () => makeCtx(db, auditor, TODAY);
  const r = () => makeCtx(db, reviewer, TODAY);
  const o = () => makeCtx(db, owner, TODAY);
  const planned = nextWorkingDay(db, shiftDate(TODAY, 40));
  let auditId = '';
  let findingId = '';
  let actionId = '';
  let templateId = '';
  let input: AuditInput;

  it('designs and publishes a checklist, enforcing separate approval', () => {
    const programId = saveProgram(m(), { name: 'Test Program', departmentId: 'dep-0', objective: '', active: true });
    templateId = createTemplate(a(), programId, 'Test checklist');
    saveTemplate(a(), templateId, {
      name: 'Test checklist',
      changeNote: '',
      scoring: { passMark: 75, ratingFailAtOrBelow: 2 },
      sections: [{ id: 's', title: 'S', items: [item('x', { code: '1', weight: 10, evidenceRequiredOnFail: true }), item('y', { code: '2', weight: 30 })] }],
    });
    submitTemplate(a(), templateId);
    expect(() => decideTemplate(a(), templateId, true, '')).toThrow(/not permitted/);
    decideTemplate(r(), templateId, true, '');
    expect(() => saveTemplate(a(), templateId, { name: 'x', changeNote: '', scoring: { passMark: 1, ratingFailAtOrBelow: 1 }, sections: [] })).toThrow(/draft/);
    input = {
      title: 'Journey audit',
      programId,
      templateId,
      departmentId: 'dep-0',
      auditorId: auditor.id,
      reviewerId: reviewer.id,
      plannedDate: planned,
      dueDate: shiftDate(planned, 5),
      scopeNote: '',
    };
  });

  it('schedules with conflict and date checks', () => {
    expect(() => saveAudit(m(), { ...input, dueDate: shiftDate(planned, -1) })).toThrow(/before the planned/);
    expect(() => saveAudit(m(), { ...input, auditorId: reviewer.id })).toThrow(DomainError);
    auditId = saveAudit(m(), input);
    expect(findConflicts(db, input).some((c) => c.blocking && c.field === 'auditorId')).toBe(true);
    expect(() => saveAudit(m(), input)).toThrow(/capacity/);
  });

  it('records observations against a frozen snapshot and enforces conditional requirements', () => {
    startAudit(a(), auditId);
    const audit = () => db.audits.find((x) => x.id === auditId)!;
    expect(audit().snapshot?.version).toBe(1);
    saveResponse(a(), auditId, 'x', { result: 'fail', note: '', evidenceRef: '', evidenceData: '' });
    expect(() => submitAudit(a(), auditId)).toThrow(/outstanding/);
    saveResponse(a(), auditId, 'x', { result: 'fail', note: 'Gap seen', evidenceRef: 'log 1', evidenceData: '' });
    saveResponse(a(), auditId, 'y', { result: 'pass', note: '', evidenceRef: '', evidenceData: '' });
    expect(scoreItems(allItems(audit().snapshot!.sections), audit().responses).percent).toBe(75);
    submitAudit(a(), auditId);
    expect(() => saveResponse(a(), auditId, 'y', { result: 'fail', note: '', evidenceRef: '', evidenceData: '' })).toThrow();
    expect(() => reviewAudit(r(), auditId, false, '')).toThrow(/reason/);
    reviewAudit(r(), auditId, false, 'More detail');
    submitAudit(a(), auditId);
    reviewAudit(r(), auditId, true, '');
    expect(audit().status).toBe('approved');
  });

  it('raises a finding once, then verifies closure with a failed round first', () => {
    const finding = { auditId, itemId: 'x', category: 'Housekeeping', severity: 'High', description: 'Aisle blocked by pallets', ownerId: 'usr-5', targetDate: shiftDate(TODAY, 14) };
    findingId = saveFinding(a(), finding);
    expect(() => saveFinding(a(), finding)).toThrow(/already covers/);
    const action = { findingId, causeNote: 'No owner per shift', actionPlan: 'Assign shift owner', ownerId: owner.id, dueDate: shiftDate(TODAY, 10), evidenceNote: '', evidenceRef: '', verifierId: reviewer.id };
    expect(() => saveAction(m(), { ...action, verifierId: owner.id })).toThrow();
    actionId = saveAction(m(), action);
    const f = () => db.findings.find((x) => x.id === findingId)!;
    expect(f().status).toBe('in_action');
    expect(() => submitAction(o(), actionId, 'evidence', '')).toThrow(/Start/);
    startAction(o(), actionId);
    expect(() => submitAction(o(), actionId, '', '')).toThrow(/evidence note/);
    submitAction(o(), actionId, 'Photos filed', '');
    expect(f().status).toBe('pending_verification');
    expect(() => verifyAction(o(), actionId, 'effective', 'looks good')).toThrow();
    verifyAction(r(), actionId, 'not_effective', 'Still blocked');
    expect([db.actions.find((x) => x.id === actionId)!.status, f().status]).toEqual(['reopened', 'in_action']);
    startAction(o(), actionId);
    submitAction(o(), actionId, 'Second round photos', '');
    verifyAction(r(), actionId, 'effective', 'Confirmed clear');
    expect(f().status).toBe('closed');
    expect(f().closedAt).not.toBeNull();
    expect(() => decideFinding(r(), findingId, true, 'no')).toThrow();
    expect(() => cancelAction(m(), actionId, 'no')).toThrow();
  });

  it('versions and approves a report with a frozen snapshot, blocking reversal of the audit', () => {
    const report = { auditId, reviewerId: reviewer.id, periodFrom: TODAY, periodTo: shiftDate(planned, 1), includeOpenActions: true, resultSummary: 'Fictional summary of the journey audit.' };
    const id = saveReport(m(), report);
    expect(() => saveReport(m(), report)).toThrow(/already has a report/);
    submitReport(m(), id);
    decideReport(r(), id, true, '');
    const stored = db.reports.find((x) => x.id === id)!;
    expect(stored.snapshot?.score).toBe(75);
    expect(stored.snapshot?.actions).toHaveLength(1);
    expect(() => reopenAudit(r(), auditId, 'change')).toThrow(/report/);
    expect(checkIntegrity(db)).toEqual([]);
  });

  it('guards archiving and permissions', () => {
    const open = db.findings.find((f) => f.status === 'in_action')!;
    expect(() => setArchived(m(), 'finding', [open.id], true)).toThrow(/closed or dismissed/);
    expect(() => saveAudit(o(), input)).toThrow(/not permitted/);
  });

  it('previews imports with row errors and catches duplicates within one file', () => {
    const day = nextWorkingDay(db, shiftDate(TODAY, 70));
    const row = { title: 'Imported', program: 'PRG-001', department: 'Stores & Dispatch', auditor: auditor.name, reviewer: reviewer.name, plannedDate: day, dueDate: '', scopeNote: '' };
    const preview = previewImport(db, manager, 'audits', [row, row, { ...row, title: '' }], '');
    expect(preview.map((p) => p.errors.length)).toEqual([0, 1, 1]);
    const before = db.audits.length;
    commitImport(m(), 'audits', [row], '');
    expect(db.audits).toHaveLength(before + 1);
  });
});

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear = () => this.map.clear();
  getItem = (k: string) => this.map.get(k) ?? null;
  key = (i: number) => [...this.map.keys()][i] ?? null;
  removeItem = (k: string) => void this.map.delete(k);
  setItem = (k: string, v: string) => void this.map.set(k, v);
}

describe('persistence and backup', () => {
  it('seeds once and then keeps edits', () => {
    const s = new MemoryStorage();
    const first = load(s).db;
    first.settings.company.name = 'Edited';
    s.setItem(DB_KEY, JSON.stringify(first));
    expect(load(s).db.settings.company.name).toBe('Edited');
  });

  it('never overwrites unreadable stored data', () => {
    const s = new MemoryStorage();
    s.setItem(DB_KEY, '{broken');
    const result = load(s);
    expect(result.writable).toBe(false);
    expect(s.getItem(DB_KEY)).toBe('{broken');
  });

  it('rejects invalid backups and broken relationships', () => {
    const db = buildSeed(TODAY);
    expect(readBackup(exportBackup(db)).ok).toBe(true);
    expect(readBackup('nope').ok).toBe(false);
    expect(readBackup('{"app":"Other"}').ok).toBe(false);
    db.actions[0]!.findingId = 'missing';
    const result = readBackup(exportBackup(db));
    expect(result.ok ? [] : result.errors.join()).toMatch(/missing record/);
  });

  it('flags invalid checklist configuration', () => {
    const bad = templateProblems([{ id: 's', title: '', items: [item('a', { text: '', weight: -1 })] }], { passMark: 120, ratingFailAtOrBelow: 2 });
    expect(bad.length).toBeGreaterThanOrEqual(4);
  });
});
