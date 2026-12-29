import clsx from 'clsx';
import { ArrowDown, ArrowUp, Columns3, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDb, useStore, type TablePrefs } from '@/data/store';
import { Empty } from './base';
import { ExportButtons } from './ExportButtons';

export interface Column<T> {
  key: string;
  header: string;
  /** Plain value used for search, sort and export. */
  value: (row: T) => string | number;
  render?: (row: T) => ReactNode;
  defaultHidden?: boolean;
  wide?: boolean;
}

export interface Filter<T> {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  match: (row: T, value: string) => boolean;
}

export interface BulkAction<T> {
  label: string;
  run: (rows: T[]) => void;
}

interface Props<T> {
  id: string;
  title: string;
  rows: T[];
  columns: Column<T>[];
  rowId: (row: T) => string;
  filters?: Filter<T>[];
  /** Enables the from/to filter on this date. */
  date?: { label: string; value: (row: T) => string };
  actions?: (row: T) => ReactNode;
  bulk?: BulkAction<T>[];
  empty?: ReactNode;
  defaultSort?: TablePrefs['sort'];
}

const isArchived = (row: unknown) => !!(row as { archived?: boolean }).archived;

export function DataTable<T>({ id, title, rows, columns, rowId, filters = [], date, actions, bulk, empty, defaultSort = null }: Props<T>) {
  const pageSize = useDb().settings.display.pageSize;
  const stored = useStore((s) => s.ui.tables[id]);
  const setUi = useStore((s) => s.setUi);
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const prefs: TablePrefs = stored ?? { search: '', filters: {}, sort: defaultSort, hidden: columns.filter((c) => c.defaultHidden).map((c) => c.key) };
  const update = (patch: Partial<TablePrefs>) => {
    setUi({ tables: { ...useStore.getState().ui.tables, [id]: { ...prefs, ...patch } } });
    setPage(1);
  };

  // Drill-down links arrive as query parameters and replace the saved filters.
  useEffect(() => {
    if (![...params.keys()].length) return;
    const next: Record<string, string> = {};
    for (const [k, v] of params) if (k === 'from' || k === 'to' || filters.some((f) => f.key === k)) next[k] = v;
    update({ filters: next, search: '' });
    setParams({}, { replace: true });
    // Runs only when a new query string arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const q = prefs.search.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    for (const f of filters) {
      const v = prefs.filters[f.key];
      if (v && !f.match(row, v)) return false;
    }
    if (date) {
      const d = date.value(row).slice(0, 10);
      if (prefs.filters.from && d < prefs.filters.from) return false;
      if (prefs.filters.to && d > prefs.filters.to) return false;
    }
    // Archived records are hidden unless the view filter asks for them.
    if (isArchived(row) && !prefs.filters.view) return false;
    return !q || columns.some((c) => String(c.value(row)).toLowerCase().includes(q));
  });
  const sortColumn = columns.find((c) => c.key === prefs.sort?.key);
  if (sortColumn && prefs.sort) {
    const dir = prefs.sort.dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      const x = sortColumn.value(a);
      const y = sortColumn.value(b);
      return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }));
    });
  }

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const slice = filtered.slice((current - 1) * pageSize, current * pageSize);
  const visible = columns.filter((c) => !prefs.hidden.includes(c.key));
  const chosen = filtered.filter((r) => selected.has(rowId(r)));
  const activeFilters = Object.values(prefs.filters).some(Boolean) || !!prefs.search;
  const clear = () => update({ search: '', filters: {} });
  const select = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const key of ids) if (on) next.add(key);
    else next.delete(key);
    setSelected(next);
  };
  const cell = (c: Column<T>, row: T) => (c.render ? c.render(row) : c.value(row) === '' ? '—' : c.value(row));

  const describe = () => {
    const parts = Object.entries(prefs.filters)
      .filter(([, v]) => v)
      .map(([k, v]) => `${filters.find((f) => f.key === k)?.label ?? k}: ${filters.find((f) => f.key === k)?.options.find((o) => o.value === v)?.label ?? v}`);
    if (prefs.search) parts.push(`search "${prefs.search}"`);
    return parts.length ? `Filtered by ${parts.join('; ')}` : 'All current records';
  };

  return (
    <div className="panel">
      <div className="flex flex-wrap items-end gap-2 border-b border-line p-2">
        <label className="relative min-w-[11rem] flex-1">
          <span className="sr-only">Search {title}</span>
          <Search size={14} className="absolute left-2 top-2.5 text-muted" aria-hidden />
          <input className="input pl-7" placeholder={`Search ${title.toLowerCase()}…`} value={prefs.search} onChange={(e) => update({ search: e.target.value })} />
        </label>
        {filters.map((f) => (
          <label key={f.key} className="min-w-[8rem]">
            <span className="block text-[11px] text-muted">{f.label}</span>
            <select className="input" value={prefs.filters[f.key] ?? ''} onChange={(e) => update({ filters: { ...prefs.filters, [f.key]: e.target.value } })}>
              <option value="">{f.key === 'view' ? 'Current' : 'All'}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        {date &&
          (['from', 'to'] as const).map((k) => (
            <label key={k}>
              <span className="block text-[11px] text-muted">
                {date.label} {k}
              </span>
              <input type="date" className="input" value={prefs.filters[k] ?? ''} onChange={(e) => update({ filters: { ...prefs.filters, [k]: e.target.value } })} />
            </label>
          ))}
        {activeFilters && (
          <button type="button" className="btn btn-sm" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted">
        <span aria-live="polite">
          {filtered.length} of {rows.length} record(s){chosen.length > 0 && ` · ${chosen.length} selected`}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {chosen.length > 0 &&
            bulk?.map((b) => (
              <button
                key={b.label}
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  b.run(chosen);
                  setSelected(new Set());
                }}
              >
                {b.label}
              </button>
            ))}
          <details className="relative">
            <summary className="btn btn-sm cursor-pointer list-none">
              <Columns3 size={13} /> Columns
            </summary>
            <div className="absolute right-0 z-20 mt-1 w-52 rounded-md border border-line bg-panel p-2 text-ink shadow-lg">
              {columns.map((c) => (
                <label key={c.key} className="flex items-center gap-2 py-0.5">
                  <input
                    type="checkbox"
                    checked={!prefs.hidden.includes(c.key)}
                    onChange={(e) => update({ hidden: e.target.checked ? prefs.hidden.filter((h) => h !== c.key) : [...prefs.hidden, c.key] })}
                  />
                  {c.header}
                </label>
              ))}
            </div>
          </details>
          <ExportButtons
            sheet={() => ({
              title,
              scope: chosen.length ? `${chosen.length} selected record(s)` : describe(),
              headers: visible.map((c) => c.header),
              rows: (chosen.length ? chosen : filtered).map((r) => visible.map((c) => c.value(r))),
            })}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        rows.length === 0 && empty ? (
          empty
        ) : (
          <Empty
            title="Nothing matches this view"
            hint="Adjust the search or filters."
            action={
              activeFilters ? (
                <button type="button" className="btn" onClick={clear}>
                  Clear filters
                </button>
              ) : undefined
            }
          />
        )
      ) : (
        <>
          {/* Wide screens: table with horizontal scroll. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-t border-line">
              <thead className="bg-sunken">
                <tr>
                  {bulk && (
                    <th className="th w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        checked={slice.every((r) => selected.has(rowId(r)))}
                        onChange={(e) => select(slice.map(rowId), e.target.checked)}
                      />
                    </th>
                  )}
                  {visible.map((c) => {
                    const sorted = prefs.sort?.key === c.key ? prefs.sort.dir : null;
                    return (
                      <th key={c.key} className="th" aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap" onClick={() => update({ sort: { key: c.key, dir: sorted === 'asc' ? 'desc' : 'asc' } })}>
                          {c.header}
                          {sorted === 'asc' && <ArrowUp size={12} />}
                          {sorted === 'desc' && <ArrowDown size={12} />}
                        </button>
                      </th>
                    );
                  })}
                  {actions && <th className="th text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {slice.map((row) => (
                  <tr key={rowId(row)} className={clsx('border-t border-line', isArchived(row) && 'opacity-60')}>
                    {bulk && (
                      <td className="td">
                        <input type="checkbox" aria-label="Select row" checked={selected.has(rowId(row))} onChange={(e) => select([rowId(row)], e.target.checked)} />
                      </td>
                    )}
                    {visible.map((c) => (
                      <td key={c.key} className={clsx('td', c.wide && 'min-w-[14rem]')}>
                        {cell(c, row)}
                      </td>
                    ))}
                    {actions && <td className="td whitespace-nowrap text-right">{actions(row)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phones: stacked cards with every visible field. */}
          <ul className="border-t border-line md:hidden">
            {slice.map((row) => (
              <li key={rowId(row)} className="border-b border-line p-3 last:border-b-0">
                <dl className="grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1">
                  {visible.map((c) => (
                    <div key={c.key} className="contents">
                      <dt className="text-xs text-muted">{c.header}</dt>
                      <dd className="min-w-0 break-words">{cell(c, row)}</dd>
                    </div>
                  ))}
                </dl>
                {actions && <div className="mt-2 flex flex-wrap gap-2">{actions(row)}</div>}
              </li>
            ))}
          </ul>
        </>
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-end gap-2 border-t border-line px-3 py-2 text-xs" aria-label="Pagination">
          <button type="button" className="btn btn-sm" disabled={current === 1} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          <span>
            Page {current} of {pages}
          </span>
          <button type="button" className="btn btn-sm" disabled={current === pages} onClick={() => setPage(current + 1)}>
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
