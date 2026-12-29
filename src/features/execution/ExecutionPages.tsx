import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, ImagePlus, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, useStore, useUser } from '@/data/store';
import { MAX_EVIDENCE_CHARS, saveResponse, startAudit, submitAudit, type ResponseInput } from '@/domain/actions/audits';
import { formatDate, formatDateTime } from '@/domain/dates';
import { isNonconforming, isVisible, itemPoints, RESULT_OPTIONS, resultLabel, scoreItems } from '@/domain/scoring';
import { auditProgress, auditScore, deptName, userName } from '@/domain/selectors';
import type { Audit, ChecklistItem } from '@/domain/types';
import { Badge, Empty, label, PageHeader, Panel, Progress, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm } from '@/ui/form';
import { NotFound, statusFilter } from '../common';
import { findingForm } from '../findings/findingForm';
import { AUDIT_STATUSES } from '../schedule/AuditPages';

function ExecutionNav({ active }: { active: 'audits' | 'observations' }) {
  return (
    <span className="inline-flex gap-1">
      <Link className={clsx('btn btn-sm', active === 'audits' && 'border-amber')} to="/execution">
        Workbench queue
      </Link>
      <Link className={clsx('btn btn-sm', active === 'observations' && 'border-amber')} to="/execution/observations">
        Observation register
      </Link>
    </span>
  );
}

