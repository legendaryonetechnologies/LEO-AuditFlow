import type { useRun } from '@/data/store';
import { saveAction } from '@/domain/actions/findings';
import type { CorrectiveAction, Database } from '@/domain/types';
import type { FormSpec } from '@/ui/form';
import { userOptions } from '../common';

export function actionForm(
  db: Database,
  run: ReturnType<typeof useRun>,
  options: { action?: CorrectiveAction; copy?: boolean; findingId?: string; done?: (id: string) => void },
): FormSpec {
  const { action, copy, done } = options;
  const editing = action && !copy;
  const verifiers = db.users.filter((u) => u.active && db.settings.permissions[u.role].includes('action.verify')).map((u) => u.role);
  return {
    title: editing ? `Edit ${action.ref}` : copy ? `Duplicate ${action?.ref}` : 'Assign corrective action',
    submitLabel: editing ? 'Save changes' : 'Assign action',
    wide: true,
    initial: {
      findingId: action?.findingId ?? options.findingId ?? '',
      causeNote: action?.causeNote ?? '',
      actionPlan: action?.actionPlan ?? '',
      ownerId: action?.ownerId ?? '',
      verifierId: action?.verifierId ?? '',
      dueDate: copy ? '' : (action?.dueDate ?? db.findings.find((f) => f.id === options.findingId)?.targetDate ?? ''),
      evidenceNote: copy ? '' : (action?.evidenceNote ?? ''),
      evidenceRef: copy ? '' : (action?.evidenceRef ?? ''),
    },
    fields: [
      {
        name: 'findingId',
        label: 'Finding',
        type: 'linked',
        required: true,
        full: true,
        disabled: !!editing || !!options.findingId,
        options: db.findings
          .filter((f) => f.id === action?.findingId || (f.status !== 'closed' && f.status !== 'dismissed' && !f.archived))
          .map((f) => ({ value: f.id, label: `${f.ref} ${f.description}`, hint: f.severity })),
      },
      { name: 'causeNote', label: 'Cause note', type: 'textarea', required: true },
      { name: 'actionPlan', label: 'Action plan', type: 'textarea', required: true },
      { name: 'ownerId', label: 'Owner', type: 'linked', required: true, options: userOptions(db, ['action_owner', 'dept_owner', 'audit_manager'], action?.ownerId) },
      { name: 'verifierId', label: 'Verifier', type: 'linked', required: true, options: userOptions(db, verifiers, action?.verifierId) },
      { name: 'dueDate', label: 'Due date', type: 'date', required: true },
      { name: 'evidenceRef', label: 'Evidence reference', type: 'text' },
      { name: 'evidenceNote', label: 'Evidence note', type: 'textarea', help: 'Required before the action can be submitted for verification.' },
    ],
    submit: (v) => {
      const result = run(
        (ctx) =>
          saveAction(
            ctx,
            {
              findingId: String(v.findingId),
              causeNote: String(v.causeNote),
              actionPlan: String(v.actionPlan),
              ownerId: String(v.ownerId),
              verifierId: String(v.verifierId),
              dueDate: String(v.dueDate),
              evidenceNote: String(v.evidenceNote),
              evidenceRef: String(v.evidenceRef),
            },
            editing ? action.id : undefined,
            editing ? action.rev : undefined,
          ),
        editing ? 'Action updated' : 'Action assigned',
      );
      if (result.ok) done?.(result.value);
      return result;
    },
  };
}
