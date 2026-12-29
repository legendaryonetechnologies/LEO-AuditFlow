import { useState } from 'react';
import { useDb, useRun, useStore, useUser } from '@/data/store';
import { applyMapping, autoMapping, commitImport, IMPORT_FIELDS, previewImport, type ImportTarget, type Mapping, type Row } from '@/domain/import';
import { Badge } from '@/ui/base';
import { Modal } from '@/ui/overlay';
import { download, toCsv } from '@/utils/export';

const MAX_BYTES = 1_000_000;
const MAX_ROWS = 500;

async function readRows(file: File): Promise<{ headers: string[]; rows: Row[] }> {
  const XLSX = await import('xlsx');
  // CSV is read as text so dates stay exactly as typed.
  const book = /\.csv$/i.test(file.name)
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheet = book.Sheets[book.SheetNames[0] ?? ''];
  if (!sheet) throw new Error('No sheet found.');
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' });
  const headers = (matrix[0] ?? []).map((h) => String(h).trim()).filter(Boolean);
  if (!headers.length) throw new Error('The first row must contain column headings.');
  const rows = matrix
    .slice(1)
    .filter((r) => r.some((c) => String(c).trim() !== ''))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, String(r[i] ?? '')])));
  return { headers, rows };
}

export function ImportWizard({ target, templateId = '', onClose }: { target: ImportTarget; templateId?: string; onClose: () => void }) {
  const db = useDb();
  const user = useUser();
  const run = useRun();
  const toast = useStore((s) => s.toast);
  const fields = IMPORT_FIELDS[target];
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: Row[] } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [error, setError] = useState('');

  const preview = file ? previewImport(db, user, target, applyMapping(file.rows, mapping), templateId) : [];
  const valid = preview.filter((p) => !p.errors.length);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    setFile(null);
    if (f.size > MAX_BYTES) return setError('Choose a file under 1 MB.');
    try {
      const data = await readRows(f);
      if (!data.rows.length) return setError('The file has headings but no rows.');
      if (data.rows.length > MAX_ROWS) return setError(`Import at most ${MAX_ROWS} rows at a time.`);
      setFile({ name: f.name, ...data });
      setMapping(autoMapping(target, data.headers));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    }
  };

  return (
    <Modal title={target === 'audits' ? 'Import scheduled audits' : 'Import checklist items'} onClose={onClose} wide>
      <div className="space-y-3">
        <p className="text-xs text-muted">CSV or Excel, first row as headings. Nothing is saved until you confirm; rows with errors and duplicates are skipped.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept=".csv,.xlsx,.xls" aria-label="Choose import file" onChange={(e) => void choose(e.target.files?.[0])} />
          <button type="button" className="btn btn-sm" onClick={() => download(`auditflow-${target}-template.csv`, toCsv(fields.map((f) => f.key), [fields.map((f) => f.example)]), 'text/csv')}>
            Download sample CSV
          </button>
        </div>
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
        {file && (
          <>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-1 font-medium">Column mapping</legend>
              {fields.map((f) => (
                <label key={f.key} className="flex items-center gap-2">
                  <span className="w-40 shrink-0 text-xs">
                    {f.label}
                    {f.required && ' *'}
                  </span>
                  <select className="input" value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                    <option value="">Not mapped</option>
                    {file.headers.map((h) => (
                      <option key={h}>{h}</option>
                    ))}
                  </select>
                </label>
              ))}
            </fieldset>
            <p aria-live="polite" className="font-medium">
              {valid.length} of {preview.length} row(s) ready to import from {file.name}
            </p>
            <div className="max-h-60 overflow-auto rounded-md border border-line">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-sunken">
                  <tr>
                    <th className="th">Row</th>
                    <th className="th">Data</th>
                    <th className="th">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((p) => (
                    <tr key={p.line} className="border-t border-line">
                      <td className="td">{p.line}</td>
                      <td className="td">{Object.values(p.values).filter(Boolean).join(' · ')}</td>
                      <td className="td">{p.errors.length ? <span className="text-bad">{p.errors.join(' ')}</span> : <Badge tone="ok">Ready</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!valid.length}
            onClick={() => {
              const result = run((ctx) => commitImport(ctx, target, valid.map((v) => v.values), templateId));
              if (!result.ok) return;
              toast('success', `Imported ${result.value} row(s).`);
              onClose();
            }}
          >
            Import {valid.length || ''} row(s)
          </button>
        </div>
      </div>
    </Modal>
  );
}