export function ExecutionPage() {
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const navigate = useNavigate();
  const canExecute = useCan('audit.execute');
  const order = ['returned', 'in_progress', 'scheduled', 'submitted'];
  const queue = db.audits.filter((a) => !a.archived && order.includes(a.status)).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.plannedDate.localeCompare(b.plannedDate));

  return (
    <>
      <PageHeader title="Checklist execution" crumbs={[{ label: 'Schedule & execution' }, { label: 'Execution' }]} actions={<ExecutionNav active="audits" />} />
      {queue.length === 0 ? (
        <Panel>
          <Empty title="No audits waiting for execution" action={<Link className="btn" to="/audits">Schedule an audit</Link>} />
        </Panel>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {queue.map((a) => {
            const progress = auditProgress(a);
            const mine = user.role === 'audit_manager' || a.auditorId === user.id;
            return (
              <li key={a.id} className="panel flex flex-col gap-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <Link className="link" to={`/audits/${a.id}`}>
                    {a.ref}
                  </Link>
                  <StatusBadge status={a.status} />
                </div>
                <p className="font-medium">{a.title}</p>
                <p className="text-xs text-muted">
                  {deptName(db, a.departmentId)} · {userName(db, a.auditorId)} · planned {formatDate(a.plannedDate, db.settings)}
                </p>
                {progress && (
                  <>
                    <Progress value={progress.percent} label={`${a.ref} completion`} />
                    <p className="text-xs">
                      {progress.answered}/{progress.total} answered · score {auditScore(a)?.percent ?? '—'}
                      {auditScore(a)?.percent != null && '%'}
                    </p>
                  </>
                )}
                <div className="mt-auto pt-1">
                  {a.status === 'scheduled' ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!canExecute || !mine}
                      title={canExecute && mine ? undefined : 'Only the assigned auditor or an audit manager can start this'}
                      onClick={() => {
                        if (run((ctx) => startAudit(ctx, a.id), 'Audit started; checklist frozen').ok) navigate(`/execution/${a.id}`);
                      }}
                    >
                      Start audit
                    </button>
                  ) : (
                    <Link className="btn btn-sm" to={`/execution/${a.id}`}>
                      {a.status === 'submitted' ? 'View responses' : 'Continue checklist'}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function ObservationsPage() {
  const db = useDb();
  const rows = db.audits.flatMap((a) =>
    a.snapshot
      ? a.snapshot.sections.flatMap((s) =>
          s.items
            .filter((i) => a.responses[i.id])
            .map((i) => {
              const r = a.responses[i.id]!;
              const state = isNonconforming(i, r.result, a.snapshot!.scoring) ? 'nonconforming' : itemPoints(i, r) === null ? 'not_scored' : 'conforming';
              return { id: `${a.id}-${i.id}`, audit: a, item: i, r, state, points: itemPoints(i, r), archived: a.archived, status: a.status };
            }),
        )
      : [],
  );
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    { key: 'ref', header: 'Reference', value: (x) => `${x.audit.ref}/${x.item.code}`, render: (x) => <Link className="link" to={`/execution/${x.audit.id}`}>{x.audit.ref}/{x.item.code}</Link> },
    { key: 'audit', header: 'Audit', value: (x) => x.audit.title },
    { key: 'item', header: 'Item', value: (x) => x.item.text, wide: true },
    { key: 'result', header: 'Entered result', value: (x) => resultLabel(x.item, x.r.result) },
    { key: 'note', header: 'Observation note', value: (x) => x.r.note, wide: true },
    { key: 'evidence', header: 'Evidence reference', value: (x) => x.r.evidenceRef },
    { key: 'score', header: 'Score (pts)', value: (x) => x.points ?? '' },
    { key: 'assessor', header: 'Assessor', value: (x) => userName(db, x.r.assessorId) },
    { key: 'state', header: 'Outcome', value: (x) => label(x.state), render: (x) => <Badge tone={x.state === 'nonconforming' ? 'bad' : x.state === 'conforming' ? 'ok' : 'neutral'}>{label(x.state)}</Badge> },
    { key: 'status', header: 'Audit stage', value: (x) => label(x.status), render: (x) => <StatusBadge status={x.status} />, defaultHidden: true },
    { key: 'updated', header: 'Last updated', value: (x) => x.r.updatedAt.slice(0, 10), render: (x) => formatDate(x.r.updatedAt, db.settings) },
  ];
  return (
    <>
      <PageHeader title="Observation register" crumbs={[{ label: 'Execution', to: '/execution' }, { label: 'Observations' }]} actions={<ExecutionNav active="observations" />} />
      <DataTable
        id="observations"
        title="Observations"
        rows={rows}
        rowId={(x) => x.id}
        columns={columns}
        defaultSort={{ key: 'updated', dir: 'desc' }}
        date={{ label: 'Recorded', value: (x) => x.r.updatedAt }}
        filters={[
          { key: 'state', label: 'Outcome', options: ['nonconforming', 'conforming', 'not_scored'].map((v) => ({ value: v, label: label(v) })), match: (x, v) => x.state === v },
          statusFilter<Row>(AUDIT_STATUSES, label),
          { key: 'audit', label: 'Audit', options: db.audits.filter((a) => a.snapshot).map((a) => ({ value: a.id, label: a.ref })), match: (x, v) => x.audit.id === v },
        ]}
      />
    </>
  );
}

function ItemCard({ audit, item, editable }: { audit: Audit; item: ChecklistItem; editable: boolean }) {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const toast = useStore((s) => s.toast);
  const { open, form } = useForm();
  const canRaise = useCan('finding.write');
  const stored = audit.responses[item.id];
  const value: ResponseInput = {
    result: stored?.result ?? '',
    note: stored?.note ?? '',
    evidenceRef: stored?.evidenceRef ?? '',
    evidenceData: stored?.evidenceData ?? '',
  };
  const save = (patch: Partial<ResponseInput>) => {
    const next = { ...value, ...patch };
    if (JSON.stringify(next) !== JSON.stringify(value)) run((ctx) => saveResponse(ctx, audit.id, item.id, next));
  };
  const scoring = audit.snapshot!.scoring;
  const failed = isNonconforming(item, value.result, scoring);
  const finding = db.findings.find((f) => f.auditId === audit.id && f.itemId === item.id && f.status !== 'dismissed');
  const needNote = failed && item.noteRequiredOnFail && !value.note.trim();
  const needEvidence = failed && item.evidenceRequiredOnFail && !value.evidenceRef.trim();
  const points = itemPoints(item, stored);
  const inputId = `resp-${item.id}`;

  const attach = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast('error', 'Choose an image file, or type a textual reference.');
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result);
      if (data.length > MAX_EVIDENCE_CHARS) return toast('error', 'Image is too large. Use one under 200 KB.');
      save({ evidenceData: data, evidenceRef: value.evidenceRef || file.name });
    };
    reader.readAsDataURL(file);
  };

  return (
    <li className={clsx('border-l-4 px-3 py-3', failed ? 'border-bad' : value.result ? 'border-ok' : 'border-transparent')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p id={`${inputId}-q`} className="min-w-[12rem] flex-1 font-medium">
          <span className="mr-2 font-mono text-xs text-muted">{item.code}</span>
          {item.text}
          {item.required && <span className="text-bad"> *</span>}
        </p>
        <span className="text-xs tabular-nums text-muted">{item.responseType === 'text' ? 'Unscored' : `${points ?? '–'} / ${item.weight} pts`}</span>
      </div>
      <div className="mt-2 grid gap-2 lg:grid-cols-[minmax(13rem,auto)_1fr_1fr]">
        <div>
          {RESULT_OPTIONS[item.responseType] ? (
            <div role="radiogroup" aria-labelledby={`${inputId}-q`} className="flex flex-wrap gap-1">
              {RESULT_OPTIONS[item.responseType]!.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={value.result === o.value} disabled={!editable} className={clsx('btn min-w-[2.75rem]', value.result === o.value && 'btn-primary')} onClick={() => save({ result: o.value })}>
                  {o.label}
                </button>
              ))}
            </div>
          ) : (
            <input
              key={value.result}
              aria-labelledby={`${inputId}-q`}
              className="input"
              type={item.responseType === 'numeric' ? 'number' : 'text'}
              defaultValue={value.result}
              disabled={!editable}
              placeholder={item.responseType === 'numeric' ? `Accepted ${item.min ?? 'any'} to ${item.max ?? 'any'}` : 'Entered result'}
              onBlur={(e) => save({ result: e.target.value })}
            />
          )}
        </div>
        <div>
          <textarea key={value.note} aria-label={`Observation note for ${item.code}`} aria-invalid={needNote} className="input" rows={2} placeholder="Observation note" defaultValue={value.note} disabled={!editable} onBlur={(e) => save({ note: e.target.value })} />
          {needNote && <p className="text-xs text-bad">Note required for a nonconforming result.</p>}
        </div>
        <div>
          <div className="flex gap-1">
            <input key={value.evidenceRef} aria-label={`Evidence reference for ${item.code}`} aria-invalid={needEvidence} className="input" placeholder="Evidence reference" defaultValue={value.evidenceRef} disabled={!editable} onBlur={(e) => save({ evidenceRef: e.target.value })} />
            {editable && (
              <label className="btn btn-sm cursor-pointer" title="Attach a small local image preview">
                <ImagePlus size={14} />
                <span className="sr-only">Attach image for {item.code}</span>
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => attach(e.target.files?.[0])} />
              </label>
            )}
          </div>
          {needEvidence && <p className="text-xs text-bad">Evidence reference required.</p>}
          {value.evidenceData && (
            <div className="mt-1 flex items-end gap-2">
              <img src={value.evidenceData} alt={`Evidence preview for ${item.code}`} className="h-16 rounded border border-line" />
              {editable && (
                <button type="button" className="btn btn-sm" onClick={() => save({ evidenceData: '' })}>
                  Remove image
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        {failed && (
          <span className="flex items-center gap-1 text-bad">
            <AlertTriangle size={13} /> Nonconforming
          </span>
        )}
        {finding ? (
          <Link className="link" to={`/findings/${finding.id}`}>
            Finding {finding.ref}
          </Link>
        ) : (
          canRaise &&
          (value.result || value.note) && (
            <button type="button" className={clsx('btn btn-sm', failed && 'border-bad')} onClick={() => open(findingForm(db, run, { auditId: audit.id, itemId: item.id, done: (f) => navigate(`/findings/${f}`) }))}>
              Raise finding
            </button>
          )
        )}
        {stored && <span className="ml-auto text-muted">Saved {formatDateTime(stored.updatedAt, db.settings)} · {userName(db, stored.assessorId)}</span>}
      </div>
      {form}
    </li>
  );
}

export function WorkbenchPage() {
  const { id } = useParams();
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const navigate = useNavigate();
  const canExecute = useCan('audit.execute');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const audit = db.audits.find((a) => a.id === id);
  if (!audit) return <NotFound what="audit" back="/execution" />;
  if (!audit.snapshot)
    return (
      <Panel>
        <Empty title={`${audit.ref} has not started`} hint="Start the audit to freeze its checklist version." action={<Link className="btn" to={`/audits/${audit.id}`}>Open audit</Link>} />
      </Panel>
    );
  const snapshot = audit.snapshot;
  const progress = auditProgress(audit)!;
  const score = auditScore(audit)!;
  const editable = canExecute && (user.role === 'audit_manager' || audit.auditorId === user.id) && (audit.status === 'in_progress' || audit.status === 'returned') && !audit.archived;
  const returnNote = audit.status === 'returned' ? [...audit.history].reverse().find((h) => h.to === 'returned')?.note : '';

  return (
    <>
      <PageHeader
        title={`Checklist · ${audit.ref}`}
        crumbs={[{ label: 'Execution', to: '/execution' }, { label: audit.ref }]}
        meta={
          <>
            <StatusBadge status={audit.status} />
            <Link className="link" to={`/audits/${audit.id}`}>
              {audit.title}
            </Link>
            <span>
              Snapshot {snapshot.templateRef} v{snapshot.version}
            </span>
          </>
        }
      />
      {returnNote && <p className="mb-3 rounded-md border border-bad/40 bg-bad/10 px-3 py-2">Returned by reviewer: {returnNote}</p>}
      {!editable && <p className="mb-3 rounded-md bg-sunken px-3 py-2 text-xs">Read only: observations can be edited by the assigned auditor or an audit manager while in progress or returned.</p>}
      <div className="grid items-start gap-3 xl:grid-cols-[1fr_17rem]">
        <div className="order-2 space-y-3 xl:order-1">
          {snapshot.sections.map((s) => {
            const items = s.items.filter((i) => isVisible(i, audit.responses) && (!onlyOpen || !audit.responses[i.id]?.result));
            const sectionScore = scoreItems(s.items, audit.responses).percent;
            return (
              <Panel key={s.id} title={s.title} flush actions={<Badge tone="amber">{sectionScore === null ? 'No score yet' : `${sectionScore}%`}</Badge>}>
                <ul className="divide-y divide-line">
                  {items.length === 0 && <li className="px-3 py-3 text-muted">Nothing to show in this section.</li>}
                  {items.map((i) => (
                    <ItemCard key={i.id} audit={audit} item={i} editable={editable} />
                  ))}
                </ul>
              </Panel>
            );
          })}
        </div>
        <aside className="order-1 xl:sticky xl:top-16 xl:order-2">
          <Panel title="Progress and score">
            <p className="text-2xl font-semibold tabular-nums">{score.percent === null ? '—' : `${score.percent}%`}</p>
            <p className="text-xs text-muted">
              {score.earned}/{score.possible} points · pass mark {snapshot.scoring.passMark}%
            </p>
            <p className="mb-1 mt-2 text-xs">
              {progress.answered} of {progress.total} answered
            </p>
            <Progress value={progress.percent} label="Checklist completion" />
            {progress.missing.length > 0 ? (
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-bad">
                {progress.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 flex items-center gap-1 text-xs text-ok">
                <CheckCircle2 size={13} /> All requirements met
              </p>
            )}
            <label className="mt-3 flex items-center gap-2 text-xs">
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Show unanswered only
            </label>
            {editable && (
              <>
                <button
                  type="button"
                  className="btn btn-primary mt-3 w-full"
                  disabled={progress.missing.length > 0}
                  onClick={() => {
                    if (run((ctx) => submitAudit(ctx, audit.id), 'Submitted for review').ok) navigate(`/audits/${audit.id}`);
                  }}
                >
                  <Send size={14} /> Submit for review
                </button>
                <p className="mt-2 text-xs text-muted">Each entry is saved as a draft as soon as you leave the field.</p>
              </>
            )}
          </Panel>
        </aside>
      </div>
    </>
  );
}
