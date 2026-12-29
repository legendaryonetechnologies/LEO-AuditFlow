import type { useRun } from '@/data/store';
import { saveReport } from '@/domain/actions/reports';
import { shiftDate } from '@/domain/dates';
import { isActionOpen } from '@/domain/selectors';
import type { Database, Report } from '@/domain/types';
import type { FormSpec, Values } from '@/ui/form';
import { userOptions } from '../common';

export function reportForm(db: Database, run: ReturnType<typeof useRun>, options: { report?: Report; auditId?: string; done?: (id: string) => void }): FormSpec {
  const { report, done } = options;
  const auditId = report?.auditId ?? options.auditId ?? '';
  const audit = db.audits.find((a) => a.id === auditId);
  const approvers = db.users.filter((u) => db.settings.permissions[u.role].includes('report.approve')).map((u) => u.role);
  const period = (id: unknown): Values => {
    const a = db.audits.find((x) => x.id === id);
    return a ? { periodFrom: shiftDate(a.plannedDate, -30), periodTo: a.plannedDate, reviewerId: a.reviewerId } : {};
  };
  return {
    title: report ? `Edit ${report.ref}` : 'Draft audit report',
    submitLabel: report ? 'Save changes' : 'Create draft',
    wide: true,
    initial: {
      auditId,
      reviewerId: report?.reviewerId ?? audit?.reviewerId ?? '',
      periodFrom: report?.periodFrom ?? (audit ? shiftDate(audit.plannedDate, -30) : ''),
      periodTo: report?.periodTo ?? audit?.plannedDate ?? '',
      includeOpenActions: report?.includeOpenActions ?? true,
      resultSummary: report?.resultSummary ?? '',
    },
    fields: [
      {
        name: 'auditId',
        label: 'Audit (approved)',
        type: 'linked',
        required: true,
        full: true,
        disabled: !!report || !!options.auditId,
        options: db.audits.filter((a) => a.status === 'approved' && !a.archived).map((a) => ({ value: a.id, label: `${a.ref} ${a.title}` })),
        onSet: period,
      },
      { name: 'reviewerId', label: 'Reviewer', type: 'linked', required: true, options: userOptions(db, approvers, report?.reviewerId) },
      { name: 'includeOpenActions', label: 'Include open actions', type: 'checkbox' },
      { name: 'periodFrom', label: 'Selected period from', type: 'date', required: true },
      { name: 'periodTo', label: 'Selected period to', type: 'date', required: true },
      { name: 'resultSummary', label: 'Result summary', type: 'textarea', required: true },
    ],
    note: (v) => {
      const ids = new Set(db.findings.filter((f) => f.auditId === v.auditId && f.status !== 'dismissed').map((f) => f.id));
      const open = db.actions.filter((a) => ids.has(a.findingId) && isActionOpen(a)).length;
      return v.auditId ? <p className="mt-2 text-xs text-muted">{open} open action(s) linked to this audit. The report version is assigned automatically.</p> : null;
    },
    submit: (v) => {
      const result = run(
        (ctx) =>
          saveReport(
            ctx,
            {
              auditId: String(v.auditId),
              reviewerId: String(v.reviewerId),
              periodFrom: String(v.periodFrom),
              periodTo: String(v.periodTo),
              includeOpenActions: !!v.includeOpenActions,
              resultSummary: String(v.resultSummary),
            },
            report?.id,
            report?.rev,
          ),
        report ? 'Report updated' : 'Report drafted',
      );
      if (result.ok) done?.(result.value);
      return result;
    },
  };
}
