import { databaseSchema } from '../schema';
import type { BaseRecord, Database, Department, ID, Settings, User } from '../types';
import { assertFields, checkRev, type Ctx, diff, DomainError, labeller, log, must, need, newBase, touch } from './core';

export type DepartmentInput = Pick<Department, 'name' | 'site' | 'ownerId' | 'active'>;
export type UserInput = Pick<User, 'name' | 'role' | 'departmentId' | 'email' | 'active'>;

export function saveDepartment(ctx: Ctx, input: DepartmentInput, id?: ID, rev?: number): ID {
  need(ctx, 'settings.manage');
  const name = input.name.trim();
  const e: Record<string, string> = {};
  if (!name) e.name = 'Department name is required.';
  if (ctx.db.departments.some((d) => d.id !== id && d.name.toLowerCase() === name.toLowerCase())) e.name = 'This department already exists.';
  if (!input.site) e.site = 'Choose a site.';
  if (!ctx.db.users.some((u) => u.id === input.ownerId && u.active)) e.ownerId = 'Choose an owner.';
  assertFields(e);
  if (!id) {
    const record: Department = { ...newBase(ctx, 'department'), ...input, name };
    ctx.db.departments.push(record);
    log(ctx, 'department', record.id, 'created', `Added department ${name}`);
    return record.id;
  }
  const record = must(ctx.db.departments, id, 'Department');
  checkRev(record, rev);
  const changes = diff(record, { ...input, name }, labeller(ctx.db));
  Object.assign(record, input, { name });
  touch(ctx, record);
  log(ctx, 'department', id, 'updated', `Updated department ${name}`, changes);
  return id;
}

export function saveUser(ctx: Ctx, input: UserInput, id?: ID, rev?: number): ID {
  need(ctx, 'settings.manage');
  const name = input.name.trim();
  const e: Record<string, string> = {};
  if (!name) e.name = 'Name is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) e.email = 'Enter an email in name@domain.example form.';
  if (ctx.db.users.some((u) => u.id !== id && u.email.toLowerCase() === input.email.toLowerCase())) e.email = 'Another staff record uses this email.';
  if (!ctx.db.departments.some((d) => d.id === input.departmentId)) e.departmentId = 'Choose a department.';
  assertFields(e);
  const record = id ? must(ctx.db.users, id, 'Staff record') : undefined;
  if (record) {
    checkRev(record, rev);
    if (record.id === ctx.user.id && (!input.active || input.role !== record.role))
      throw new DomainError('You cannot change the role or deactivate the session you are using.');
    if (record.role === 'audit_manager' && (input.role !== 'audit_manager' || !input.active) && !ctx.db.users.some((u) => u.id !== id && u.role === 'audit_manager' && u.active))
      throw new DomainError('Keep at least one active audit manager.');
    const changes = diff(record, { ...input, name }, labeller(ctx.db));
    Object.assign(record, input, { name });
    touch(ctx, record);
    log(ctx, 'user', record.id, 'updated', `Updated staff ${name}`, changes);
    return record.id;
  }
  const created: User = { ...newBase(ctx, 'user'), ...input, name };
  ctx.db.users.push(created);
  log(ctx, 'user', created.id, 'created', `Added staff ${name}`);
  return created.id;
}

export function saveSettings(ctx: Ctx, patch: Partial<Settings>, label: string): void {
  need(ctx, 'settings.manage');
  const next: Settings = { ...ctx.db.settings, ...structuredClone(patch) };
  const parsed = databaseSchema.shape.settings.safeParse(next);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new DomainError(`Check ${issue?.path.join(' › ') || label}: ${issue?.message ?? 'invalid value'}.`);
  }
  const unique = (list: string[], what: string) => {
    if (new Set(list.map((v) => v.trim().toLowerCase())).size !== list.length || list.some((v) => !v.trim()))
      throw new DomainError(`${what} must be unique and not blank.`);
  };
  unique(next.categories, 'Categories');
  unique(next.sites, 'Sites');
  unique(next.severities.map((v) => v.name), 'Severity names');
  unique(Object.values(next.numbering).map((n) => n.prefix), 'Numbering prefixes');
  const orphan = ctx.db.departments.find((d) => !next.sites.includes(d.site));
  if (orphan) throw new DomainError(`Site "${orphan.site}" is used by ${orphan.name} and cannot be removed.`);
  if (next.schedule.startTime >= next.schedule.endTime) throw new DomainError('Working day must end after it starts.');
  if (!next.permissions.audit_manager.includes('settings.manage')) throw new DomainError('The audit manager must keep settings access.');
  if (patch.company && !next.company.name.trim()) throw new DomainError('Company name is required.');
  ctx.db.settings = next;
  log(ctx, 'settings', 'settings', 'updated', `Updated ${label} settings`);
}

/** Appearance is a personal preference, so any demo role may change it. */
export function setTheme(ctx: Ctx, theme: Settings['theme']): void {
  ctx.db.settings.theme = theme;
}

export type ArchivableKind = 'program' | 'template' | 'audit' | 'finding' | 'action' | 'report' | 'department' | 'user';

