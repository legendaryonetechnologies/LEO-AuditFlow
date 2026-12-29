import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useCan, useRun } from '@/data/store';
import { deleteRecord, setArchived, type ArchivableKind, type DeletableKind } from '@/domain/actions/admin';
import type { Database } from '@/domain/types';
import { Empty, Panel } from '@/ui/base';
import type { Filter } from '@/ui/DataTable';
import type { Option } from '@/ui/form';
import { useConfirm } from '@/ui/overlay';

export const viewFilter = <T extends { archived: boolean }>(): Filter<T> => ({
  key: 'view',
  label: 'Records',
  options: [
    { value: 'archived', label: 'Archived' },
    { value: 'all', label: 'All incl. archived' },
  ],
  match: (r, v) => v === 'all' || r.archived,
});

export const statusFilter = <T extends { status: string }>(values: readonly string[], text: (s: string) => string): Filter<T> => ({
  key: 'status',
  label: 'Status',
  options: values.map((v) => ({ value: v, label: text(v) })),
  match: (r, v) => r.status === v,
});

export const userOptions = (db: Database, roles?: string[], current?: string): Option[] =>
  db.users
    .filter((u) => u.id === current || (u.active && !u.archived && (!roles || roles.includes(u.role))))
    .map((u) => ({ value: u.id, label: u.name, hint: db.departments.find((d) => d.id === u.departmentId)?.name }));

export const departmentOptions = (db: Database, current?: string): Option[] =>
  db.departments.filter((d) => d.id === current || (d.active && !d.archived)).map((d) => ({ value: d.id, label: d.name, hint: d.site }));

export const programOptions = (db: Database, current?: string): Option[] =>
  db.programs.filter((p) => p.id === current || (p.active && !p.archived)).map((p) => ({ value: p.id, label: p.name, hint: p.ref }));

export const toOptions = (values: string[]): Option[] => values.map((v) => ({ value: v, label: v }));

export function NotFound({ what = 'page', back = '/' }: { what?: string; back?: string }) {
  return (
    <Panel>
      <h1 className="sr-only">Not found</h1>
      <Empty
        title={`That ${what} does not exist`}
        hint="It may have been removed by a data reset or restore, or the link is mistyped."
        action={
          <Link className="btn" to={back}>
            Go back
          </Link>
        }
      />
    </Panel>
  );
}

/** Archive, restore and safe-delete buttons with confirmation. */
export function useRecordActions() {
  const run = useRun();
  const navigate = useNavigate();
  const { ask, dialog } = useConfirm();
  const canArchive = useCan('record.archive');
  const canSettings = useCan('settings.manage');

  const archive = (kind: ArchivableKind, ids: string[], archived: boolean) => {
    const what = ids.length === 1 ? 'this record' : `${ids.length} records`;
    ask({
      title: archived ? 'Archive' : 'Restore',
      message: archived ? `Archive ${what}? History is kept and it can be restored.` : `Restore ${what}?`,
      confirmLabel: archived ? 'Archive' : 'Restore',
      onConfirm: () => run((ctx) => setArchived(ctx, kind, ids, archived), archived ? 'Archived' : 'Restored').ok,
    });
  };

  const archiveButton = (kind: ArchivableKind, record: { id: string; archived: boolean }) => {
    const allowed = kind === 'department' || kind === 'user' ? canSettings : canArchive;
    if (!allowed) return null;
    const Icon = record.archived ? ArchiveRestore : Archive;
    return (
      <button type="button" className="btn btn-sm" onClick={() => archive(kind, [record.id], !record.archived)}>
        <Icon size={13} /> {record.archived ? 'Restore' : 'Archive'}
      </button>
    );
  };

  const deleteButton = (kind: DeletableKind, id: string, then?: string) => (
    <button
      type="button"
      className="btn btn-sm btn-danger"
      onClick={() =>
        ask({
          title: 'Delete permanently',
          message: 'This removes the unused record. It cannot be undone.',
          confirmLabel: 'Delete',
          danger: true,
          onConfirm: () => {
            if (then) navigate(then);
            const ok = run((ctx) => deleteRecord(ctx, kind, id), 'Deleted').ok;
            if (!ok && then) navigate(-1);
            return ok;
          },
        })
      }
    >
      <Trash2 size={13} /> Delete
    </button>
  );

  return { archive, archiveButton, deleteButton, dialog, ask, canArchive };
}
