import { allItems } from '../scoring';
import type { ChecklistItem, ID, Program, ScoringScheme, Section, TemplateVersion } from '../types';
import { assertFields, checkRev, type Ctx, diff, DomainError, labeller, log, must, need, newBase, newId, touch } from './core';

export type ProgramInput = Pick<Program, 'name' | 'departmentId' | 'objective' | 'active'>;

export function saveProgram(ctx: Ctx, input: ProgramInput, id?: ID, rev?: number): ID {
  need(ctx, 'program.write');
  const name = input.name.trim();
  const errors: Record<string, string> = {};
  if (!name) errors.name = 'Program name is required.';
  if (!ctx.db.departments.some((d) => d.id === input.departmentId)) errors.departmentId = 'Choose a department.';
  if (ctx.db.programs.some((p) => p.id !== id && p.name.trim().toLowerCase() === name.toLowerCase()))
    errors.name = 'Another program already uses this name.';
  assertFields(errors);
  const patch = { ...input, name };
  if (!id) {
    const record: Program = { ...newBase(ctx, 'program'), ...patch };
    ctx.db.programs.push(record);
    log(ctx, 'program', record.id, 'created', `Created program ${record.ref} ${name}`);
    return record.id;
  }
  const record = must(ctx.db.programs, id, 'Program');
  checkRev(record, rev);
  const changes = diff(record, patch, labeller(ctx.db));
  Object.assign(record, patch);
  touch(ctx, record);
  log(ctx, 'program', id, 'updated', `Updated program ${record.ref}`, changes);
  return id;
}

export function blankItem(code: string): ChecklistItem {
  return {
    id: newId('item'),
    code,
    text: '',
    responseType: 'pass_fail',
    weight: 5,
    required: true,
    active: true,
    noteRequiredOnFail: true,
    evidenceRequiredOnFail: false,
    min: null,
    max: null,
    showIfItemId: null,
    showIfValue: '',
  };
}

export function templateProblems(sections: Section[], scoring: ScoringScheme): string[] {
  const problems: string[] = [];
  if (!(scoring.passMark >= 0 && scoring.passMark <= 100)) problems.push('Pass mark must be between 0 and 100.');
  if (![1, 2, 3, 4].includes(scoring.ratingFailAtOrBelow)) problems.push('Rating fail threshold must be 1 to 4.');
  if (!sections.length) problems.push('Add at least one section.');
  const codes = new Set<string>();
  const items = allItems(sections);
  for (const s of sections) {
    if (!s.title.trim()) problems.push('Every section needs a title.');
    if (!s.items.length) problems.push(`Section "${s.title || 'untitled'}" has no items.`);
  }
  for (const i of items) {
    const code = i.code.trim().toLowerCase();
    if (!code) problems.push('Every item needs a code.');
    else if (codes.has(code)) problems.push(`Item code ${i.code} is used more than once.`);
    codes.add(code);
    if (!i.text.trim()) problems.push(`Item ${i.code} needs question text.`);
    if (!Number.isFinite(i.weight) || i.weight < 0 || i.weight > 100) problems.push(`Item ${i.code}: weight must be 0 to 100 points.`);
    if (i.responseType === 'text' && i.weight !== 0) problems.push(`Item ${i.code}: free-text items are unscored, so weight must be 0.`);
    if (i.responseType === 'numeric') {
      if (i.min === null && i.max === null) problems.push(`Item ${i.code}: set a minimum or maximum for the numeric range.`);
      if (i.min !== null && i.max !== null && i.min > i.max) problems.push(`Item ${i.code}: minimum exceeds maximum.`);
    }
    if (i.showIfItemId) {
      const parent = items.findIndex((p) => p.id === i.showIfItemId);
      if (parent < 0 || parent >= items.indexOf(i)) problems.push(`Item ${i.code}: a condition must refer to an earlier item.`);
      if (!i.showIfValue) problems.push(`Item ${i.code}: choose the result that shows this item.`);
    }
  }
  if (items.length && !items.some((i) => i.active && i.weight > 0 && !i.showIfItemId))
    problems.push('At least one active, unconditional item needs a weight above 0.');
  return [...new Set(problems)];
}

const openDraft = (ctx: Ctx, programId: ID) =>
  ctx.db.templates.find((t) => t.programId === programId && !t.archived && (t.status === 'draft' || t.status === 'in_review'));

const nextVersion = (ctx: Ctx, programId: ID) => 1 + Math.max(0, ...ctx.db.templates.filter((t) => t.programId === programId).map((t) => t.version));

