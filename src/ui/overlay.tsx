import clsx from 'clsx';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useStore } from '@/data/store';

/** Native modal dialog: focus is trapped and Escape closes it. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    if (d && !d.open) d.showModal();
    return () => {
      d?.close();
      opener?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={clsx('m-auto max-h-[92vh] w-[calc(100vw-1.5rem)] rounded-lg border border-line bg-panel p-0 text-ink shadow-xl', wide ? 'max-w-4xl' : 'max-w-xl')}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-panel px-4 py-2.5">
        <h2 id={titleId} className="font-semibold">
          {title}
        </h2>
        <button type="button" className="rounded p-1 hover:bg-sunken" onClick={onClose} aria-label="Close dialog">
          <X size={16} />
        </button>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

export interface ConfirmSpec {
  title: string;
  message: string;
  confirmLabel: string;
  /** When set, a reason box is shown; `required` blocks an empty reason. */
  reason?: { label: string; required: boolean };
  danger?: boolean;
  /** Return false to keep the dialog open. */
  onConfirm: (reason: string) => boolean | void;
}

function ConfirmBody({ spec, onClose }: { spec: ConfirmSpec; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState(false);
  return (
    <Modal title={spec.title} onClose={onClose}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (spec.reason?.required && !reason.trim()) return setError(true);
          if (spec.onConfirm(reason) !== false) onClose();
        }}
      >
        <p className="mb-3">{spec.message}</p>
        {spec.reason && (
          <label className="mb-3 block">
            <span className="mb-1 block text-xs font-medium">
              {spec.reason.label}
              {spec.reason.required ? ' (required)' : ' (optional)'}
            </span>
            <textarea className="input" rows={3} value={reason} autoFocus aria-invalid={error && !reason.trim()} onChange={(e) => setReason(e.target.value)} />
            {error && !reason.trim() && <span className="text-xs text-bad">A reason is required.</span>}
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={clsx('btn', spec.danger ? 'btn-danger' : 'btn-primary')}>
            {spec.confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function useConfirm() {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null);
  return { ask: setSpec, dialog: spec ? <ConfirmBody spec={spec} onClose={() => setSpec(null)} /> : null };
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismiss);
  return (
    <div aria-live="polite" className="no-print fixed bottom-3 right-3 z-50 flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2">
      {toasts.map((t) => {
        const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? XCircle : Info;
        return (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className="flex items-start gap-2 rounded-md border border-line bg-panel p-3 shadow-lg">
            <Icon size={16} className={clsx('mt-0.5 shrink-0', t.tone === 'success' ? 'text-ok' : t.tone === 'error' ? 'text-bad' : 'text-info')} />
            <p className="min-w-0 flex-1">{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
