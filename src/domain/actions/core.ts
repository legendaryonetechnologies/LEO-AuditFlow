import { nowISO, todayISO } from '../dates';
import type { Activity, BaseRecord, Database, EntityType, ID, Permission, RefKind, StatusEvent, User } from '../types';

export class DomainError extends Error {
  readonly fields: Record<string, string>;
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'DomainError';
    this.fields = fields;
  }
}

export interface Ctx {
  db: Database;
  user: User;
  now: string;
  today: string;
}

export const makeCtx = (db: Database, user: User, today = todayISO(), now = nowISO()): Ctx => ({ db, user, now, today });

let counter = 0;
export function newId(prefix: string): ID {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const can = (db: Database, user: User, permission: Permission): boolean => db.settings.permissions[user.role].includes(permission);

export function need(ctx: Ctx, permission: Permission): void {
  if (!can(ctx.db, ctx.user, permission)) throw new DomainError('Your current demo role is not permitted to do this.');
}

export function must<T extends { id: ID }>(list: T[], id: ID, label: string): T {
  const found = list.find((r) => r.id === id);
  if (!found) throw new DomainError(`${label} was not found.`);
  return found;
}

export function assertFields(errors: Record<string, string>): void {
  const keys = Object.keys(errors);
  if (keys.length) throw new DomainError(errors[keys[0] as string] ?? 'Check the highlighted fields.', errors);
}

const REF_COLLECTIONS: Record<RefKind, (db: Database) => { ref: string }[]> = {
  program: (d) => d.programs,
  template: (d) => d.templates,
  audit: (d) => d.audits,
  finding: (d) => d.findings,
  action: (d) => d.actions,
  report: (d) => d.reports,
  department: (d) => d.departments,
  user: (d) => d.users,
};

export function nextRef(ctx: Ctx, kind: RefKind): string {
  const cfg = ctx.db.settings.numbering[kind];
  const taken = new Set(REF_COLLECTIONS[kind](ctx.db).map((r) => r.ref.toLowerCase()));
  let n = cfg.next;
  let ref = '';
  do {
    ref = `${cfg.prefix}${String(n++).padStart(cfg.pad, '0')}`;
  } while (taken.has(ref.toLowerCase()));
  cfg.next = n;
  return ref;
}

export function newBase(ctx: Ctx, kind: RefKind): BaseRecord {
  return { id: newId(kind), ref: nextRef(ctx, kind), createdAt: ctx.now, updatedAt: ctx.now, rev: 1, archived: false };
}

export function touch(ctx: Ctx, record: BaseRecord): void {
  record.updatedAt = ctx.now;
  record.rev += 1;
}

export function checkRev(record: BaseRecord, expected: number | undefined): void {
  if (expected !== undefined && record.rev !== expected)
    throw new DomainError('This record changed after you opened the form. Close it and reopen to edit the latest version.');
}

export function log(ctx: Ctx, entityType: EntityType, entityId: ID, verb: string, summary: string, changes: Activity['changes'] = []): void {
  ctx.db.activity.unshift({ id: newId('act'), at: ctx.now, actorId: ctx.user.id, role: ctx.user.role, entityType, entityId, verb, summary, changes });
  if (ctx.db.activity.length > 1500) ctx.db.activity.length = 1500;
}

export function statusEvent(ctx: Ctx, from: string, to: string, note = ''): StatusEvent {
  return { at: ctx.now, byId: ctx.user.id, from, to, note };
}

/** Field-level before/after values, stored with the activity entry as a revision. */
export function diff<T extends object>(before: T, patch: Partial<T>, label: (field: string, value: unknown) => string): Activity['changes'] {
  return (Object.keys(patch) as (keyof T & string)[])
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(patch[k]))
    .map((k) => ({ field: k, from: label(k, before[k]), to: label(k, patch[k]) }));
}

export function labeller(db: Database) {
  return (_field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return '(blank)';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'object') return 'updated';
    const s = String(value);
    const named =
      db.users.find((u) => u.id === s)?.name ??
      db.departments.find((d) => d.id === s)?.name ??
      db.programs.find((p) => p.id === s)?.name ??
      db.templates.find((t) => t.id === s)?.ref;
    return named ?? s;
  };
}

export function addComment(ctx: Ctx, entityType: EntityType, entityId: ID, text: string): void {
  const body = text.trim();
  if (!body) throw new DomainError('Write a comment first.');
  if (body.length > 1000) throw new DomainError('Comments are limited to 1000 characters.');
  ctx.db.comments.push({ id: newId('com'), entityType, entityId, at: ctx.now, authorId: ctx.user.id, text: body });
  log(ctx, entityType, entityId, 'commented', 'Added a comment');
}
