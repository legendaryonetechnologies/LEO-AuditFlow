import { Copy, Pencil, Plus } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, type RunResult } from '@/data/store';
import { createTemplate, saveProgram } from '@/domain/actions/templates';
import { formatDate } from '@/domain/dates';
import { allItems } from '@/domain/scoring';
import { deptName } from '@/domain/selectors';
import type { Database, Program } from '@/domain/types';
import { Badge, Details, Empty, PageHeader, Panel, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm, type FormSpec, type Values } from '@/ui/form';
import { HistoryTabs } from '@/ui/History';
import { departmentOptions, NotFound, programOptions, useRecordActions, viewFilter } from '../common';

type Run = ReturnType<typeof useRun>;

function programForm(db: Database, run: Run, program?: Program, copy = false, done?: (id: string) => void): FormSpec {
  const editing = program && !copy;
  return {
    title: editing ? `Edit ${program.ref}` : copy ? 'Duplicate program' : 'New audit program',
    submitLabel: editing ? 'Save changes' : 'Create program',
    initial: {
      name: program ? (copy ? `${program.name} (copy)` : program.name) : '',
      departmentId: program?.departmentId ?? '',
      objective: program?.objective ?? '',
      active: program?.active ?? true,
    },
    fields: [
      { name: 'name', label: 'Program name', type: 'text', required: true, full: true },
      { name: 'departmentId', label: 'Department / scope', type: 'linked', required: true, options: departmentOptions(db, program?.departmentId) },
      { name: 'active', label: 'Active', type: 'checkbox' },
      { name: 'objective', label: 'Objective', type: 'textarea' },
    ],
    submit: (v) => {
      const result: RunResult<string> = run(
        (ctx) =>
          saveProgram(
            ctx,
            { name: String(v.name), departmentId: String(v.departmentId), objective: String(v.objective), active: !!v.active },
            editing ? program.id : undefined,
            editing ? program.rev : undefined,
          ),
        editing ? 'Program saved' : 'Program created',
      );
      if (result.ok) done?.(result.value);
      return result;
    },
  };
}

export function templateForm(db: Database, run: Run, done: (id: string) => void, programId = ''): FormSpec {
  return {
    title: 'New checklist version',
    submitLabel: 'Create draft',
    initial: { programId, name: programId ? `${db.programs.find((p) => p.id === programId)?.name} checklist` : '' },
    fields: [
      {
        name: 'programId',
        label: 'Program',
        type: 'linked',
        required: true,
        options: programOptions(db),
        onSet: (id, v): Values => (v.name ? {} : { name: `${db.programs.find((p) => p.id === id)?.name} checklist` }),
      },
      { name: 'name', label: 'Checklist name', type: 'text', required: true },
    ],
    submit: (v) => {
      const result = run((ctx) => createTemplate(ctx, String(v.programId), String(v.name)), 'Draft checklist created');
      if (result.ok) done(result.value);
      return result;
    },
  };
}

export function ProgramsPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archive, archiveButton, dialog, canArchive } = useRecordActions();
  const canWrite = useCan('program.write');
  const published = (id: string) => db.templates.find((t) => t.programId === id && t.status === 'published');

  const columns: Column<Program>[] = [
    { key: 'ref', header: 'Reference', value: (p) => p.ref },
    { key: 'name', header: 'Program', value: (p) => p.name, wide: true, render: (p) => <Link className="link" to={`/programs/${p.id}`}>{p.name}</Link> },
    { key: 'dept', header: 'Department / scope', value: (p) => deptName(db, p.departmentId) },
    { key: 'version', header: 'Published checklist', value: (p) => (published(p.id) ? `${published(p.id)!.ref} v${published(p.id)!.version}` : 'None') },
    { key: 'audits', header: 'Audits', value: (p) => db.audits.filter((a) => a.programId === p.id).length },
    { key: 'active', header: 'Status', value: (p) => (p.archived ? 'Archived' : p.active ? 'Active' : 'Inactive'), render: (p) => <Badge tone={p.active && !p.archived ? 'ok' : 'neutral'}>{p.archived ? 'Archived' : p.active ? 'Active' : 'Inactive'}</Badge> },
    { key: 'updated', header: 'Last updated', value: (p) => p.updatedAt.slice(0, 10), render: (p) => formatDate(p.updatedAt, db.settings) },
  ];

  return (
    <>
      <PageHeader
        title="Audit programs"
        crumbs={[{ label: 'Programs & templates' }, { label: 'Programs' }]}
        actions={
          canWrite && (
            <button type="button" className="btn btn-primary" onClick={() => open(programForm(db, run, undefined, false, (id) => navigate(`/programs/${id}`)))}>
              <Plus size={14} /> New program
            </button>
          )
        }
      />
      <DataTable
        id="programs"
        title="Audit programs"
        rows={db.programs}
        rowId={(p) => p.id}
        columns={columns}
        filters={[
          { key: 'department', label: 'Department', options: db.departments.map((d) => ({ value: d.id, label: d.name })), match: (p, v) => p.departmentId === v },
          { key: 'active', label: 'State', options: [{ value: 'yes', label: 'Active' }, { value: 'no', label: 'Inactive' }], match: (p, v) => p.active === (v === 'yes') },
          viewFilter<Program>(),
        ]}
        bulk={canArchive ? [{ label: 'Archive selected', run: (r) => archive('program', r.map((p) => p.id), true) }] : undefined}
        actions={(p) => (
          <span className="inline-flex gap-1">
            {canWrite && (
              <>
                <button type="button" className="btn btn-sm" onClick={() => open(programForm(db, run, p))}>
                  <Pencil size={13} /> Edit
                </button>
                <button type="button" className="btn btn-sm" onClick={() => open(programForm(db, run, p, true))}>
                  <Copy size={13} /> Duplicate
                </button>
              </>
            )}
            {archiveButton('program', p)}
          </span>
        )}
      />
      {form}
      {dialog}
    </>
  );
}