const COLLECTION = {
  program: 'programs',
  template: 'templates',
  audit: 'audits',
  finding: 'findings',
  action: 'actions',
  report: 'reports',
  department: 'departments',
  user: 'users',
} as const satisfies Record<ArchivableKind, keyof Database>;

/** Why a record may not be archived right now, or null when it may. */
export function archiveBlocker(db: Database, kind: ArchivableKind, id: ID, currentUserId: ID): string | null {
  const openAudit = (a: Database['audits'][number]) => !['approved', 'cancelled'].includes(a.status);
  switch (kind) {
    case 'program':
      return db.audits.some((a) => a.programId === id && openAudit(a)) ? 'Open audits use this program.' : null;
    case 'template': {
      const t = db.templates.find((r) => r.id === id);
      if (t?.status === 'in_review') return 'Decide the review first.';
      return db.audits.some((a) => a.templateId === id && a.status === 'scheduled') ? 'Scheduled audits use this version.' : null;
    }
    case 'audit': {
      const a = db.audits.find((r) => r.id === id);
      return a && openAudit(a) ? 'Only approved or cancelled audits can be archived.' : null;
    }
    case 'finding': {
      const f = db.findings.find((r) => r.id === id);
      return f && !['closed', 'dismissed'].includes(f.status) ? 'Only closed or dismissed findings can be archived.' : null;
    }
    case 'action': {
      const a = db.actions.find((r) => r.id === id);
      return a && !['verified_closed', 'cancelled'].includes(a.status) ? 'Only verified or cancelled actions can be archived.' : null;
    }
    case 'report':
      return db.reports.find((r) => r.id === id)?.status === 'in_review' ? 'Decide the review first.' : null;
    case 'department':
      return db.programs.some((p) => p.departmentId === id && !p.archived) || db.audits.some((a) => a.departmentId === id && openAudit(a))
        ? 'Active programs or audits use this department.'
        : null;
    case 'user':
      if (id === currentUserId) return 'You cannot archive the session you are using.';
      return db.audits.some((a) => (a.auditorId === id || a.reviewerId === id) && openAudit(a)) ||
        db.actions.some((a) => (a.ownerId === id || a.verifierId === id) && !['verified_closed', 'cancelled'].includes(a.status)) ||
        db.findings.some((f) => f.ownerId === id && !['closed', 'dismissed'].includes(f.status)) ||
        db.departments.some((d) => d.ownerId === id && !d.archived)
        ? 'This person still has open assignments.'
        : null;
  }
}

export function setArchived(ctx: Ctx, kind: ArchivableKind, ids: ID[], archived: boolean): void {
  need(ctx, kind === 'department' || kind === 'user' ? 'settings.manage' : 'record.archive');
  const list = ctx.db[COLLECTION[kind]] as BaseRecord[];
  for (const id of ids) {
    const record = must(list, id, 'Record');
    if (record.archived === archived) continue;
    if (archived) {
      const blocker = archiveBlocker(ctx.db, kind, id, ctx.user.id);
      if (blocker) throw new DomainError(`${record.ref}: ${blocker}`);
    }
    record.archived = archived;
    touch(ctx, record);
    log(ctx, kind, id, archived ? 'archived' : 'restored', `${archived ? 'Archived' : 'Restored'} ${record.ref}`);
  }
}

export type DeletableKind = 'program' | 'template' | 'report' | 'department';

export function deleteBlocker(db: Database, kind: DeletableKind, id: ID): string | null {
  switch (kind) {
    case 'program':
      return db.templates.some((t) => t.programId === id) || db.audits.some((a) => a.programId === id)
        ? 'It has checklist versions or audits. Archive it instead.'
        : null;
    case 'template': {
      const t = db.templates.find((r) => r.id === id);
      return t?.status !== 'draft' || db.audits.some((a) => a.templateId === id) ? 'Only an unused draft can be deleted.' : null;
    }
    case 'report':
      return db.reports.find((r) => r.id === id)?.status === 'draft' ? null : 'Only a draft report can be deleted.';
    case 'department':
      return db.programs.some((p) => p.departmentId === id) ||
        db.audits.some((a) => a.departmentId === id) ||
        db.users.some((u) => u.departmentId === id) ||
        db.findings.some((f) => f.departmentId === id)
        ? 'Records refer to this department. Archive it instead.'
        : null;
  }
}

export function deleteRecord(ctx: Ctx, kind: DeletableKind, id: ID): void {
  need(ctx, kind === 'program' ? 'program.write' : kind === 'template' ? 'template.write' : kind === 'report' ? 'report.write' : 'settings.manage');
  const blocker = deleteBlocker(ctx.db, kind, id);
  if (blocker) throw new DomainError(blocker);
  const list = ctx.db[COLLECTION[kind]] as BaseRecord[];
  const record = must(list, id, 'Record');
  list.splice(list.indexOf(record), 1);
  ctx.db.comments = ctx.db.comments.filter((c) => c.entityId !== id);
  log(ctx, kind, id, 'deleted', `Deleted unused ${kind} ${record.ref}`);
}
