import { Download } from 'lucide-react';
import { useState } from 'react';
import { useCan, useDb, useStore } from '@/data/store';
import { exportCsv, exportPdf, exportXlsx, type Sheet } from '@/utils/export';

export function ExportButtons({ sheet }: { sheet: () => Sheet }) {
  const allowed = useCan('data.export');
  const settings = useDb().settings;
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState(false);
  if (!allowed) return null;
  const run = async (kind: 'csv' | 'xlsx' | 'pdf') => {
    setBusy(true);
    try {
      const data = sheet();
      if (kind === 'csv') exportCsv(data);
      else if (kind === 'xlsx') await exportXlsx(data);
      else await exportPdf(data, settings);
      toast('success', `${kind.toUpperCase()} download prepared: ${data.rows.length} row(s).`);
    } catch (e) {
      console.error(e);
      toast('error', 'The export could not be created.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="no-print inline-flex items-center gap-1" role="group" aria-label="Export current selection">
      <Download size={14} className="text-muted" aria-hidden />
      {(['csv', 'xlsx', 'pdf'] as const).map((k) => (
        <button key={k} type="button" className="btn btn-sm" disabled={busy} onClick={() => void run(k)}>
          {k === 'xlsx' ? 'Excel' : k.toUpperCase()}
        </button>
      ))}
    </span>
  );
}
