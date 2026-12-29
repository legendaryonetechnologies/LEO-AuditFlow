import { z } from 'zod';
import { PERMISSIONS, RESPONSE_TYPES, ROLES, SCHEMA_VERSION, type Database } from './types';

const str = z.string();
const num = z.number().finite();
const bool = z.boolean();
const role = z.enum(ROLES);
const permission = z.enum(PERMISSIONS);

const base = { id: str.min(1), ref: str.min(1), createdAt: str, updatedAt: str, rev: num, archived: bool };
const statusEvent = z.object({ at: str, byId: str, from: str, to: str, note: str });

const item = z.object({
  id: str.min(1),
  code: str,
  text: str,
  responseType: z.enum(RESPONSE_TYPES),
  weight: num.min(0).max(100),
  required: bool,
  active: bool,
  noteRequiredOnFail: bool,
  evidenceRequiredOnFail: bool,
  min: num.nullable(),
  max: num.nullable(),
  showIfItemId: str.nullable(),
  showIfValue: str,
});
const section = z.object({ id: str.min(1), title: str, items: z.array(item) });
const scoring = z.object({ passMark: num.min(0).max(100), ratingFailAtOrBelow: num.min(1).max(5) });

const snapshot = z.object({
  templateId: str,
  templateRef: str,
  name: str,
  version: num,
  scoring,
  sections: z.array(section),
  takenAt: str,
});

const response = z.object({ itemId: str, result: str, note: str, evidenceRef: str, evidenceData: str, assessorId: str, updatedAt: str });

const reportSnapshot = z.object({
  takenAt: str,
  auditRef: str,
  auditTitle: str,
  programName: str,
  departmentName: str,
  site: str,
  auditorName: str,
  reviewerName: str,
  templateLabel: str,
  auditDate: str,
  score: num.nullable(),
  passMark: num,
  answered: num,
  total: num,
  sections: z.array(
    z.object({ title: str, score: num.nullable(), items: z.array(z.object({ code: str, text: str, result: str, note: str, evidenceRef: str })) }),
  ),
  findings: z.array(z.object({ ref: str, category: str, severity: str, description: str, status: str, owner: str, targetDate: str })),
  actions: z.array(z.object({ ref: str, findingRef: str, plan: str, owner: str, dueDate: str, status: str })),
});

const numbering = z.object({ prefix: str.min(1), pad: num.int().min(1).max(8), next: num.int().min(1) });

const settings = z.object({
  company: z.object({ name: str, legalLine: str, address: str, phone: str, email: str, website: str }),
  numbering: z.object({
    program: numbering,
    template: numbering,
    audit: numbering,
    finding: numbering,
    action: numbering,
    report: numbering,
    department: numbering,
    user: numbering,
  }),
  categories: z.array(str.min(1)).min(1),
  severities: z.array(z.object({ name: str.min(1), targetDays: num.int().min(0) })).min(1),
  sites: z.array(str.min(1)).min(1),
  rules: z.object({
    defaultPassMark: num.min(0).max(100),
    defaultRatingFail: num.int().min(1).max(5),
    maxAuditsPerAuditorPerDay: num.int().min(1).max(10),
    blockOwnDepartment: bool,
    blockDepartmentClash: bool,
    reminderDays: num.int().min(1).max(60),
    requireSeparateTemplateApprover: bool,
  }),
  schedule: z.object({ workingDays: z.array(num.int().min(0).max(6)).min(1), startTime: str, endTime: str, blockNonWorking: bool }),
  notifications: z.object({ overdue: bool, approvals: bool, upcoming: bool, reopened: bool }),
  print: z.object({ footer: str, showLogo: bool, showSignatureLines: bool, paper: z.enum(['a4', 'letter']) }),
  display: z.object({
    dateFormat: z.enum(['dd MMM yyyy', 'dd/MM/yyyy', 'yyyy-MM-dd']),
    timeFormat: z.enum(['12h', '24h']),
    pageSize: num.int().min(5).max(100),
  }),
  theme: z.enum(['light', 'dark', 'system']),
  permissions: z.object({
    audit_manager: z.array(permission),
    auditor: z.array(permission),
    dept_owner: z.array(permission),
    action_owner: z.array(permission),
    reviewer: z.array(permission),
  }),
});

const actionStatus = z.enum(['planned', 'in_progress', 'pending_verification', 'verified_closed', 'reopened', 'cancelled']);

