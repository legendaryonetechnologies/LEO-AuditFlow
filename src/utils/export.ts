import type { Settings } from '@/domain/types';

export interface Sheet {
  title: string;
  /** Plain description of what was selected, printed with the export. */
  scope: string;
  headers: string[];
  rows: (string | number)[][];
}

export function download(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Text starting with a formula character is prefixed so spreadsheets do not evaluate it. */
export const safeCell = (v: string | number): string | number => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(headers: string[], rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const s = String(safeCell(v));
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

const fileBase = (title: string) => `auditflow-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export function exportCsv(sheet: Sheet): void {
  download(`${fileBase(sheet.title)}.csv`, `\uFEFF${toCsv(sheet.headers, sheet.rows)}`, 'text/csv;charset=utf-8');
}

export async function exportXlsx(sheet: Sheet): Promise<void> {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  const data = XLSX.utils.aoa_to_sheet([sheet.headers, ...sheet.rows.map((r) => r.map(safeCell))]);
  data['!cols'] = sheet.headers.map((h, i) => ({ wch: Math.min(50, Math.max(h.length, ...sheet.rows.map((r) => String(r[i] ?? '').length)) + 2) }));
  XLSX.utils.book_append_sheet(book, data, 'Data');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Report', sheet.title], ['Scope', sheet.scope], ['Rows', sheet.rows.length]]), 'Scope');
  XLSX.writeFile(book, `${fileBase(sheet.title)}.xlsx`);
}

/** Downscaled copy of the unmodified logo artwork for embedding in PDFs. */
async function logoData(): Promise<string | null> {
  try {
    const img = new Image();
    img.src = '/logo.png';
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    canvas.getContext('2d')!.drawImage(img, 0, 0, 160, 160);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/** Standard PDF fonts cover Latin-1 only. */
const latin = (v: string | number) =>
  String(v)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2019/g, "'")
    .replace(/\u20B9/g, 'Rs.')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\xFF\n]/g, '?');

export interface PdfSection {
  heading: string;
  text?: string;
  headers?: string[];
  rows?: (string | number)[][];
}

export async function buildPdf(title: string, sections: PdfSection[], settings: Settings, landscape = false, signatures?: string[]): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: settings.print.paper });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const logo = settings.print.showLogo ? await logoData() : null;
  if (logo) doc.addImage(logo, 'PNG', 14, 10, 14, 14);
  const left = logo ? 32 : 14;
  doc.setFont('helvetica', 'bold').setFontSize(13).text(latin(settings.company.name), left, 15);
  doc.setFont('helvetica', 'normal').setFontSize(8).text(latin(`${settings.company.address} | ${settings.company.phone} | ${settings.company.email}`), left, 19.5);
  doc.text(latin(settings.company.legalLine), left, 23);
  doc.setFont('helvetica', 'bold').setFontSize(12).text(latin(title), 14, 33);
  let y = 39;
  const room = (needed: number) => {
    if (y + needed > height - 18) {
      doc.addPage();
      y = 16;
    }
  };
  for (const s of sections) {
    room(18);
    doc.setFont('helvetica', 'bold').setFontSize(10).text(latin(s.heading), 14, y);
    y += 4;
    if (s.text) {
      doc.setFont('helvetica', 'normal').setFontSize(9);
      const lines = doc.splitTextToSize(latin(s.text), width - 28) as string[];
      for (const line of lines) {
        room(5);
        doc.text(line, 14, y);
        y += 4.2;
      }
      y += 2;
    }
    if (s.headers) {
      autoTable(doc, {
        startY: y,
        head: [s.headers.map(latin)],
        body: s.rows?.length ? s.rows.map((r) => r.map(latin)) : [[{ content: 'No records', colSpan: s.headers.length }]],
        styles: { fontSize: 7.5, cellPadding: 1.4, overflow: 'linebreak' },
        headStyles: { fillColor: [36, 36, 40], textColor: [246, 240, 225] },
        margin: { left: 14, right: 14, bottom: 18 },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
    }
  }
  if (signatures && settings.print.showSignatureLines) {
    room(24);
    y += 14;
    doc.setFont('helvetica', 'normal').setFontSize(8);
    signatures.forEach((s, i) => {
      const x = 14 + i * ((width - 28) / signatures.length);
      doc.line(x, y, x + 55, y);
      doc.text(latin(s), x, y + 4);
    });
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(110);
    doc.text(latin(settings.print.footer), 14, height - 9);
    doc.text(`Powered by Legendary One  |  Page ${p} of ${pages}`, width - 14, height - 9, { align: 'right' });
  }
  doc.save(`${fileBase(title)}.pdf`);
}

export const exportPdf = (sheet: Sheet, settings: Settings): Promise<void> =>
  buildPdf(sheet.title, [{ heading: sheet.scope, headers: sheet.headers, rows: sheet.rows }], settings, sheet.headers.length > 6);
