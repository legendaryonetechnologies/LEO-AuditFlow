import { useState } from 'react';
import { useDb, useRun } from '@/data/store';
import { addComment } from '@/domain/actions/core';
import { formatDateTime } from '@/domain/dates';
import { userName } from '@/domain/selectors';
import { ROLE_LABELS, type EntityType, type StatusEvent } from '@/domain/types';
import { Empty, label, Panel } from './base';

const FIELD_LABELS: Record<string, string> = {
  departmentId: 'Department',
  ownerId: 'Owner',
  auditorId: 'Auditor',
  reviewerId: 'Reviewer',
  verifierId: 'Verifier',
  templateId: 'Checklist version',
  programId: 'Program',
  plannedDate: 'Planned date',
  dueDate: 'Due date',
  targetDate: 'Target date',
};

export function StatusTrail({ events }: { events: StatusEvent[] }) {
  const db = useDb();
  return (
    <ol className="space-y-2">
      {[...events].reverse().map((e, i) => (
        <li key={i} className="border-l-2 border-amber pl-3">
          <p className="font-medium">{e.from ? `${label(e.from)} → ${label(e.to)}` : label(e.to)}</p>
          {e.note && <p>{e.note}</p>}
          <p className="text-xs text-muted">
            {userName(db, e.byId)} · {formatDateTime(e.at, db.settings)}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function ActivityList({ entityId, limit = 100 }: { entityId?: string; limit?: number }) {
  const db = useDb();
  const entries = (entityId ? db.activity.filter((a) => a.entityId === entityId) : db.activity).slice(0, limit);
  if (!entries.length) return <Empty title="No activity recorded yet" />;
  return (
    <ul className="divide-y divide-line">
      {entries.map((a) => (
        <li key={a.id} className="py-1.5">
          <p>{a.summary}</p>
          <p className="text-xs text-muted">
            {userName(db, a.actorId)} ({ROLE_LABELS[a.role]}) · {formatDateTime(a.at, db.settings)}
          </p>
          {a.changes.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-amber-ink">Prior values ({a.changes.length})</summary>
              <ul className="mt-1 space-y-0.5">
                {a.changes.map((c) => (
                  <li key={c.field}>
                    <span className="font-medium">{FIELD_LABELS[c.field] ?? label(c.field)}:</span> <s className="text-muted">{c.from}</s> → {c.to}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

function Discussion({ entityType, entityId }: { entityType: EntityType; entityId: string }) {
  const db = useDb();
  const run = useRun();
  const [text, setText] = useState('');
  const comments = db.comments.filter((c) => c.entityId === entityId);
  return (
    <Panel title={`Comments (${comments.length})`}>
      <ul className="mb-3 space-y-2">
        {comments.map((c) => (
          <li key={c.id} className="rounded-md bg-sunken p-2">
            <p className="whitespace-pre-wrap">{c.text}</p>
            <p className="text-xs text-muted">
              {userName(db, c.authorId)} · {formatDateTime(c.at, db.settings)}
            </p>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (run((ctx) => addComment(ctx, entityType, entityId, text), 'Comment added').ok) setText('');
        }}
      >
        <textarea aria-label="New comment" className="input" rows={2} maxLength={1000} placeholder="Add a comment (stored only in this browser)" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn btn-sm mt-2" disabled={!text.trim()}>
          Post comment
        </button>
      </form>
    </Panel>
  );
}

export function HistoryTabs({ entityType, entityId, events }: { entityType: EntityType; entityId: string; events?: StatusEvent[] }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="History and revisions">
        {events && events.length > 0 && (
          <div className="mb-3 border-b border-line pb-3">
            <StatusTrail events={events} />
          </div>
        )}
        <ActivityList entityId={entityId} />
      </Panel>
      <Discussion entityType={entityType} entityId={entityId} />
    </div>
  );
}