export const databaseSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  seededAt: str,
  users: z.array(z.object({ ...base, name: str.min(1), role, departmentId: str, email: str, active: bool })).min(1),
  departments: z.array(z.object({ ...base, name: str.min(1), site: str, ownerId: str, active: bool })),
  programs: z.array(z.object({ ...base, name: str.min(1), departmentId: str, objective: str, active: bool })),
  templates: z.array(
    z.object({
      ...base,
      programId: str,
      name: str,
      version: num.int().min(1),
      status: z.enum(['draft', 'in_review', 'published', 'retired']),
      scoring,
      sections: z.array(section),
      changeNote: str,
      submittedById: str.nullable(),
      approvedById: str.nullable(),
      publishedAt: str.nullable(),
    }),
  ),
  audits: z.array(
    z.object({
      ...base,
      title: str,
      programId: str,
      templateId: str,
      departmentId: str,
      auditorId: str,
      reviewerId: str,
      plannedDate: str,
      dueDate: str,
      scopeNote: str,
      status: z.enum(['scheduled', 'in_progress', 'submitted', 'returned', 'approved', 'cancelled']),
      history: z.array(statusEvent),
      snapshot: snapshot.nullable(),
      responses: z.record(str, response),
      startedAt: str.nullable(),
      submittedAt: str.nullable(),
      approvedAt: str.nullable(),
    }),
  ),
  findings: z.array(
    z.object({
      ...base,
      auditId: str,
      itemId: str,
      itemCode: str,
      itemText: str,
      category: str,
      severity: str,
      description: str,
      ownerId: str,
      departmentId: str,
      targetDate: str,
      status: z.enum(['open', 'in_action', 'pending_verification', 'closed', 'dismissed']),
      history: z.array(statusEvent),
      closedAt: str.nullable(),
    }),
  ),
  actions: z.array(
    z.object({
      ...base,
      findingId: str,
      causeNote: str,
      actionPlan: str,
      ownerId: str,
      dueDate: str,
      evidenceNote: str,
      evidenceRef: str,
      verifierId: str,
      closureDecision: z.enum(['', 'effective', 'not_effective']),
      verificationNote: str,
      status: actionStatus,
      history: z.array(statusEvent),
      submittedAt: str.nullable(),
      closedAt: str.nullable(),
    }),
  ),
  reports: z.array(
    z.object({
      ...base,
      auditId: str,
      reviewerId: str,
      version: num.int().min(1),
      periodFrom: str,
      periodTo: str,
      includeOpenActions: bool,
      resultSummary: str,
      status: z.enum(['draft', 'in_review', 'approved', 'rejected', 'superseded']),
      approvedDate: str.nullable(),
      reviewNote: str,
      history: z.array(statusEvent),
      snapshot: reportSnapshot.nullable(),
    }),
  ),
  comments: z.array(z.object({ id: str, entityType: str, entityId: str, at: str, authorId: str, text: str })),
  activity: z.array(
    z.object({
      id: str,
      at: str,
      actorId: str,
      role,
      entityType: str,
      entityId: str,
      verb: str,
      summary: str,
      changes: z.array(z.object({ field: str, from: str, to: str })),
    }),
  ),
  settings,
});

/** Referential and uniqueness checks that the shape schema cannot express. */
export function checkIntegrity(db: Database): string[] {
  const errors: string[] = [];
  const ids = (list: { id: string }[]) => new Set(list.map((r) => r.id));
  const users = ids(db.users);
  const departments = ids(db.departments);
  const programs = ids(db.programs);
  const templates = ids(db.templates);
  const audits = ids(db.audits);
  const findings = ids(db.findings);

  const need = (set: Set<string>, id: string, what: string) => {
    if (!set.has(id)) errors.push(`${what} points to a missing record (${id || 'blank'})`);
  };

  const collections: [string, { id: string; ref: string }[]][] = [
    ['users', db.users],
    ['departments', db.departments],
    ['programs', db.programs],
    ['templates', db.templates],
    ['audits', db.audits],
    ['findings', db.findings],
    ['actions', db.actions],
    ['reports', db.reports],
  ];
  for (const [name, list] of collections) {
    const seenId = new Set<string>();
    const seenRef = new Set<string>();
    for (const r of list) {
      if (seenId.has(r.id)) errors.push(`Duplicate id in ${name}: ${r.id}`);
      if (seenRef.has(r.ref.toLowerCase())) errors.push(`Duplicate reference in ${name}: ${r.ref}`);
      seenId.add(r.id);
      seenRef.add(r.ref.toLowerCase());
    }
  }

  db.users.forEach((u) => need(departments, u.departmentId, `User ${u.ref} department`));
  db.departments.forEach((d) => need(users, d.ownerId, `Department ${d.ref} owner`));
  db.programs.forEach((p) => need(departments, p.departmentId, `Program ${p.ref} department`));
  db.templates.forEach((t) => need(programs, t.programId, `Template ${t.ref} program`));
  db.audits.forEach((a) => {
    need(programs, a.programId, `Audit ${a.ref} program`);
    need(templates, a.templateId, `Audit ${a.ref} template`);
    need(departments, a.departmentId, `Audit ${a.ref} department`);
    need(users, a.auditorId, `Audit ${a.ref} auditor`);
    need(users, a.reviewerId, `Audit ${a.ref} reviewer`);
    if (['in_progress', 'submitted', 'approved', 'returned'].includes(a.status) && !a.snapshot)
      errors.push(`Audit ${a.ref} has started but has no checklist snapshot`);
  });
  db.findings.forEach((f) => {
    need(audits, f.auditId, `Finding ${f.ref} audit`);
    need(users, f.ownerId, `Finding ${f.ref} owner`);
    need(departments, f.departmentId, `Finding ${f.ref} department`);
  });
  db.actions.forEach((a) => {
    need(findings, a.findingId, `Action ${a.ref} finding`);
    need(users, a.ownerId, `Action ${a.ref} owner`);
    need(users, a.verifierId, `Action ${a.ref} verifier`);
  });
  db.reports.forEach((r) => {
    need(audits, r.auditId, `Report ${r.ref} audit`);
    need(users, r.reviewerId, `Report ${r.ref} reviewer`);
    if (r.status === 'approved' && !r.snapshot) errors.push(`Report ${r.ref} is approved but has no snapshot`);
  });
  return errors;
}

export type ParseResult = { ok: true; db: Database } | { ok: false; errors: string[] };

export function parseDatabase(input: unknown): ParseResult {
  const result = databaseSchema.safeParse(input);
  if (!result.success) {
    return { ok: false, errors: result.error.issues.slice(0, 20).map((i) => `${i.path.join('.') || 'file'}: ${i.message}`) };
  }
  // The schema mirrors the Database type field for field.
  const db = result.data as Database;
  const errors = checkIntegrity(db);
  return errors.length ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, db };
}
