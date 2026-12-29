import { ArrowDown, ArrowUp, CopyPlus, FileUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, useUser } from '@/data/store';
import { newId } from '@/domain/actions/core';
import { blankItem, decideTemplate, newVersionFrom, saveTemplate, submitTemplate, templateProblems, type TemplateDraft } from '@/domain/actions/templates';
import { formatDate } from '@/domain/dates';
import { allItems, RESULT_OPTIONS, round2 } from '@/domain/scoring';
import { deptName, programName, userName } from '@/domain/selectors';
import { RESPONSE_TYPE_LABELS, RESPONSE_TYPES, type ChecklistItem, type ResponseType, type Section, type TemplateVersion } from '@/domain/types';
import { Badge, Details, label, PageHeader, Panel, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm, type FormSpec, type Values } from '@/ui/form';
import { HistoryTabs } from '@/ui/History';
import { NotFound, statusFilter, useRecordActions, viewFilter } from '../common';
import { ImportWizard } from '../settings/ImportWizard';
import { templateForm } from './ProgramPages';

const STATUSES = ['draft', 'in_review', 'published', 'retired'] as const;

export function TemplatesPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, dialog } = useRecordActions();
  const canWrite = useCan('template.write');
  const [view, setView] = useState<'versions' | 'items'>('versions');
  const dept = (t: TemplateVersion) => deptName(db, db.programs.find((p) => p.id === t.programId)?.departmentId ?? '');

  const columns: Column<TemplateVersion>[] = [
    { key: 'ref', header: 'Reference', value: (t) => t.ref, render: (t) => <Link className="link" to={`/templates/${t.id}`}>{t.ref}</Link> },
    { key: 'program', header: 'Program', value: (t) => programName(db, t.programId), wide: true },
    { key: 'version', header: 'Version', value: (t) => t.version, render: (t) => `v${t.version}` },
    { key: 'dept', header: 'Department / scope', value: dept },
    { key: 'sections', header: 'Sections', value: (t) => t.sections.length },
    { key: 'items', header: 'Items', value: (t) => allItems(t.sections).length },
    { key: 'status', header: 'Status', value: (t) => label(t.status), render: (t) => <StatusBadge status={t.status} /> },
    { key: 'updated', header: 'Last updated', value: (t) => t.updatedAt.slice(0, 10), render: (t) => formatDate(t.updatedAt, db.settings) },
  ];

  const itemRows = db.templates.flatMap((t) => t.sections.flatMap((s) => s.items.map((i) => ({ t, s, i, archived: t.archived, status: t.status }))));
  type ItemRow = (typeof itemRows)[number];
  const itemColumns: Column<ItemRow>[] = [
    { key: 'ref', header: 'Reference', value: (r) => `${r.t.ref}/${r.i.code}`, render: (r) => <Link className="link" to={`/templates/${r.t.id}`}>{r.t.ref}/{r.i.code}</Link> },
    { key: 'program', header: 'Program', value: (r) => programName(db, r.t.programId) },
    { key: 'version', header: 'Version', value: (r) => r.t.version },
    { key: 'dept', header: 'Department / scope', value: (r) => dept(r.t), defaultHidden: true },
    { key: 'section', header: 'Section', value: (r) => r.s.title },
    { key: 'item', header: 'Item', value: (r) => r.i.text, wide: true },
    { key: 'type', header: 'Response type', value: (r) => RESPONSE_TYPE_LABELS[r.i.responseType] },
    { key: 'weight', header: 'Weight (pts)', value: (r) => r.i.weight },
    { key: 'required', header: 'Required', value: (r) => (r.i.required ? 'Yes' : 'No') },
    { key: 'active', header: 'Active', value: (r) => (r.i.active ? 'Yes' : 'No') },
    { key: 'status', header: 'Version status', value: (r) => label(r.status), render: (r) => <StatusBadge status={r.status} /> },
    { key: 'updated', header: 'Last updated', value: (r) => r.t.updatedAt.slice(0, 10), render: (r) => formatDate(r.t.updatedAt, db.settings), defaultHidden: true },
  ];
  const programFilter = db.programs.map((p) => ({ value: p.id, label: p.name }));

  return (
    <>
      <PageHeader
        title="Checklist versions"
        crumbs={[{ label: 'Programs & templates' }, { label: 'Checklists' }]}
        actions={
          <>
            <span className="inline-flex gap-1" role="group" aria-label="View">
              {(['versions', 'items'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} className={`btn btn-sm ${view === v ? 'border-amber' : ''}`} onClick={() => setView(v)}>
                  {v === 'versions' ? 'Versions' : 'Item register'}
                </button>
              ))}
            </span>
            {canWrite && (
              <button type="button" className="btn btn-primary" onClick={() => open(templateForm(db, run, (id) => navigate(`/templates/${id}`)))}>
                <Plus size={14} /> New checklist
              </button>
            )}
          </>
        }
      />
      {view === 'versions' ? (
        <DataTable
          id="templates"
          title="Checklist versions"
          rows={db.templates}
          rowId={(t) => t.id}
          columns={columns}
          filters={[
            statusFilter<TemplateVersion>(STATUSES, label),
            { key: 'program', label: 'Program', options: programFilter, match: (t, v) => t.programId === v },
            viewFilter<TemplateVersion>(),
          ]}
          actions={(t) => (
            <span className="inline-flex gap-1">
              <Link className="btn btn-sm" to={`/templates/${t.id}`}>
                {t.status === 'draft' ? 'Edit' : 'View'}
              </Link>
              {archiveButton('template', t)}
            </span>
          )}
        />
      ) : (
        <DataTable
          id="template-items"
          title="Checklist items"
          rows={itemRows}
          rowId={(r) => `${r.t.id}-${r.i.id}`}
          columns={itemColumns}
          filters={[
            statusFilter<ItemRow>(STATUSES, label),
            { key: 'program', label: 'Program', options: programFilter, match: (r, v) => r.t.programId === v },
            { key: 'type', label: 'Response', options: RESPONSE_TYPES.map((v) => ({ value: v, label: RESPONSE_TYPE_LABELS[v] })), match: (r, v) => r.i.responseType === v },
          ]}
        />
      )}
      {form}
      {dialog}
    </>
  );
}

