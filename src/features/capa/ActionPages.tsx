import clsx from 'clsx';
import { Columns3, Copy, List, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan, useDb, useRun, useUser } from '@/data/store';
import { cancelAction, reopenAction, startAction, submitAction, verifyAction } from '@/domain/actions/findings';
import { formatDate, todayISO } from '@/domain/dates';
import { findingRef, isActionOpen, isActionOverdue, userName } from '@/domain/selectors';
import type { CorrectiveAction } from '@/domain/types';
import { Badge, Details, label, PageHeader, Panel, SeverityBadge, StatusBadge } from '@/ui/base';
import { DataTable, type Column } from '@/ui/DataTable';
import { useForm, type FormSpec } from '@/ui/form';
import { HistoryTabs } from '@/ui/History';
import { NotFound, statusFilter, useRecordActions, userOptions, viewFilter } from '../common';
import { actionForm } from './actionForm';

const ACTION_STATUSES = ['planned', 'in_progress', 'pending_verification', 'reopened', 'verified_closed', 'cancelled'] as const;

function ActionNav({ active }: { active: 'list' | 'board' }) {
  return (
    <span className="inline-flex gap-1">
      <Link className={clsx('btn btn-sm', active === 'list' && 'border-amber')} to="/actions">
        <List size={13} /> List
      </Link>
      <Link className={clsx('btn btn-sm', active === 'board' && 'border-amber')} to="/actions/board">
        <Columns3 size={13} /> Board
      </Link>
    </span>
  );
}

/** Stage buttons shared by the board and the detail page. */
function useActionSteps() {
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const { open, form } = useForm();
  const { ask, dialog } = useRecordActions();
  const canWrite = useCan('action.write');
  const canVerify = useCan('action.verify');

  const submitForm = (a: CorrectiveAction): FormSpec => ({
    title: `Submit ${a.ref} for verification`,
    submitLabel: 'Submit',
    initial: { evidenceNote: a.evidenceNote, evidenceRef: a.evidenceRef },
    fields: [
      { name: 'evidenceNote', label: 'Evidence note', type: 'textarea', required: true },
      { name: 'evidenceRef', label: 'Evidence reference', type: 'text', full: true },
    ],
    submit: (v) => run((ctx) => submitAction(ctx, a.id, String(v.evidenceNote), String(v.evidenceRef)), 'Sent to verifier'),
  });

  const verifyForm = (a: CorrectiveAction): FormSpec => ({
    title: `Verify ${a.ref}`,
    submitLabel: 'Record decision',
    initial: { closureDecision: '', verificationNote: '' },
    fields: [
      {
        name: 'closureDecision',
        label: 'Closure decision',
        type: 'select',
        required: true,
        full: true,
        options: [
          { value: 'effective', label: 'Effective — close the action' },
          { value: 'not_effective', label: 'Not effective — reopen' },
        ],
      },
      { name: 'verificationNote', label: 'Verification note', type: 'textarea', required: true },
    ],
    submit: (v) => run((ctx) => verifyAction(ctx, a.id, v.closureDecision === 'effective' ? 'effective' : 'not_effective', String(v.verificationNote)), 'Verification recorded'),
  });

  const steps = (a: CorrectiveAction) => {
    const finding = db.findings.find((f) => f.id === a.findingId);
    const owns = canWrite && (user.role === 'audit_manager' || a.ownerId === user.id || (user.role === 'dept_owner' && finding?.departmentId === user.departmentId));
    const verifies = canVerify && a.ownerId !== user.id && (user.role === 'audit_manager' || a.verifierId === user.id);
    return (
      <>
        {owns && (a.status === 'planned' || a.status === 'reopened') && (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => run((ctx) => startAction(ctx, a.id), 'Action started')}>
            Start
          </button>
        )}
        {owns && a.status === 'in_progress' && (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => open(submitForm(a))}>
            Submit evidence
          </button>
        )}
        {verifies && a.status === 'pending_verification' && (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => open(verifyForm(a))}>
            Verify
          </button>
        )}
        {canVerify && a.status === 'verified_closed' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              ask({
                title: 'Reopen action',
                message: 'Closure is reversed and the finding reopens.',
                confirmLabel: 'Reopen',
                reason: { label: 'Reason', required: true },
                onConfirm: (note) => run((ctx) => reopenAction(ctx, a.id, note), 'Action reopened').ok,
              })
            }
          >
            Reopen
          </button>
        )}
        {owns && isActionOpen(a) && (
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() =>
              ask({
                title: 'Cancel action',
                message: 'The action is kept in history and no longer counts toward closure.',
                confirmLabel: 'Cancel action',
                danger: true,
                reason: { label: 'Reason', required: true },
                onConfirm: (note) => run((ctx) => cancelAction(ctx, a.id, note), 'Action cancelled').ok,
              })
            }
          >
            Cancel
          </button>
        )}
      </>
    );
  };
  return { steps, overlays: <>{form}{dialog}</> };
}

