import clsx from 'clsx';
import { Download, Pencil, Plus, RotateCcw, Upload } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, useStore, useUser } from '@/data/store';
import { exportBackup, quarantined, readBackup } from '@/data/repository';
import { saveDepartment, saveSettings, saveUser } from '@/domain/actions/admin';
import { formatDateTime, todayISO } from '@/domain/dates';
import { PERMISSION_LABELS } from '@/domain/permissions';
import { deptName, userName } from '@/domain/selectors';
import { PERMISSIONS, ROLE_LABELS, ROLES, type Database, type Department, type Permission, type RefKind, type Role, type Settings, type User } from '@/domain/types';
import { Badge, label, PageHeader, Panel } from '@/ui/base';
import { DataTable } from '@/ui/DataTable';
import { FormFields, useForm, type FieldDef, type FormSpec, type Values } from '@/ui/form';
import { ActivityList } from '@/ui/History';
import { download } from '@/utils/export';
import { departmentOptions, toOptions, useRecordActions, userOptions, viewFilter } from '../common';
import { ImportWizard } from './ImportWizard';

/** Save / cancel wrapper shared by the single-object settings screens. */
function SettingsForm({ title, fields, initial, patch, note }: { title: string; fields: FieldDef[]; initial: Values; patch: (v: Values, s: Settings) => Partial<Settings>; note?: string }) {
  const run = useRun();
  const settings = useDb().settings;
  const canManage = useCan('settings.manage');
  const [values, setValues] = useState(initial);
  const [error, setError] = useState('');
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  return (
    <Panel title={title}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const result = run((ctx) => saveSettings(ctx, patch(values, settings), title.toLowerCase()), 'Settings saved');
          setError(result.ok ? '' : result.error.message);
        }}
      >
        <FormFields fields={fields.map((f) => ({ ...f, disabled: !canManage }))} values={values} errors={{}} onChange={setValues} />
        {note && <p className="mt-2 text-xs text-muted">{note}</p>}
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-bad/10 px-3 py-2 text-bad">
            {error}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            className="btn"
            disabled={!dirty}
            onClick={() => {
              setValues(initial);
              setError('');
            }}
          >
            Cancel changes
          </button>
          <button type="submit" className="btn btn-primary" disabled={!dirty || !canManage}>
            Save
          </button>
        </div>
      </form>
    </Panel>
  );
}

function CompanySettings() {
  const { company, print } = useDb().settings;
  return (
    <div className="space-y-3">
      <SettingsForm
        title="Business profile"
        initial={{ ...company }}
        patch={(v) => ({
          company: { name: String(v.name), legalLine: String(v.legalLine), address: String(v.address), phone: String(v.phone), email: String(v.email), website: String(v.website) },
        })}
        note="Shown on printed and PDF reports. Use fictional details only."
        fields={[
          { name: 'name', label: 'Company name', type: 'text', required: true },
          { name: 'legalLine', label: 'Sub-heading line', type: 'text' },
          { name: 'address', label: 'Address', type: 'textarea' },
          { name: 'phone', label: 'Phone', type: 'text' },
          { name: 'email', label: 'Email', type: 'email' },
          { name: 'website', label: 'Website', type: 'text' },
        ]}
      />
      <SettingsForm
        title="Print and report layout"
        initial={{ ...print }}
        patch={(v) => ({
          print: { footer: String(v.footer), showLogo: !!v.showLogo, showSignatureLines: !!v.showSignatureLines, paper: v.paper === 'letter' ? 'letter' : 'a4' },
        })}
        fields={[
          { name: 'paper', label: 'PDF paper size', type: 'select', options: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }] },
          { name: 'showLogo', label: 'Show logo on reports', type: 'checkbox' },
          { name: 'showSignatureLines', label: 'Show signature lines', type: 'checkbox' },
          { name: 'footer', label: 'Report footer', type: 'textarea' },
        ]}
      />
    </div>
  );
}

