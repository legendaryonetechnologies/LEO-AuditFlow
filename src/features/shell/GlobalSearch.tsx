import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDb } from '@/data/store';
import { allItems } from '@/domain/scoring';
import { deptName, userName } from '@/domain/selectors';
import type { Database } from '@/domain/types';
import { Modal } from '@/ui/overlay';

interface Hit {
  type: string;
  title: string;
  detail: string;
  path: string;
}

function index(db: Database): Hit[] {
  return [
    ...db.programs.map((p) => ({ type: 'Program', title: `${p.ref} ${p.name}`, detail: deptName(db, p.departmentId), path: `/programs/${p.id}` })),
    ...db.templates.map((t) => ({ type: 'Checklist', title: `${t.ref} v${t.version} ${t.name}`, detail: allItems(t.sections).map((i) => i.text).join(' '), path: `/templates/${t.id}` })),
    ...db.audits.map((a) => ({ type: 'Audit', title: `${a.ref} ${a.title}`, detail: `${deptName(db, a.departmentId)} · ${userName(db, a.auditorId)} · ${a.scopeNote}`, path: `/audits/${a.id}` })),
    ...db.findings.map((f) => ({ type: 'Finding', title: `${f.ref} ${f.category}`, detail: f.description, path: `/findings/${f.id}` })),
    ...db.actions.map((a) => ({ type: 'Action', title: `${a.ref} ${userName(db, a.ownerId)}`, detail: a.actionPlan, path: `/actions/${a.id}` })),
    ...db.reports.map((r) => ({ type: 'Report', title: `${r.ref} v${r.version}`, detail: r.resultSummary, path: `/reports/${r.id}` })),
    ...db.users.map((u) => ({ type: 'Staff', title: u.name, detail: u.email, path: '/settings/staff' })),
    ...db.departments.map((d) => ({ type: 'Department', title: d.name, detail: d.site, path: '/settings/departments' })),
  ];
}

export function GlobalSearch() {
  const db = useDb();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = open && terms.length ? index(db).filter((h) => terms.every((t) => `${h.type} ${h.title} ${h.detail}`.toLowerCase().includes(t))).slice(0, 20) : [];
  const close = () => {
    setOpen(false);
    setQuery('');
    setCursor(0);
  };
  const go = (h: Hit) => {
    close();
    navigate(h.path);
  };

  return (
    <>
      <button type="button" className="btn min-w-0 flex-1 justify-start text-muted sm:max-w-sm" onClick={() => setOpen(true)}>
        <Search size={14} />
        <span className="truncate">Search records</span>
        <kbd className="ml-auto hidden rounded border border-line px-1 text-[10px] sm:inline">Ctrl K</kbd>
      </button>
      {open && (
        <Modal title="Search all records" onClose={close}>
          <input
            autoFocus
            className="input"
            role="combobox"
            aria-expanded={hits.length > 0}
            aria-controls="search-results"
            aria-activedescendant={hits[cursor] ? `hit-${cursor}` : undefined}
            aria-label="Search term"
            placeholder="Reference, title, person, question…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => Math.min(c + 1, hits.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => Math.max(c - 1, 0));
              } else if (e.key === 'Enter' && hits[cursor]) go(hits[cursor]);
            }}
          />
          <ul id="search-results" role="listbox" className="mt-2 max-h-[55vh] overflow-auto">
            {terms.length > 0 && hits.length === 0 && <li className="px-2 py-3 text-muted">No records match.</li>}
            {hits.map((h, i) => (
              <li key={`${h.path}-${h.title}`} id={`hit-${i}`} role="option" aria-selected={i === cursor}>
                <button type="button" tabIndex={-1} className={`block w-full rounded px-2 py-1.5 text-left ${i === cursor ? 'bg-sunken' : ''}`} onMouseEnter={() => setCursor(i)} onClick={() => go(h)}>
                  <span className="text-xs text-muted">{h.type}</span>
                  <span className="block font-medium">{h.title}</span>
                  <span className="block truncate text-xs text-muted">{h.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