export function ActionsPage() {
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archive, archiveButton, dialog, canArchive } = useRecordActions();
  const canWrite = useCan('action.write');
  const today = todayISO();
  const editable = (a: CorrectiveAction) => ['planned', 'in_progress', 'reopened'].includes(a.status);

  const columns: Column<CorrectiveAction>[] = [
    { key: 'ref', header: 'Reference', value: (a) => a.ref, render: (a) => <Link className="link" to={`/actions/${a.id}`}>{a.ref}</Link> },
    { key: 'finding', header: 'Finding', value: (a) => findingRef(db, a.findingId), render: (a) => <Link className="link" to={`/findings/${a.findingId}`}>{findingRef(db, a.findingId)}</Link> },
    { key: 'cause', header: 'Cause note', value: (a) => a.causeNote, wide: true, defaultHidden: true },
    { key: 'plan', header: 'Action plan', value: (a) => a.actionPlan, wide: true },
    { key: 'owner', header: 'Owner', value: (a) => userName(db, a.ownerId) },
    {
      key: 'due',
      header: 'Due date',
      value: (a) => a.dueDate,
      render: (a) => (
        <>
          {formatDate(a.dueDate, db.settings)} {isActionOverdue(a, today) && <Badge tone="bad">Overdue</Badge>}
        </>
      ),
    },
    { key: 'evidence', header: 'Evidence note', value: (a) => a.evidenceNote, wide: true },
    { key: 'verifier', header: 'Verifier', value: (a) => userName(db, a.verifierId), defaultHidden: true },
    { key: 'decision', header: 'Closure decision', value: (a) => (a.closureDecision ? label(a.closureDecision) : ''), defaultHidden: true },
    { key: 'status', header: 'Status', value: (a) => label(a.status), render: (a) => <StatusBadge status={a.status} /> },
    { key: 'updated', header: 'Last updated', value: (a) => a.updatedAt.slice(0, 10), render: (a) => formatDate(a.updatedAt, db.settings), defaultHidden: true },
  ];

  return (
    <>
      <PageHeader
        title="Corrective actions"
        crumbs={[{ label: 'Findings & actions' }, { label: 'Actions' }]}
        actions={
          <>
            <ActionNav active="list" />
            {canWrite && (
              <button type="button" className="btn btn-primary" onClick={() => open(actionForm(db, run, { done: (id) => navigate(`/actions/${id}`) }))}>
                <Plus size={14} /> Assign action
              </button>
            )}
          </>
        }
      />
      <DataTable
        id="actions"
        title="Corrective actions"
        rows={db.actions}
        rowId={(a) => a.id}
        columns={columns}
        defaultSort={{ key: 'due', dir: 'asc' }}
        date={{ label: 'Due', value: (a) => a.dueDate }}
        filters={[
          statusFilter<CorrectiveAction>(ACTION_STATUSES, label),
          {
            key: 'state',
            label: 'State',
            options: [
              { value: 'open', label: 'All open' },
              { value: 'overdue', label: 'Overdue' },
            ],
            match: (a, v) => (v === 'open' ? isActionOpen(a) : isActionOverdue(a, today)),
          },
          { key: 'owner', label: 'Owner', options: userOptions(db), match: (a, v) => a.ownerId === v },
          viewFilter<CorrectiveAction>(),
        ]}
        bulk={canArchive ? [{ label: 'Archive selected', run: (r) => archive('action', r.map((a) => a.id), true) }] : undefined}
        actions={(a) => (
          <span className="inline-flex gap-1">
            <Link className="btn btn-sm" to={`/actions/${a.id}`}>
              View
            </Link>
            {canWrite && editable(a) && (
              <button type="button" className="btn btn-sm" aria-label={`Edit ${a.ref}`} onClick={() => open(actionForm(db, run, { action: a }))}>
                <Pencil size={13} />
              </button>
            )}
            {canWrite && (
              <button type="button" className="btn btn-sm" aria-label={`Duplicate ${a.ref}`} title="Duplicate" onClick={() => open(actionForm(db, run, { action: a, copy: true }))}>
                <Copy size={13} />
              </button>
            )}
            {archiveButton('action', a)}
          </span>
        )}
      />
      {form}
      {dialog}
    </>
  );
}