export function ProgramDetail() {
  const { id } = useParams();
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, deleteButton, dialog } = useRecordActions();
  const canWrite = useCan('program.write');
  const canTemplate = useCan('template.write');
  const program = db.programs.find((p) => p.id === id);
  if (!program) return <NotFound what="program" back="/programs" />;
  const templates = db.templates.filter((t) => t.programId === program.id).sort((a, b) => b.version - a.version);
  const audits = db.audits.filter((a) => a.programId === program.id).sort((a, b) => b.plannedDate.localeCompare(a.plannedDate));
  const newTemplate = () => open(templateForm(db, run, (t) => navigate(`/templates/${t}`), program.id));

  return (
    <>
      <PageHeader
        title={program.name}
        crumbs={[{ label: 'Programs', to: '/programs' }, { label: program.ref }]}
        meta={<>{program.archived ? <Badge>Archived</Badge> : <Badge tone={program.active ? 'ok' : 'neutral'}>{program.active ? 'Active' : 'Inactive'}</Badge>}</>}
        actions={
          <>
            {canWrite && (
              <button type="button" className="btn btn-sm" onClick={() => open(programForm(db, run, program))}>
                <Pencil size={13} /> Edit
              </button>
            )}
            {archiveButton('program', program)}
            {canWrite && !templates.length && !audits.length && deleteButton('program', program.id, '/programs')}
          </>
        }
      />
      <div className="space-y-3">
        <Panel>
          <Details
            items={[
              ['Reference', program.ref],
              ['Department / scope', deptName(db, program.departmentId)],
              ['Objective', program.objective],
              ['Created', formatDate(program.createdAt, db.settings)],
              ['Last updated', formatDate(program.updatedAt, db.settings)],
            ]}
          />
        </Panel>
        <div className="grid gap-3 lg:grid-cols-2">
          <Panel
            title="Checklist versions"
            flush
            actions={
              canTemplate && (
                <button type="button" className="btn btn-sm" onClick={newTemplate}>
                  <Plus size={13} /> New draft
                </button>
              )
            }
          >
            {templates.length ? (
              <ul className="divide-y divide-line">
                {templates.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <Link className="link" to={`/templates/${t.id}`}>
                      {t.ref} · v{t.version}
                    </Link>
                    <span className="text-xs text-muted">{allItems(t.sections).length} items</span>
                    <StatusBadge status={t.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No checklist yet" hint="A published version is needed before an audit can be scheduled." />
            )}
          </Panel>
          <Panel title="Audits under this program" flush actions={<Link className="btn btn-sm" to="/audits">Open schedule</Link>}>
            {audits.length ? (
              <ul className="divide-y divide-line">
                {audits.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <Link className="link" to={`/audits/${a.id}`}>
                      {a.ref}
                    </Link>
                    <span className="text-xs text-muted">{formatDate(a.plannedDate, db.settings)}</span>
                    <StatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No audits scheduled" />
            )}
          </Panel>
        </div>
        <HistoryTabs entityType="program" entityId={program.id} />
      </div>
      {form}
      {dialog}
    </>
  );
}
