import clsx from 'clsx';
import { ChevronRight, Inbox } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

export type Tone = 'neutral' | 'ok' | 'bad' | 'warn' | 'info' | 'amber';

const TONES: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  ok: 'bg-ok/10 text-ok',
  bad: 'bg-bad/10 text-bad',
  warn: 'bg-warn/10 text-warn',
  info: 'bg-info/10 text-info',
  amber: 'bg-amber-soft text-amber-ink',
};

export const Badge = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={clsx('inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium', TONES[tone])}>{children}</span>
);

const STATUS_TONES: Record<string, Tone> = {
  published: 'ok',
  approved: 'ok',
  closed: 'ok',
  verified_closed: 'ok',
  in_review: 'info',
  submitted: 'info',
  pending_verification: 'info',
  in_progress: 'amber',
  in_action: 'amber',
  open: 'warn',
  returned: 'bad',
  reopened: 'bad',
  rejected: 'bad',
};

export const label = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ') : '—');

export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS_TONES[status] ?? 'neutral'}>{label(status)}</Badge>;

const SEVERITY_TONES: Record<string, Tone> = { Critical: 'bad', High: 'warn', Medium: 'amber' };
export const SeverityBadge = ({ severity }: { severity: string }) => <Badge tone={SEVERITY_TONES[severity] ?? 'neutral'}>{severity}</Badge>;

export interface Crumb {
  label: string;
  to?: string;
}

export function PageHeader({ title, crumbs, meta, actions }: { title: string; crumbs?: Crumb[]; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="no-print mb-0.5 flex flex-wrap items-center gap-1 text-xs text-muted">
            {crumbs.map((c, i) => (
              <span key={c.label} className="flex items-center gap-1">
                {i > 0 && <ChevronRight size={12} aria-hidden />}
                {c.to ? (
                  <Link className="hover:text-ink hover:underline" to={c.to}>
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-lg font-semibold leading-tight">{title}</h1>
        {meta && <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">{meta}</div>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Panel({ title, actions, children, className, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={clsx('panel min-w-0', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h2 className="panel-title">{title}</h2>
          <div className="no-print flex gap-2">{actions}</div>
        </div>
      )}
      <div className={flush ? '' : 'p-3'}>{children}</div>
    </section>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-8 text-center">
      <Inbox size={22} className="text-muted" aria-hidden />
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-md text-xs text-muted">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Details({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="break-words">{v === '' || v === null || v === undefined ? '—' : v}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface TabDef {
  id: string;
  label: string;
  content: ReactNode;
}

export function Tabs({ tabs }: { tabs: TabDef[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const base = useId();
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  if (!current) return null;
  return (
    <div>
      <div role="tablist" className="no-print mb-3 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${base}-${t.id}`}
            aria-selected={t.id === current.id}
            aria-controls={`${base}-panel`}
            tabIndex={t.id === current.id ? 0 : -1}
            className={clsx('-mb-px whitespace-nowrap border-b-2 px-3 py-1.5 font-medium', t.id === current.id ? 'border-amber' : 'border-transparent text-muted hover:text-ink')}
            onClick={() => setActive(t.id)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              const next = tabs[(i + step + tabs.length) % tabs.length]!;
              setActive(next.id);
              document.getElementById(`${base}-${next.id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-${current.id}`}>
        {current.content}
      </div>
    </div>
  );
}

export function Progress({ value, label: text }: { value: number; label: string }) {
  return (
    <div role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={text} className="h-1.5 w-full overflow-hidden rounded bg-sunken">
      <div className="h-full bg-amber" style={{ width: `${value}%` }} />
    </div>
  );
}