function userForm(db: Database, run: ReturnType<typeof useRun>, user?: User): FormSpec {
  return {
    title: user ? `Edit ${user.ref}` : 'Add demo staff member',
    submitLabel: user ? 'Save changes' : 'Add staff',
    initial: { name: user?.name ?? '', email: user?.email ?? '', role: user?.role ?? '', departmentId: user?.departmentId ?? '', active: user?.active ?? true },
    fields: [
      { name: 'name', label: 'Name (fictional)', type: 'text', required: true },
      { name: 'email', label: 'Example email', type: 'email', required: true },
      { name: 'role', label: 'Demo role', type: 'select', required: true, options: ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })) },
      { name: 'departmentId', label: 'Department', type: 'linked', required: true, options: departmentOptions(db, user?.departmentId) },
      { name: 'active', label: 'Active', type: 'checkbox' },
    ],
    submit: (v) =>
      run(
        (ctx) => saveUser(ctx, { name: String(v.name), email: String(v.email), role: v.role as Role, departmentId: String(v.departmentId), active: !!v.active }, user?.id, user?.rev),
        'Staff record saved',
      ),
  };
}

function departmentForm(db: Database, run: ReturnType<typeof useRun>, department?: Department): FormSpec {
  return {
    title: department ? `Edit ${department.ref}` : 'Add department',
    submitLabel: department ? 'Save changes' : 'Add department',
    initial: { name: department?.name ?? '', site: department?.site ?? '', ownerId: department?.ownerId ?? '', active: department?.active ?? true },
    fields: [
      { name: 'name', label: 'Department name', type: 'text', required: true },
      { name: 'site', label: 'Site', type: 'select', required: true, options: toOptions(db.settings.sites) },
      { name: 'ownerId', label: 'Department owner', type: 'linked', required: true, options: userOptions(db, undefined, department?.ownerId) },
      { name: 'active', label: 'Active', type: 'checkbox' },
    ],
    submit: (v) => run((ctx) => saveDepartment(ctx, { name: String(v.name), site: String(v.site), ownerId: String(v.ownerId), active: !!v.active }, department?.id, department?.rev), 'Department saved'),
  };
}

function StaffSettings() {
  const db = useDb();
  const run = useRun();
  const { open, form } = useForm();
  const { archiveButton, dialog } = useRecordActions();
  const canManage = useCan('settings.manage');
  return (
    <>
      {canManage && (
        <button type="button" className="btn btn-primary mb-2" onClick={() => open(userForm(db, run))}>
          <Plus size={14} /> Add staff
        </button>
      )}
      <DataTable
        id="users"
        title="Staff and roles"
        rows={db.users}
        rowId={(u) => u.id}
        columns={[
          { key: 'ref', header: 'Reference', value: (u) => u.ref },
          { key: 'name', header: 'Name', value: (u) => u.name },
          { key: 'role', header: 'Demo role', value: (u) => ROLE_LABELS[u.role] },
          { key: 'dept', header: 'Department', value: (u) => deptName(db, u.departmentId) },
          { key: 'email', header: 'Example email', value: (u) => u.email },
          { key: 'active', header: 'Active', value: (u) => (u.active ? 'Yes' : 'No') },
        ]}
        filters={[{ key: 'role', label: 'Role', options: ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })), match: (u, v) => u.role === v }, viewFilter<User>()]}
        actions={(u) => (
          <span className="inline-flex gap-1">
            {canManage && (
              <button type="button" className="btn btn-sm" onClick={() => open(userForm(db, run, u))}>
                <Pencil size={13} /> Edit
              </button>
            )}
            {archiveButton('user', u)}
          </span>
        )}
      />
      {form}
      {dialog}
    </>
  );
}

function DepartmentSettings() {
  const db = useDb();
  const run = useRun();
  const { open, form } = useForm();
  const { archiveButton, deleteButton, dialog } = useRecordActions();
  const canManage = useCan('settings.manage');
  return (
    <>
      {canManage && (
        <button type="button" className="btn btn-primary mb-2" onClick={() => open(departmentForm(db, run))}>
          <Plus size={14} /> Add department
        </button>
      )}
      <DataTable
        id="departments"
        title="Departments"
        rows={db.departments}
        rowId={(d) => d.id}
        columns={[
          { key: 'ref', header: 'Reference', value: (d) => d.ref },
          { key: 'name', header: 'Department', value: (d) => d.name },
          { key: 'site', header: 'Site', value: (d) => d.site },
          { key: 'owner', header: 'Owner', value: (d) => userName(db, d.ownerId) },
          { key: 'active', header: 'Active', value: (d) => (d.active ? 'Yes' : 'No') },
        ]}
        filters={[{ key: 'site', label: 'Site', options: toOptions(db.settings.sites), match: (d, v) => d.site === v }, viewFilter<Department>()]}
        actions={(d) => (
          <span className="inline-flex gap-1">
            {canManage && (
              <button type="button" className="btn btn-sm" onClick={() => open(departmentForm(db, run, d))}>
                <Pencil size={13} /> Edit
              </button>
            )}
            {archiveButton('department', d)}
            {canManage && !db.users.some((u) => u.departmentId === d.id) && !db.programs.some((p) => p.departmentId === d.id) && deleteButton('department', d.id)}
          </span>
        )}
      />
      {form}
      {dialog}
    </>
  );
}