export function ActionBoardPage() {
  const db = useDb();
  const [owner, setOwner] = useState('');
  const { steps, overlays } = useActionSteps();
  const today = todayISO();
  const actions = db.actions.filter((a) => !a.archived && a.status !== 'cancelled' && (!owner || a.ownerId === owner)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const lanes = ['planned', 'reopened', 'in_progress', 'pending_verification', 'verified_closed'] as const;
  return (
    <>
      <PageHeader
        title="Action board"
        crumbs={[{ label: 'Actions', to: '/actions' }, { label: 'Board' }]}
        actions={
          <>
            <select aria-label="Filter by owner" className="input w-48" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">All owners</option>
              {userOptions(db, ['action_owner', 'dept_owner', 'audit_manager']).map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
            <ActionNav active="board" />
          </>
        }
      />
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {lanes.map((lane) => {
          const cards = actions.filter((a) => a.status === lane);
          return (
            <section key={lane} aria-label={label(lane)} className="rounded-lg bg-sunken p-2">
              <h2 className="mb-2 flex justify-between px-1 text-xs font-semibold">
                {label(lane)} <span className="text-muted">{cards.length}</span>
              </h2>
              <ul className="space-y-2">
                {cards.map((a) => (
                  <li key={a.id} className={clsx('panel p-2', isActionOverdue(a, today) && 'border-bad')}>
                    <div className="flex justify-between gap-1">
                      <Link className="link" to={`/actions/${a.id}`}>
                        {a.ref}
                      </Link>
                      <span className={clsx('text-xs', isActionOverdue(a, today) ? 'text-bad' : 'text-muted')}>{formatDate(a.dueDate, db.settings)}</span>
                    </div>
                    <p className="my-1 text-xs">{a.actionPlan}</p>
                    <p className="mb-1 text-xs text-muted">{userName(db, a.ownerId)}</p>
                    <div className="flex flex-wrap gap-1">{steps(a)}</div>
                  </li>
                ))}
                {cards.length === 0 && <li className="px-1 py-3 text-center text-xs text-muted">Empty</li>}
              </ul>
            </section>
          );
        })}
      </div>
      {overlays}
    </>
  );
}

export function ActionDetail() {
  const { id } = useParams();
  const db = useDb();
  const run = useRun();
  const navigate = useNavigate();
  const { open, form } = useForm();
  const { archiveButton, dialog } = useRecordActions();
  const { steps, overlays } = useActionSteps();
  const canWrite = useCan('action.write');
  const a = db.actions.find((x) => x.id === id);
  if (!a) return <NotFound what="corrective action" back="/actions" />;
  const f = db.findings.find((x) => x.id === a.findingId);

  return (
    <>
      <PageHeader
        title={`${a.ref} · corrective action`}
        crumbs={[{ label: 'Actions', to: '/actions' }, { label: a.ref }]}
        meta={
          <>
            <StatusBadge status={a.status} />
            {isActionOverdue(a, todayISO()) && <Badge tone="bad">Overdue</Badge>}
            {a.archived && <Badge>Archived</Badge>}
          </>
        }
        actions={
          <>
            {steps(a)}
            {canWrite && ['planned', 'in_progress', 'reopened'].includes(a.status) && (
              <button type="button" className="btn btn-sm" onClick={() => open(actionForm(db, run, { action: a }))}>
                <Pencil size={13} /> Edit
              </button>
            )}
            {canWrite && (
              <button type="button" className="btn btn-sm" onClick={() => open(actionForm(db, run, { action: a, copy: true, done: (n) => navigate(`/actions/${n}`) }))}>
                <Copy size={13} /> Duplicate
              </button>
            )}
            {archiveButton('action', a)}
          </>
        }
      />
      <div className="space-y-3">
        <Panel title="Plan and verification">
          <Details
            items={[
              ['Finding', <Link key="f" className="link" to={`/findings/${a.findingId}`}>{f?.ref}</Link>],
              ['Owner', userName(db, a.ownerId)],
              ['Verifier', userName(db, a.verifierId)],
              ['Due date', formatDate(a.dueDate, db.settings)],
              ['Submitted', formatDate(a.submittedAt, db.settings)],
              ['Closed', formatDate(a.closedAt, db.settings)],
              ['Cause note', a.causeNote],
              ['Action plan', a.actionPlan],
              ['Evidence note', a.evidenceNote],
              ['Evidence reference', a.evidenceRef],
              ['Closure decision', a.closureDecision ? label(a.closureDecision) : 'Not decided'],
              ['Verification note', a.verificationNote],
            ]}
          />
        </Panel>
        {f && (
          <Panel title="Linked finding">
            <p className="flex flex-wrap items-center gap-2">
              <Link className="link" to={`/findings/${f.id}`}>
                {f.ref}
              </Link>
              <SeverityBadge severity={f.severity} />
              <StatusBadge status={f.status} />
              <span>{f.description}</span>
            </p>
          </Panel>
        )}
        <HistoryTabs entityType="action" entityId={a.id} events={a.history} />
      </div>
      {form}
      {dialog}
      {overlays}
    </>
  );
}