function itemForm(draft: TemplateDraft, sectionId: string, item: ChecklistItem, isNew: boolean, apply: (next: ChecklistItem, sectionId: string) => void): FormSpec {
  const items = allItems(draft.sections);
  const index = items.findIndex((i) => i.id === item.id);
  const earlier = (index < 0 ? items : items.slice(0, index)).filter((i) => i.responseType in RESULT_OPTIONS);
  return {
    title: isNew ? 'Add checklist item' : `Edit item ${item.code}`,
    submitLabel: isNew ? 'Add item' : 'Apply',
    wide: true,
    initial: {
      sectionId,
      code: item.code,
      text: item.text,
      responseType: item.responseType,
      weight: item.weight,
      required: item.required,
      active: item.active,
      noteRequiredOnFail: item.noteRequiredOnFail,
      evidenceRequiredOnFail: item.evidenceRequiredOnFail,
      min: item.min ?? '',
      max: item.max ?? '',
      showIfItemId: item.showIfItemId ?? '',
      showIfValue: item.showIfValue,
    },
    fields: [
      { name: 'sectionId', label: 'Section', type: 'select', required: true, options: draft.sections.map((s) => ({ value: s.id, label: s.title || 'Untitled section' })) },
      { name: 'code', label: 'Item code', type: 'text', required: true },
      { name: 'text', label: 'Item question', type: 'textarea', required: true },
      {
        name: 'responseType',
        label: 'Response type',
        type: 'select',
        required: true,
        options: RESPONSE_TYPES.map((v) => ({ value: v, label: RESPONSE_TYPE_LABELS[v] })),
        onSet: (v): Values => (v === 'text' ? { weight: 0 } : {}),
      },
      { name: 'weight', label: 'Weight (points, 0–100)', type: 'number', required: true, min: 0, max: 100 },
      { name: 'min', label: 'Numeric minimum', type: 'number', help: 'Numeric items only' },
      { name: 'max', label: 'Numeric maximum', type: 'number', help: 'Numeric items only' },
      { name: 'required', label: 'Result required', type: 'checkbox' },
      { name: 'active', label: 'Active', type: 'checkbox' },
      { name: 'noteRequiredOnFail', label: 'Note required when nonconforming', type: 'checkbox' },
      { name: 'evidenceRequiredOnFail', label: 'Evidence required when nonconforming', type: 'checkbox' },
      {
        name: 'showIfItemId',
        label: 'Only show when earlier item…',
        type: 'select',
        options: earlier.map((i) => ({ value: i.id, label: `${i.code} ${i.text}`.slice(0, 70) })),
        onSet: (): Values => ({ showIfValue: '' }),
      },
      { name: 'showIfValue', label: '…has result', type: 'select', options: (v) => RESULT_OPTIONS[items.find((i) => i.id === v.showIfItemId)?.responseType ?? ''] ?? [] },
    ],
    submit: (v) => {
      const num = (x: unknown) => (x === '' ? null : Number(x));
      apply(
        {
          ...item,
          code: String(v.code).trim(),
          text: String(v.text).trim(),
          responseType: v.responseType as ResponseType,
          weight: Number(v.weight),
          required: !!v.required,
          active: !!v.active,
          noteRequiredOnFail: !!v.noteRequiredOnFail,
          evidenceRequiredOnFail: !!v.evidenceRequiredOnFail,
          min: v.responseType === 'numeric' ? num(v.min) : null,
          max: v.responseType === 'numeric' ? num(v.max) : null,
          showIfItemId: String(v.showIfItemId) || null,
          showIfValue: v.showIfItemId ? String(v.showIfValue) : '',
        },
        String(v.sectionId),
      );
      return { ok: true, value: null };
    },
  };
}