const lines = (v: unknown) =>
  String(v)
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

function DictionarySettings() {
  const { categories, severities, sites } = useDb().settings;
  return (
    <SettingsForm
      title="Dictionaries"
      initial={{ categories: categories.join('\n'), sites: sites.join('\n'), severities: severities.map((s) => `${s.name}: ${s.targetDays}`).join('\n') }}
      patch={(v) => ({
        categories: lines(v.categories),
        sites: lines(v.sites),
        severities: lines(v.severities).map((l) => {
          const [name, days] = l.split(':');
          return { name: (name ?? '').trim(), targetDays: days?.trim() ? Number(days) : NaN };
        }),
      })}
      note="One entry per line. Severities are written as “Name: target days”, lowest first. Existing findings keep the labels they were saved with."
      fields={[
        { name: 'categories', label: 'Finding categories', type: 'textarea' },
        { name: 'severities', label: 'Severity levels and target days', type: 'textarea' },
        { name: 'sites', label: 'Sites', type: 'textarea' },
      ]}
    />
  );
}

const KINDS: RefKind[] = ['program', 'template', 'audit', 'finding', 'action', 'report', 'department', 'user'];

function NumberingSettings() {
  const { numbering } = useDb().settings;
  return (
    <SettingsForm
      title="Numbering formats"
      initial={Object.fromEntries(KINDS.flatMap((k) => [[`${k}Prefix`, numbering[k].prefix], [`${k}Pad`, numbering[k].pad]]))}
      patch={(v, s) => ({
        numbering: Object.fromEntries(KINDS.map((k) => [k, { prefix: String(v[`${k}Prefix`]).trim(), pad: Number(v[`${k}Pad`]), next: s.numbering[k].next }])) as Settings['numbering'],
      })}
      note="Applies to new records. A number already in use is skipped, so references stay unique."
      fields={KINDS.flatMap((k): FieldDef[] => [
        { name: `${k}Prefix`, label: `${label(k)} prefix (next number ${numbering[k].next})`, type: 'text' },
        { name: `${k}Pad`, label: `${label(k)} digits`, type: 'number', min: 1, max: 8 },
      ])}
    />
  );
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function RuleSettings() {
  const { rules, schedule } = useDb().settings;
  return (
    <div className="space-y-3">
      <SettingsForm
        title="Business and approval rules"
        initial={{ ...rules }}
        patch={(v) => ({
          rules: {
            defaultPassMark: Number(v.defaultPassMark),
            defaultRatingFail: Number(v.defaultRatingFail),
            maxAuditsPerAuditorPerDay: Number(v.maxAuditsPerAuditorPerDay),
            reminderDays: Number(v.reminderDays),
            blockOwnDepartment: !!v.blockOwnDepartment,
            blockDepartmentClash: !!v.blockDepartmentClash,
            requireSeparateTemplateApprover: !!v.requireSeparateTemplateApprover,
          },
        })}
        note="Pass mark and rating threshold apply to new checklist drafts; published versions and started audits keep their own values. Verification by someone other than the owner, and review by someone other than the auditor, are always enforced."
        fields={[
          { name: 'defaultPassMark', label: 'Default pass mark (%)', type: 'number', min: 0, max: 100 },
          { name: 'defaultRatingFail', label: 'Default rating fail threshold (1–5)', type: 'number', min: 1, max: 5 },
          { name: 'maxAuditsPerAuditorPerDay', label: 'Audits per auditor per day', type: 'number', min: 1, max: 10 },
          { name: 'reminderDays', label: 'Upcoming reminder window (days)', type: 'number', min: 1, max: 60 },
          { name: 'blockOwnDepartment', label: 'Block auditors from auditing their own department', type: 'checkbox', full: true },
          { name: 'blockDepartmentClash', label: 'Block two audits of one department on the same day', type: 'checkbox', full: true },
          { name: 'requireSeparateTemplateApprover', label: 'Checklist submitter cannot publish it', type: 'checkbox', full: true },
        ]}
      />
      <SettingsForm
        title="Working days and hours"
        initial={{ startTime: schedule.startTime, endTime: schedule.endTime, blockNonWorking: schedule.blockNonWorking, ...Object.fromEntries(DAYS.map((_, i) => [`d${i}`, schedule.workingDays.includes(i)])) }}
        patch={(v) => ({
          schedule: { startTime: String(v.startTime), endTime: String(v.endTime), blockNonWorking: !!v.blockNonWorking, workingDays: DAYS.map((_, i) => i).filter((i) => v[`d${i}`]) },
        })}
        note="Non-working days are shaded on the calendar and, when blocked, cannot be scheduled."
        fields={[
          { name: 'startTime', label: 'Day starts', type: 'time' },
          { name: 'endTime', label: 'Day ends', type: 'time' },
          ...DAYS.map((d, i): FieldDef => ({ name: `d${i}`, label: d, type: 'checkbox' })),
          { name: 'blockNonWorking', label: 'Block scheduling on non-working days', type: 'checkbox', full: true },
        ]}
      />
    </div>
  );
}

function PreferenceSettings() {
  const { display, notifications, theme } = useDb().settings;
  return (
    <div className="space-y-3">
      <SettingsForm
        title="Display and formatting"
        initial={{ ...display, pageSize: String(display.pageSize), theme }}
        patch={(v) => ({
          theme: v.theme as Settings['theme'],
          display: { dateFormat: v.dateFormat as Settings['display']['dateFormat'], timeFormat: v.timeFormat as Settings['display']['timeFormat'], pageSize: Number(v.pageSize) },
        })}
        note="The app is English only. No currency settings apply to audit records."
        fields={[
          { name: 'theme', label: 'Appearance', type: 'select', options: ['light', 'dark', 'system'].map((v) => ({ value: v, label: label(v) })) },
          { name: 'dateFormat', label: 'Date format', type: 'select', options: toOptions(['dd MMM yyyy', 'dd/MM/yyyy', 'yyyy-MM-dd']) },
          { name: 'timeFormat', label: 'Time format', type: 'select', options: [{ value: '12h', label: '12 hour' }, { value: '24h', label: '24 hour' }] },
          { name: 'pageSize', label: 'Rows per table page', type: 'select', options: toOptions(['5', '10', '20', '50']) },
        ]}
      />
      <SettingsForm
        title="Notification preferences"
        initial={{ ...notifications }}
        patch={(v) => ({ notifications: { overdue: !!v.overdue, approvals: !!v.approvals, upcoming: !!v.upcoming, reopened: !!v.reopened } })}
        note="In-app reminders only. Nothing is emailed or sent anywhere."
        fields={[
          { name: 'overdue', label: 'Overdue audits and actions', type: 'checkbox' },
          { name: 'approvals', label: 'Pending approvals', type: 'checkbox' },
          { name: 'upcoming', label: 'Upcoming audits', type: 'checkbox' },
          { name: 'reopened', label: 'Reopened actions', type: 'checkbox' },
        ]}
      />
    </div>
  );
}

function PermissionSettings() {
  const settings = useDb().settings;
  const run = useRun();
  const canManage = useCan('settings.manage');
  const [matrix, setMatrix] = useState(settings.permissions);
  const dirty = JSON.stringify(matrix) !== JSON.stringify(settings.permissions);
  const toggle = (role: Role, p: Permission, on: boolean) => setMatrix({ ...matrix, [role]: on ? PERMISSIONS.filter((x) => x === p || matrix[role].includes(x)) : matrix[role].filter((x) => x !== p) });
  return (
    <Panel title="Role permission matrix" flush>
      <p className="px-3 pt-2 text-xs text-muted">Simulated frontend controls for demonstration. They are not authentication or production-grade security. All roles can read records; assignment rules (own audit, own action, own department) still apply.</p>
      <div className="overflow-x-auto p-3">
        <table className="w-full min-w-[40rem] text-xs">
          <thead className="bg-sunken">
            <tr>
              <th className="th">Permission</th>
              {ROLES.map((r) => (
                <th key={r} className="th text-center">
                  {ROLE_LABELS[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((p) => (
              <tr key={p} className="border-t border-line">
                <th scope="row" className="td text-left font-normal">
                  {PERMISSION_LABELS[p]}
                </th>
                {ROLES.map((r) => (
                  <td key={r} className="td text-center">
                    <input
                      type="checkbox"
                      aria-label={`${ROLE_LABELS[r]}: ${PERMISSION_LABELS[p]}`}
                      checked={matrix[r].includes(p)}
                      disabled={!canManage || (r === 'audit_manager' && p === 'settings.manage')}
                      onChange={(e) => toggle(r, p, e.target.checked)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-2 border-t border-line p-3">
        <button type="button" className="btn" disabled={!dirty} onClick={() => setMatrix(settings.permissions)}>
          Cancel changes
        </button>
        <button type="button" className="btn btn-primary" disabled={!dirty || !canManage} onClick={() => run((ctx) => saveSettings(ctx, { permissions: matrix }, 'permission'), 'Permissions saved')}>
          Save
        </button>
      </div>
    </Panel>
  );
}

function DataSettings() {
  const db = useDb();
  const user = useUser();
  const problem = useStore((s) => s.problem);
  const replace = useStore((s) => s.replaceDatabase);
  const reset = useStore((s) => s.resetDemo);
  const toast = useStore((s) => s.toast);
  const canExport = useCan('data.export');
  const canImport = useCan('data.import');
  // Recovery must stay reachable even if stored permissions could not be read.
  const canManage = useCan('settings.manage') || !!problem;
  const { ask, dialog } = useRecordActions();
  const [incoming, setIncoming] = useState<{ name: string; db: Database } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  const choose = async (file: File | undefined) => {
    setIncoming(null);
    setErrors([]);
    if (!file) return;
    if (file.size > 6_000_000) return setErrors(['The file is larger than 6 MB.']);
    const result = readBackup(await file.text());
    if (result.ok) setIncoming({ name: file.name, db: result.db });
    else setErrors(result.errors);
  };
  const counts = (d: Database) => `${d.programs.length} programs, ${d.templates.length} checklist versions, ${d.audits.length} audits, ${d.findings.length} findings, ${d.actions.length} actions, ${d.reports.length} reports, ${d.users.length} staff`;
  const raw = problem ? quarantined() : null;

  return (
    <div className="space-y-3">
      <Panel title="How data is kept">
        <p>Everything is stored in this browser (localStorage) on this device. Nothing is uploaded. Clearing site data erases it, other browsers and devices do not see it, and it is not encrypted, so use fictional information only.</p>
        <p className="mt-1 text-xs text-muted">Current contents: {counts(db)}. Seeded on {db.seededAt}.</p>
      </Panel>
      <Panel title="Backup and restore">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn" disabled={!canExport} onClick={() => download(`auditflow-backup-${todayISO()}.json`, exportBackup(db), 'application/json')}>
            <Download size={14} /> Export JSON backup
          </button>
          {raw && (
            <button type="button" className="btn" onClick={() => download('auditflow-unreadable-data.txt', raw, 'text/plain')}>
              <Download size={14} /> Download unreadable stored data
            </button>
          )}
          <label className={clsx('btn cursor-pointer', !canManage && 'pointer-events-none opacity-50')}>
            <Upload size={14} /> Choose backup to restore
            <input type="file" accept="application/json,.json" className="sr-only" disabled={!canManage} onChange={(e) => void choose(e.target.files?.[0])} />
          </label>
        </div>
        {errors.length > 0 && (
          <div role="alert" className="mt-3 rounded-md bg-bad/10 p-2 text-bad">
            <p className="font-medium">Restore rejected. Your current data is unchanged.</p>
            <ul className="list-disc pl-5 text-xs">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        {incoming && (
          <div className="mt-3 rounded-md border border-line p-3">
            <p className="font-medium">
              Preview of {incoming.name} <Badge tone="ok">Valid</Badge>
            </p>
            <p className="text-xs">
              {incoming.db.settings.company.name}: {counts(incoming.db)}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  ask({
                    title: 'Replace all data',
                    message: 'Every current record and setting will be replaced by the backup. Export a backup first if you may need the current data.',
                    confirmLabel: 'Replace data',
                    danger: true,
                    onConfirm: () => {
                      if (!replace(incoming.db)) return false;
                      setIncoming(null);
                      toast('success', 'Backup restored.');
                      return true;
                    },
                  })
                }
              >
                Restore this backup
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setIncoming(null)}>
                Discard
              </button>
            </div>
          </div>
        )}
      </Panel>
      {canImport && (
        <Panel title="Import records">
          <p className="mb-2 text-xs text-muted">Scheduled audits import here; checklist items import from a draft checklist version.</p>
          <button type="button" className="btn" onClick={() => setImporting(true)}>
            <Upload size={14} /> Import audits from CSV / Excel
          </button>
        </Panel>
      )}
      <Panel title="Reset demo data">
        <p className="mb-2">Removes all changes made in this browser and loads a fresh fictional data set. This cannot be undone.</p>
        <button
          type="button"
          className="btn btn-danger"
          disabled={!canManage}
          title={canManage ? undefined : `${ROLE_LABELS[user.role]} cannot reset data`}
          onClick={() =>
            ask({
              title: 'Reset demo data',
              message: 'All records and settings you have changed will be permanently discarded.',
              confirmLabel: 'Reset everything',
              danger: true,
              onConfirm: () => reset(),
            })
          }
        >
          <RotateCcw size={14} /> Reset demo data
        </button>
      </Panel>
      {importing && <ImportWizard target="audits" onClose={() => setImporting(false)} />}
      {dialog}
    </div>
  );
}

function ActivitySettings() {
  const db = useDb();
  return (
    <div className="space-y-3">
      <DataTable
        id="activity"
        title="Activity history"
        rows={db.activity}
        rowId={(a) => a.id}
        defaultSort={{ key: 'at', dir: 'desc' }}
        date={{ label: 'Date', value: (a) => a.at }}
        columns={[
          { key: 'at', header: 'When', value: (a) => a.at, render: (a) => formatDateTime(a.at, db.settings) },
          { key: 'actor', header: 'Who', value: (a) => userName(db, a.actorId) },
          { key: 'role', header: 'Role', value: (a) => ROLE_LABELS[a.role] },
          { key: 'type', header: 'Record type', value: (a) => label(a.entityType) },
          { key: 'summary', header: 'What happened', value: (a) => a.summary, wide: true },
        ]}
        filters={[
          { key: 'type', label: 'Record type', options: ['program', 'template', 'audit', 'finding', 'action', 'report', 'department', 'user', 'settings'].map((v) => ({ value: v, label: label(v) })), match: (a, v) => a.entityType === v },
          { key: 'actor', label: 'Who', options: userOptions(db), match: (a, v) => a.actorId === v },
        ]}
      />
      <Panel title="Latest changes with prior values">
        <ActivityList limit={15} />
      </Panel>
    </div>
  );
}

const SECTIONS = [
  { id: 'company', label: 'Business & print', Component: CompanySettings },
  { id: 'staff', label: 'Staff & roles', Component: StaffSettings },
  { id: 'departments', label: 'Departments', Component: DepartmentSettings },
  { id: 'dictionaries', label: 'Dictionaries', Component: DictionarySettings },
  { id: 'numbering', label: 'Numbering', Component: NumberingSettings },
  { id: 'rules', label: 'Rules & schedule', Component: RuleSettings },
  { id: 'preferences', label: 'Display & alerts', Component: PreferenceSettings },
  { id: 'permissions', label: 'Permissions', Component: PermissionSettings },
  { id: 'data', label: 'Data & backup', Component: DataSettings },
  { id: 'activity', label: 'Activity history', Component: ActivitySettings },
];

export function SettingsPage() {
  const { section = 'company' } = useParams();
  const rev = useDb().settings;
  const canManage = useCan('settings.manage');
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0]!;
  const Body = current.Component;
  return (
    <>
      <PageHeader title="Settings" crumbs={[{ label: 'Settings' }, { label: current.label }]} />
      {!canManage && <p className="mb-3 rounded-md bg-sunken px-3 py-2 text-xs">Read only: your demo role cannot change settings. Switch to Audit manager from the profile menu.</p>}
      <div className="grid items-start gap-3 lg:grid-cols-[11rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:flex-col">
          {SECTIONS.map((s) => (
            <NavLink key={s.id} to={`/settings/${s.id}`} className={clsx('whitespace-nowrap rounded-md px-3 py-1.5', s.id === current.id ? 'bg-amber-soft font-medium text-amber-ink' : 'hover:bg-sunken')}>
              {s.label}
            </NavLink>
          ))}
        </nav>
        {/* Remounts when saved settings change so forms show stored values. */}
        <div className="min-w-0" key={`${current.id}-${JSON.stringify(rev)}`}>
          <Body />
        </div>
      </div>
    </>
  );
}
