import clsx from 'clsx';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { RunResult } from '@/data/store';
import { Modal } from './overlay';

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

/** Searchable selector for linked records. */
export function SearchSelect({
  id,
  value,
  options,
  onChange,
  disabled,
  invalid,
}: {
  id?: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listId = useId();
  const selected = options.find((o) => o.value === value);
  const matches = options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(query.toLowerCase())).slice(0, 50);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const pick = (o: Option) => {
    onChange(o.value);
    close();
  };
  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[cursor] ? `${listId}-${cursor}` : undefined}
        aria-invalid={invalid}
        className="input pr-7"
        disabled={disabled}
        autoComplete="off"
        placeholder="Search and select…"
        value={open ? query : (selected?.label ?? '')}
        onFocus={() => {
          setOpen(true);
          setCursor(0);
        }}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setCursor(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setCursor((c) => Math.min(c + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setCursor((c) => Math.max(c - 1, 0));
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            const m = matches[cursor];
            if (m) pick(m);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
      />
      <ChevronsUpDown size={14} className="pointer-events-none absolute right-2 top-2.5 text-muted" aria-hidden />
      {open && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-52 w-full overflow-auto rounded-md border border-line bg-panel py-1 shadow-lg">
          {matches.length === 0 && <li className="px-2.5 py-1.5 text-muted">No matches</li>}
          {matches.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={clsx('flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5', i === cursor && 'bg-sunken')}
              onMouseEnter={() => setCursor(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
            >
              <span className="min-w-0">
                {o.label}
                {o.hint && <span className="block truncate text-xs text-muted">{o.hint}</span>}
              </span>
              {o.value === value && <Check size={14} className="shrink-0" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type Values = Record<string, string | number | boolean>;

export interface FieldDef {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'linked' | 'date' | 'number' | 'checkbox' | 'time' | 'email';
  required?: boolean;
  options?: Option[] | ((values: Values) => Option[]);
  help?: string;
  full?: boolean;
  disabled?: boolean;
  min?: number;
  max?: number;
  /** Other values to set when this one changes. */
  onSet?: (value: string | number | boolean, values: Values) => Values;
}

export function Field({ label, required, error, help, full, htmlFor, children }: { label: string; required?: boolean; error?: string; help?: string; full?: boolean; htmlFor: string; children: ReactNode }) {
  return (
    <div className={full ? 'sm:col-span-2' : ''}>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium">
        {label}
        {required && <span className="text-bad"> *</span>}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="mt-0.5 text-xs text-bad">
          {error}
        </p>
      ) : (
        help && <p className="mt-0.5 text-xs text-muted">{help}</p>
      )}
    </div>
  );
}

export function FormFields({ fields, values, errors, onChange }: { fields: FieldDef[]; values: Values; errors: Record<string, string>; onChange: (v: Values) => void }) {
  const base = useId();
  const set = (f: FieldDef, v: string | number | boolean) => {
    const next: Values = { ...values, [f.name]: v };
    onChange({ ...next, ...f.onSet?.(v, next) });
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `${base}-${f.name}`;
        const value = values[f.name] ?? '';
        const error = errors[f.name];
        const options = typeof f.options === 'function' ? f.options(values) : (f.options ?? []);
        const common = { id, disabled: f.disabled, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-error` : undefined };
        if (f.type === 'checkbox')
          return (
            <div key={f.name} className={f.full ? 'sm:col-span-2' : ''}>
              <label className="flex items-center gap-2">
                <input {...common} type="checkbox" className="h-4 w-4 accent-[rgb(var(--amber))]" checked={!!value} onChange={(e) => set(f, e.target.checked)} />
                {f.label}
              </label>
              {(error || f.help) && <p className={clsx('mt-0.5 text-xs', error ? 'text-bad' : 'text-muted')}>{error ?? f.help}</p>}
            </div>
          );
        return (
          <Field key={f.name} label={f.label} required={f.required} error={error} help={f.help} full={f.full || f.type === 'textarea'} htmlFor={id}>
            {f.type === 'textarea' ? (
              <textarea {...common} className="input" rows={3} value={String(value)} onChange={(e) => set(f, e.target.value)} />
            ) : f.type === 'select' ? (
              <select {...common} className="input" value={String(value)} onChange={(e) => set(f, e.target.value)}>
                <option value="">Choose…</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : f.type === 'linked' ? (
              <SearchSelect id={id} value={String(value)} options={options} disabled={f.disabled} invalid={!!error} onChange={(v) => set(f, v)} />
            ) : (
              <input
                {...common}
                className="input"
                type={f.type}
                min={f.min}
                max={f.max}
                value={String(value)}
                onChange={(e) => set(f, f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
}

export interface FormSpec {
  title: string;
  fields: FieldDef[];
  initial: Values;
  submitLabel: string;
  note?: (values: Values) => ReactNode;
  wide?: boolean;
  submit: (values: Values) => RunResult<unknown>;
}

function FormModal({ spec, onClose }: { spec: FormSpec; onClose: () => void }) {
  const [values, setValues] = useState(spec.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState('');
  return (
    <Modal title={spec.title} onClose={onClose} wide={spec.wide}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const missing = spec.fields.filter((f) => f.required && String(values[f.name] ?? '').trim() === '');
          if (missing.length) {
            setErrors(Object.fromEntries(missing.map((f) => [f.name, `${f.label} is required.`])));
            setSummary('Complete the required fields.');
            return;
          }
          const result = spec.submit(values);
          if (result.ok) return onClose();
          setErrors(result.error.fields);
          setSummary(result.error.message);
        }}
      >
        <FormFields fields={spec.fields} values={values} errors={errors} onChange={setValues} />
        {spec.note?.(values)}
        {summary && (
          <p role="alert" className="mt-3 rounded-md bg-bad/10 px-3 py-2 text-bad">
            {summary}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            {spec.submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function useForm() {
  const [spec, setSpec] = useState<FormSpec | null>(null);
  return { open: setSpec, form: spec ? <FormModal spec={spec} onClose={() => setSpec(null)} /> : null };
}
