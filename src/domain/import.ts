import { findConflicts, saveAudit, type AuditInput } from './actions/audits';
import { DomainError, log, makeCtx, must, need, newId, type Ctx } from './actions/core';
import { blankItem } from './actions/templates';
import { shiftDate } from './dates';
import { allItems } from './scoring';
import { RESPONSE_TYPES, type ChecklistItem, type Database, type ID, type ResponseType, type User } from './types';

export type ImportTarget = 'audits' | 'items';

export interface ImportField {
  key: string;
  label: string;
  required: boolean;
  example: string;
}

export const IMPORT_FIELDS: Record<ImportTarget, ImportField[]> = {
  audits: [
    { key: 'title', label: 'Audit title', required: true, example: 'Stores quarterly review' },
    { key: 'program', label: 'Program name or reference', required: true, example: 'PRG-001' },
    { key: 'department', label: 'Department', required: true, example: 'Stores & Dispatch' },
    { key: 'auditor', label: 'Auditor name', required: true, example: 'Karthik Selvan' },
    { key: 'reviewer', label: 'Reviewer name', required: true, example: 'Meena Raghavan' },
    { key: 'plannedDate', label: 'Planned date (YYYY-MM-DD)', required: true, example: '2027-02-10' },
    { key: 'dueDate', label: 'Due date (YYYY-MM-DD)', required: false, example: '2027-02-17' },
    { key: 'scopeNote', label: 'Scope note', required: false, example: 'Receiving and dispatch bays' },
  ],
  items: [
    { key: 'section', label: 'Section', required: true, example: 'Housekeeping' },
    { key: 'code', label: 'Item code', required: true, example: '3.1' },
    { key: 'text', label: 'Question', required: true, example: 'Are aisles clear of obstructions?' },
    { key: 'responseType', label: 'Response type', required: false, example: 'pass_fail' },
    { key: 'weight', label: 'Weight (0–100)', required: false, example: '5' },
    { key: 'required', label: 'Required (yes/no)', required: false, example: 'yes' },
  ],
};

export type Row = Record<string, string>;

export interface PreviewRow {
  line: number;
  values: Row;
  errors: string[];
}

export type Mapping = Record<string, string>;

export function autoMapping(target: ImportTarget, headers: string[]): Mapping {
  const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z]/g, '');
  return Object.fromEntries(
    IMPORT_FIELDS[target].map((f) => [f.key, headers.find((h) => norm(h) === norm(f.key) || norm(h) === norm(f.label)) ?? '']),
  );
}

export const applyMapping = (rows: Row[], mapping: Mapping): Row[] =>
  rows.map((r) => Object.fromEntries(Object.entries(mapping).map(([key, header]) => [key, header ? (r[header] ?? '').trim() : ''])));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function auditFromRow(db: Database, v: Row): AuditInput {
  const program = db.programs.find((p) => same(p.ref, v.program ?? '') || same(p.name, v.program ?? ''));
  const template = db.templates.find((t) => t.programId === program?.id && t.status === 'published' && !t.archived);
  return {
    title: v.title ?? '',
    programId: program?.id ?? '',
    templateId: template?.id ?? '',
    departmentId: db.departments.find((d) => same(d.name, v.department ?? '') || same(d.ref, v.department ?? ''))?.id ?? '',
    auditorId: db.users.find((u) => same(u.name, v.auditor ?? ''))?.id ?? '',
    reviewerId: db.users.find((u) => same(u.name, v.reviewer ?? ''))?.id ?? '',
    plannedDate: v.plannedDate ?? '',
    dueDate: v.dueDate || (/^\d{4}-\d{2}-\d{2}$/.test(v.plannedDate ?? '') ? shiftDate(v.plannedDate!, 7) : ''),
    scopeNote: v.scopeNote ?? '',
  };
}

function applyAuditRow(ctx: Ctx, v: Row): void {
  const input = auditFromRow(ctx.db, v);
  if (ctx.db.audits.some((a) => same(a.title, input.title) && a.plannedDate === input.plannedDate && a.status !== 'cancelled'))
    throw new DomainError('Duplicate: an audit with this title and planned date already exists.');
  const warnings = findConflicts(ctx.db, input).filter((c) => c.blocking);
  if (warnings.length) throw new DomainError(warnings.map((w) => w.message).join(' '));
  saveAudit(ctx, input);
}

function itemFromRow(v: Row): ChecklistItem {
  const type = (v.responseType || 'pass_fail') as ResponseType;
  if (!RESPONSE_TYPES.includes(type)) throw new DomainError(`Response type must be one of ${RESPONSE_TYPES.join(', ')}.`);
  if (type === 'numeric') throw new DomainError('Numeric items need a range; add them in the builder.');
  const weight = v.weight ? Number(v.weight) : type === 'text' ? 0 : 5;
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) throw new DomainError('Weight must be a number from 0 to 100.');
  if (type === 'text' && weight !== 0) throw new DomainError('Free-text items must have weight 0.');
  if (v.required && !/^(yes|no|true|false)$/i.test(v.required)) throw new DomainError('Required must be yes or no.');
  return { ...blankItem(v.code ?? ''), text: v.text ?? '', responseType: type, weight, required: !/^(no|false)$/i.test(v.required ?? '') };
}

function applyItemRow(ctx: Ctx, templateId: ID, v: Row): void {
  need(ctx, 'template.write');
  const t = must(ctx.db.templates, templateId, 'Checklist version');
  if (t.status !== 'draft') throw new DomainError('Items can only be imported into a draft version.');
  const item = itemFromRow(v);
  if (allItems(t.sections).some((i) => same(i.code, item.code))) throw new DomainError(`Duplicate item code ${item.code}.`);
  let section = t.sections.find((s) => same(s.title, v.section ?? ''));
  if (!section) {
    section = { id: newId('sec'), title: v.section ?? '', items: [] };
    t.sections.push(section);
  }
  section.items.push(item);
}

function applyRow(ctx: Ctx, target: ImportTarget, v: Row, templateId: ID): void {
  const missing = IMPORT_FIELDS[target].filter((f) => f.required && !v[f.key]);
  if (missing.length) throw new DomainError(`Missing ${missing.map((m) => m.label).join(', ')}.`);
  if (target === 'audits') applyAuditRow(ctx, v);
  else applyItemRow(ctx, templateId, v);
}

/** Dry run against a copy so that rows are also checked against each other. */
export function previewImport(db: Database, user: User, target: ImportTarget, rows: Row[], templateId: ID): PreviewRow[] {
  const ctx = makeCtx(structuredClone(db), user);
  return rows.map((values, i) => {
    const errors: string[] = [];
    try {
      applyRow(ctx, target, values, templateId);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      errors.push(Object.values(e.fields).length ? [...new Set(Object.values(e.fields))].join(' ') : e.message);
    }
    return { line: i + 2, values, errors };
  });
}

export function commitImport(ctx: Ctx, target: ImportTarget, rows: Row[], templateId: ID): number {
  need(ctx, 'data.import');
  if (!rows.length) throw new DomainError('There are no valid rows to import.');
  for (const v of rows) applyRow(ctx, target, v, templateId);
  log(ctx, target === 'audits' ? 'audit' : 'template', templateId || 'import', 'imported', `Imported ${rows.length} ${target === 'audits' ? 'audits' : 'checklist items'}`);
  return rows.length;
}