export function createTemplate(ctx: Ctx, programId: ID, name: string): ID {
  need(ctx, 'template.write');
  const program = must(ctx.db.programs, programId, 'Program');
  if (program.archived || !program.active) throw new DomainError('The program is inactive or archived.', { programId: 'Inactive program.' });
  if (!name.trim()) throw new DomainError('Checklist name is required.', { name: 'Checklist name is required.' });
  const existing = openDraft(ctx, programId);
  if (existing) throw new DomainError(`${existing.ref} is already open for this program. Publish or archive it first.`);
  const record: TemplateVersion = {
    ...newBase(ctx, 'template'),
    programId,
    name: name.trim(),
    version: nextVersion(ctx, programId),
    status: 'draft',
    scoring: { passMark: ctx.db.settings.rules.defaultPassMark, ratingFailAtOrBelow: ctx.db.settings.rules.defaultRatingFail },
    sections: [{ id: newId('sec'), title: 'Section 1', items: [blankItem('1.1')] }],
    changeNote: '',
    submittedById: null,
    approvedById: null,
    publishedAt: null,
  };
  ctx.db.templates.push(record);
  log(ctx, 'template', record.id, 'created', `Started checklist ${record.ref} v${record.version}`);
  return record.id;
}

export interface TemplateDraft {
  name: string;
  changeNote: string;
  scoring: ScoringScheme;
  sections: Section[];
}

function editable(ctx: Ctx, id: ID): TemplateVersion {
  const t = must(ctx.db.templates, id, 'Checklist version');
  if (t.status !== 'draft') throw new DomainError('Only a draft version can be edited. Create a new version instead.');
  if (t.archived) throw new DomainError('Restore this version before editing it.');
  return t;
}

/** Drafts may be saved incomplete; full validation happens on submit. */
export function saveTemplate(ctx: Ctx, id: ID, draft: TemplateDraft, rev?: number): void {
  need(ctx, 'template.write');
  const t = editable(ctx, id);
  checkRev(t, rev);
  if (!draft.name.trim()) throw new DomainError('Checklist name is required.', { name: 'Required.' });
  if (allItems(draft.sections).some((i) => !Number.isFinite(i.weight) || i.weight < 0 || i.weight > 100))
    throw new DomainError('Item weights must be between 0 and 100 points.');
  Object.assign(t, structuredClone(draft));
  touch(ctx, t);
  log(ctx, 'template', id, 'updated', `Saved draft ${t.ref} v${t.version} (${allItems(t.sections).length} items)`);
}

export function submitTemplate(ctx: Ctx, id: ID): void {
  need(ctx, 'template.write');
  const t = editable(ctx, id);
  const problems = templateProblems(t.sections, t.scoring);
  if (problems.length) throw new DomainError(problems[0] as string);
  t.status = 'in_review';
  t.submittedById = ctx.user.id;
  touch(ctx, t);
  log(ctx, 'template', id, 'submitted', `Submitted ${t.ref} v${t.version} for review`);
}

export function decideTemplate(ctx: Ctx, id: ID, approve: boolean, note: string): void {
  need(ctx, 'template.approve');
  const t = must(ctx.db.templates, id, 'Checklist version');
  if (t.status !== 'in_review') throw new DomainError('This version is not awaiting review.');
  if (!approve) {
    if (!note.trim()) throw new DomainError('Give a reason for sending the version back.');
    t.status = 'draft';
    touch(ctx, t);
    log(ctx, 'template', id, 'rejected', `Returned ${t.ref} to draft: ${note.trim()}`);
    return;
  }
  if (ctx.db.settings.rules.requireSeparateTemplateApprover && t.submittedById === ctx.user.id)
    throw new DomainError('Business rule: the person who submitted a version cannot publish it. Switch to another approver.');
  for (const other of ctx.db.templates) {
    if (other.programId === t.programId && other.status === 'published') {
      other.status = 'retired';
      touch(ctx, other);
      log(ctx, 'template', other.id, 'retired', `Retired ${other.ref} v${other.version}, superseded by ${t.ref}`);
    }
  }
  t.status = 'published';
  t.approvedById = ctx.user.id;
  t.publishedAt = ctx.now;
  touch(ctx, t);
  log(ctx, 'template', id, 'approved', `Published ${t.ref} v${t.version}${note.trim() ? `: ${note.trim()}` : ''}`);
}

export function newVersionFrom(ctx: Ctx, sourceId: ID): ID {
  need(ctx, 'template.write');
  const source = must(ctx.db.templates, sourceId, 'Checklist version');
  const existing = openDraft(ctx, source.programId);
  if (existing) throw new DomainError(`${existing.ref} is already open for this program.`);
  const record: TemplateVersion = {
    ...newBase(ctx, 'template'),
    programId: source.programId,
    name: source.name,
    version: nextVersion(ctx, source.programId),
    status: 'draft',
    scoring: { ...source.scoring },
    sections: structuredClone(source.sections),
    changeNote: `Copied from ${source.ref} v${source.version}`,
    submittedById: null,
    approvedById: null,
    publishedAt: null,
  };
  ctx.db.templates.push(record);
  log(ctx, 'template', record.id, 'created', `Created ${record.ref} v${record.version} from ${source.ref}`);
  return record.id;
}
