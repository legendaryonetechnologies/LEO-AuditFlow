import type { useRun } from '@/data/store';
import { findConflicts, saveAudit, type AuditInput } from '@/domain/actions/audits';
import { isDateString, shiftDate } from '@/domain/dates';
import type { Audit, Database } from '@/domain/types';
import type { FormSpec, Values } from '@/ui/form';
import { departmentOptions, programOptions, userOptions } from '../common';

const toInput = (v: Values): AuditInput => ({
  title: String(v.title),
  programId: String(v.programId),
  templateId: String(v.templateId),
  departmentId: String(v.departmentId),
  auditorId: String(v.auditorId),
  reviewerId: String(v.reviewerId),
  plannedDate: String(v.plannedDate),
  dueDate: String(v.dueDate),
  scopeNote: String(v.scopeNote),
});

export function auditForm(
  db: Database,
  run: ReturnType<typeof useRun>,
  options: { audit?: Audit; copy?: boolean; plannedDate?: string; done?: (id: string) => void } = {},
): FormSpec {
  const { audit, copy, done } = options;
  const editing = audit && !copy;
  const published = (programId: unknown) => db.templates.filter((t) => t.programId === programId && t.status === 'published' && !t.archived);
  const planned = copy ? '' : (audit?.plannedDate ?? options.plannedDate ?? '');
  return {
    title: editing ? `Edit ${audit.ref}` : copy ? `Duplicate ${audit?.ref} (choose new dates)` : 'Schedule audit',
    submitLabel: editing ? 'Save changes' : 'Schedule audit',
    wide: true,
    initial: {
      title: audit?.title ?? '',
      programId: audit?.programId ?? '',
      templateId: audit ? (copy ? (published(audit.programId)[0]?.id ?? '') : audit.templateId) : '',
      departmentId: audit?.departmentId ?? '',
      auditorId: audit?.auditorId ?? '',
      reviewerId: audit?.reviewerId ?? '',
      plannedDate: planned,
      dueDate: copy ? '' : (audit?.dueDate ?? (planned ? shiftDate(planned, 7) : '')),
      scopeNote: audit?.scopeNote ?? '',
    },
    fields: [
      { name: 'title', label: 'Audit', type: 'text', required: true, full: true },
      {
        name: 'programId',
        label: 'Program',
        type: 'linked',
        required: true,
        options: programOptions(db, audit?.programId),
        onSet: (id, v): Values => ({
          templateId: published(id)[0]?.id ?? '',
          departmentId: db.programs.find((p) => p.id === id)?.departmentId ?? '',
          title: v.title || `${db.programs.find((p) => p.id === id)?.name} — review`,
        }),
      },
      {
        name: 'templateId',
        label: 'Checklist template',
        type: 'select',
        required: true,
        options: (v) => published(v.programId).map((t) => ({ value: t.id, label: `${t.ref} v${t.version} — ${t.name}` })),
        help: 'Only published versions. A copy is frozen when the audit starts.',
      },
      { name: 'departmentId', label: 'Site / department', type: 'linked', required: true, options: departmentOptions(db, audit?.departmentId) },
      { name: 'auditorId', label: 'Auditor', type: 'linked', required: true, options: userOptions(db, ['auditor', 'audit_manager'], audit?.auditorId) },
      { name: 'reviewerId', label: 'Reviewer', type: 'linked', required: true, options: userOptions(db, ['reviewer', 'audit_manager'], audit?.reviewerId) },
      {
        name: 'plannedDate',
        label: 'Planned date',
        type: 'date',
        required: true,
        onSet: (d, v): Values => (isDateString(String(d)) && (!v.dueDate || String(v.dueDate) < String(d)) ? { dueDate: shiftDate(String(d), 7) } : {}),
      },
      { name: 'dueDate', label: 'Due date', type: 'date', required: true },
      { name: 'scopeNote', label: 'Scope note', type: 'textarea' },
    ],
    note: (v) => {
      const conflicts = findConflicts(db, toInput(v), editing ? audit.id : undefined);
      if (!conflicts.length) return null;
      return (
        <ul role="status" className="mt-3 space-y-1 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
          {conflicts.map((c) => (
            <li key={c.message}>
              <strong>{c.blocking ? 'Blocking conflict: ' : 'Warning: '}</strong>
              {c.message}
            </li>
          ))}
        </ul>
      );
    },
    submit: (v) => {
      const result = run((ctx) => saveAudit(ctx, toInput(v), editing ? audit.id : undefined, editing ? audit.rev : undefined), editing ? 'Audit updated' : 'Audit scheduled');
      if (result.ok) done?.(result.value);
      return result;
    },
  };
}
