import type { useRun } from '@/data/store';
import { saveFinding, suggestedTarget } from '@/domain/actions/findings';
import { todayISO } from '@/domain/dates';
import { allItems, resultLabel } from '@/domain/scoring';
import type { Database, Finding } from '@/domain/types';
import type { FormSpec, Values } from '@/ui/form';
import { toOptions, userOptions } from '../common';

export function findingForm(
  db: Database,
  run: ReturnType<typeof useRun>,
  options: { finding?: Finding; auditId?: string; itemId?: string; done?: (id: string) => void },
): FormSpec {
  const { finding, done } = options;
  const auditId = finding?.auditId ?? options.auditId ?? '';
  const audit = db.audits.find((a) => a.id === auditId);
  const departmentOwner = db.departments.find((d) => d.id === audit?.departmentId)?.ownerId ?? '';
  const eligible = db.audits.filter((a) => a.snapshot && a.status !== 'cancelled' && !a.archived);
  const itemsFor = (id: unknown) => {
    const a = db.audits.find((x) => x.id === id);
    if (!a?.snapshot) return [];
    return allItems(a.snapshot.sections)
      .filter((i) => a.responses[i.id])
      .map((i) => ({ value: i.id, label: `${i.code} ${i.text} (${resultLabel(i, a.responses[i.id]!.result)})` }));
  };
  const observationNote = audit?.responses[options.itemId ?? '']?.note ?? '';
  return {
    title: finding ? `Edit ${finding.ref}` : 'Raise finding from observation',
    submitLabel: finding ? 'Save changes' : 'Raise finding',
    wide: true,
    initial: {
      auditId,
      itemId: finding?.itemId ?? options.itemId ?? '',
      category: finding?.category ?? '',
      severity: finding?.severity ?? '',
      description: finding?.description ?? observationNote,
      ownerId: finding?.ownerId ?? departmentOwner,
      targetDate: finding?.targetDate ?? '',
    },
    fields: [
      {
        name: 'auditId',
        label: 'Audit',
        type: 'linked',
        required: true,
        disabled: !!finding || !!options.auditId,
        options: eligible.map((a) => ({ value: a.id, label: `${a.ref} ${a.title}` })),
        onSet: (id): Values => ({ itemId: '', ownerId: db.departments.find((d) => d.id === db.audits.find((a) => a.id === id)?.departmentId)?.ownerId ?? '' }),
      },
      { name: 'itemId', label: 'Audit item (with a recorded observation)', type: 'select', required: true, disabled: !!finding || !!options.itemId, options: (v) => itemsFor(v.auditId), full: true },
      { name: 'category', label: 'Category', type: 'select', required: true, options: toOptions(db.settings.categories) },
      {
        name: 'severity',
        label: 'Severity (assigned by you)',
        type: 'select',
        required: true,
        options: db.settings.severities.map((s) => ({ value: s.name, label: `${s.name} — suggests ${s.targetDays} days` })),
        help: 'Target date is suggested from the configured days and stays editable.',
        onSet: (name): Values => {
          const s = db.settings.severities.find((x) => x.name === name);
          return finding || !s ? {} : { targetDate: suggestedTarget(todayISO(), s.targetDays) };
        },
      },
      { name: 'ownerId', label: 'Owner', type: 'linked', required: true, options: userOptions(db, ['dept_owner', 'action_owner', 'audit_manager'], finding?.ownerId) },
      { name: 'targetDate', label: 'Target date', type: 'date', required: true },
      { name: 'description', label: 'Description', type: 'textarea', required: true },
    ],
    submit: (v) => {
      const result = run(
        (ctx) =>
          saveFinding(
            ctx,
            {
              auditId: String(v.auditId),
              itemId: String(v.itemId),
              category: String(v.category),
              severity: String(v.severity),
              description: String(v.description),
              ownerId: String(v.ownerId),
              targetDate: String(v.targetDate),
            },
            finding?.id,
            finding?.rev,
          ),
        finding ? 'Finding updated' : 'Finding raised',
      );
      if (result.ok) done?.(result.value);
      return result;
    },
  };
}