function move<T>(list: T[], from: number, by: number): T[] {
  const next = [...list];
  const to = from + by;
  if (to < 0 || to >= next.length) return list;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

const toDraft = (t: TemplateVersion): TemplateDraft => ({ name: t.name, changeNote: t.changeNote, scoring: { ...t.scoring }, sections: structuredClone(t.sections) });

export function TemplateDetail() {
  const { id } = useParams();
  const t = useDb().templates.find((x) => x.id === id);
  if (!t) return <NotFound what="checklist version" back="/templates" />;
  // Keyed so that a saved or switched version starts from its stored state.
  return <TemplateEditor key={`${t.id}-${t.rev}`} t={t} />;
}

function TemplateEditor({ t }: { t: TemplateVersion }) {
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, deleteButton, dialog, ask } = useRecordActions();
  const canWrite = useCan('template.write');
  const canApprove = useCan('template.approve');
  const canImport = useCan('data.import');
  const [draft, setDraft] = useState(() => toDraft(t));
  const [importing, setImporting] = useState(false);
  const editable = t.status === 'draft' && canWrite && !t.archived;
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(t));
  const problems = templateProblems(draft.sections, draft.scoring);
  const items = allItems(draft.sections);
  const totalWeight = round2(items.filter((i) => i.active).reduce((n, i) => n + i.weight, 0));
  const program = db.programs.find((p) => p.id === t.programId);
  const audits = db.audits.filter((a) => a.templateId === t.id);

  const setSections = (sections: Section[]) => setDraft((d) => ({ ...d, sections }));
  const patchSection = (sid: string, patch: Partial<Section>) => setSections(draft.sections.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
  const applyItem = (next: ChecklistItem, sectionId: string) =>
    setSections(
      draft.sections.map((s) => {
        const has = s.items.some((i) => i.id === next.id);
        if (s.id !== sectionId) return has ? { ...s, items: s.items.filter((i) => i.id !== next.id) } : s;
        return { ...s, items: has ? s.items.map((i) => (i.id === next.id ? next : i)) : [...s.items, next] };
      }),
    );
  const scoring = (patch: Partial<TemplateDraft['scoring']>) => setDraft({ ...draft, scoring: { ...draft.scoring, ...patch } });

  return (
    <>
      <PageHeader
        title={`${t.name} · v${t.version}`}
        crumbs={[{ label: 'Checklists', to: '/templates' }, { label: t.ref }]}
        meta={
          <>
            <StatusBadge status={t.status} />
            {t.archived && <Badge>Archived</Badge>}
            {dirty && <Badge tone="warn">Unsaved changes</Badge>}
          </>
        }
        actions={
          <>
            {editable && (
              <>
                <button type="button" className="btn btn-sm" disabled={!dirty} onClick={() => setDraft(toDraft(t))}>
                  Discard
                </button>
                <button type="button" className="btn btn-sm" disabled={!dirty} onClick={() => run((ctx) => saveTemplate(ctx, t.id, draft, t.rev), 'Draft saved')}>
                  Save draft
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={dirty || problems.length > 0}
                  title={dirty ? 'Save the draft first' : problems[0]}
                  onClick={() => run((ctx) => submitTemplate(ctx, t.id), 'Submitted for review')}
                >
                  Submit for review
                </button>
              </>
            )}
            {t.status === 'in_review' && canApprove && (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    ask({
                      title: 'Publish version',
                      message: 'Publishing retires the currently published version of this program. Audits already started keep their snapshot.',
                      confirmLabel: 'Publish',
                      reason: { label: 'Approval note', required: false },
                      onConfirm: (note) => run((ctx) => decideTemplate(ctx, t.id, true, note), 'Version published').ok,
                    })
                  }
                >
                  Approve & publish
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() =>
                    ask({
                      title: 'Return to draft',
                      message: 'The author can revise and resubmit.',
                      confirmLabel: 'Return',
                      reason: { label: 'Reason', required: true },
                      onConfirm: (note) => run((ctx) => decideTemplate(ctx, t.id, false, note), 'Returned to draft').ok,
                    })
                  }
                >
                  Reject
                </button>
              </>
            )}
            {canWrite && (t.status === 'published' || t.status === 'retired') && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const r = run((ctx) => newVersionFrom(ctx, t.id), 'New draft version created');
                  if (r.ok) navigate(`/templates/${r.value}`);
                }}
              >
                <CopyPlus size={13} /> New version
              </button>
            )}
            {editable && canImport && (
              <button type="button" className="btn btn-sm" disabled={dirty} title={dirty ? 'Save the draft first' : undefined} onClick={() => setImporting(true)}>
                <FileUp size={13} /> Import items
              </button>
            )}
            {archiveButton('template', t)}
            {canWrite && t.status === 'draft' && !audits.length && deleteButton('template', t.id, '/templates')}
          </>
        }
      />
      <div className="space-y-3">
        <Panel>
          {editable ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label>
                <span className="mb-1 block text-xs font-medium">Checklist name *</span>
                <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-medium">Pass mark (%)</span>
                <input className="input" type="number" min={0} max={100} value={draft.scoring.passMark} onChange={(e) => scoring({ passMark: Number(e.target.value) })} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-medium">Rating nonconforming at or below</span>
                <select className="input" value={draft.scoring.ratingFailAtOrBelow} onChange={(e) => scoring({ ratingFailAtOrBelow: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block text-xs font-medium">Change note</span>
                <input className="input" value={draft.changeNote} onChange={(e) => setDraft({ ...draft, changeNote: e.target.value })} />
              </label>
            </div>
          ) : (
            <Details
              items={[
                ['Program', <Link key="p" className="link" to={`/programs/${t.programId}`}>{program?.name}</Link>],
                ['Department / scope', deptName(db, program?.departmentId ?? '')],
                ['Version', `v${t.version}`],
                ['Pass mark', `${t.scoring.passMark}%`],
                ['Rating nonconforming at or below', t.scoring.ratingFailAtOrBelow],
                ['Change note', t.changeNote],
                ['Submitted by', userName(db, t.submittedById)],
                ['Published by', userName(db, t.approvedById)],
                ['Published on', formatDate(t.publishedAt, db.settings)],
              ]}
            />
          )}
          <p className="mt-3 border-t border-line pt-2 text-xs text-muted">
            Score = Σ(weight × achieved fraction) ÷ Σ(weight of answered, applicable items) × 100. Pass/Yes = 1, Fail/No = 0, rating = value ÷ 5, numeric = 1 inside its range. N/A, text and hidden items are excluded. Active weight here: {totalWeight} points.
          </p>
        </Panel>

        {editable && problems.length > 0 && (
          <div role="status" className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
            <strong>Before submitting:</strong> {problems.slice(0, 4).join(' ')}
          </div>
        )}
        {t.status === 'in_review' && canApprove && db.settings.rules.requireSeparateTemplateApprover && t.submittedById === user.id && (
          <p className="rounded-md bg-sunken px-3 py-2 text-xs">You submitted this version, so another approver must publish it.</p>
        )}

        {draft.sections.map((s, si) => (
          <Panel
            key={s.id}
            flush
            title={editable ? <input aria-label={`Section ${si + 1} title`} className="input w-64 max-w-full" value={s.title} onChange={(e) => patchSection(s.id, { title: e.target.value })} /> : s.title}
            actions={
              editable && (
                <>
                  <button type="button" className="btn btn-sm" aria-label="Move section up" disabled={si === 0} onClick={() => setSections(move(draft.sections, si, -1))}>
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" className="btn btn-sm" aria-label="Move section down" disabled={si === draft.sections.length - 1} onClick={() => setSections(move(draft.sections, si, 1))}>
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    aria-label="Remove section"
                    onClick={() =>
                      ask({
                        title: 'Remove section',
                        message: `Remove "${s.title}" and its ${s.items.length} item(s) from this draft? Discard restores it until you save.`,
                        confirmLabel: 'Remove',
                        danger: true,
                        onConfirm: () => setSections(draft.sections.filter((x) => x.id !== s.id)),
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => open(itemForm(draft, s.id, blankItem(`${si + 1}.${s.items.length + 1}`), true, applyItem))}>
                    <Plus size={13} /> Item
                  </button>
                </>
              )
            }
          >
            <ul className="divide-y divide-line">
              {s.items.length === 0 && <li className="px-3 py-3 text-muted">No items in this section.</li>}
              {s.items.map((i, ii) => (
                <li key={i.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
                  <span className="font-mono text-xs text-muted">{i.code}</span>
                  <div className="min-w-[12rem] flex-1">
                    <p className={i.active ? '' : 'text-muted line-through'}>{i.text || <em>Untitled item</em>}</p>
                    <p className="mt-0.5 flex flex-wrap gap-1">
                      <Badge>{RESPONSE_TYPE_LABELS[i.responseType]}</Badge>
                      <Badge tone="amber">{i.weight} pts</Badge>
                      {i.required && <Badge>Required</Badge>}
                      {!i.active && <Badge tone="warn">Inactive</Badge>}
                      {i.noteRequiredOnFail && <Badge>Note on fail</Badge>}
                      {i.evidenceRequiredOnFail && <Badge>Evidence on fail</Badge>}
                      {i.showIfItemId && (
                        <Badge tone="info">
                          Shown when {items.find((x) => x.id === i.showIfItemId)?.code} = {i.showIfValue}
                        </Badge>
                      )}
                      {i.responseType === 'numeric' && (
                        <Badge>
                          Range {i.min ?? 'any'} to {i.max ?? 'any'}
                        </Badge>
                      )}
                    </p>
                  </div>
                  {editable && (
                    <span className="flex gap-1">
                      <button type="button" className="btn btn-sm" aria-label={`Move item ${i.code} up`} disabled={ii === 0} onClick={() => patchSection(s.id, { items: move(s.items, ii, -1) })}>
                        <ArrowUp size={13} />
                      </button>
                      <button type="button" className="btn btn-sm" aria-label={`Move item ${i.code} down`} disabled={ii === s.items.length - 1} onClick={() => patchSection(s.id, { items: move(s.items, ii, 1) })}>
                        <ArrowDown size={13} />
                      </button>
                      <button type="button" className="btn btn-sm" aria-label={`Edit item ${i.code}`} onClick={() => open(itemForm(draft, s.id, i, false, applyItem))}>
                        <Pencil size={13} />
                      </button>
                      <button type="button" className="btn btn-sm btn-danger" aria-label={`Remove item ${i.code}`} onClick={() => patchSection(s.id, { items: s.items.filter((x) => x.id !== i.id) })}>
                        <Trash2 size={13} />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        ))}
        {editable && (
          <button type="button" className="btn" onClick={() => setSections([...draft.sections, { id: newId('sec'), title: `Section ${draft.sections.length + 1}`, items: [] }])}>
            <Plus size={14} /> Add section
          </button>
        )}

        <Panel title={`Audits using this version (${audits.length})`} flush>
          {audits.length === 0 && <p className="px-3 py-3 text-muted">None yet.</p>}
          <ul className="divide-y divide-line">
            {audits.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <Link className="link" to={`/audits/${a.id}`}>
                  {a.ref} {a.title}
                </Link>
                <StatusBadge status={a.status} />
              </li>
            ))}
          </ul>
        </Panel>
        <HistoryTabs entityType="template" entityId={t.id} />
      </div>
      {importing && <ImportWizard target="items" templateId={t.id} onClose={() => setImporting(false)} />}
      {form}
      {dialog}
    </>
  );
}
