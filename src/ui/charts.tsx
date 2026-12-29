import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useDb } from '@/data/store';
import { Empty } from './base';

function useChartTheme() {
  const theme = useDb().settings.theme;
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  // Pair validated for colour-vision separation and 3:1 contrast on each surface.
  return dark
    ? { a: '#c4861a', b: '#4a8fd4', grid: '#403e44', ink: '#aba598', tip: { background: '#222226', border: '1px solid #403e44', color: '#f2ecde' } }
    : { a: '#b87400', b: '#2a6fb0', grid: '#ded5c1', ink: '#625d54', tip: { background: '#fffdf7', border: '1px solid #ded5c1', color: '#212124' } };
}

function DataFallback({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted">View data table</summary>
      <table className="mt-1 w-full">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className="th">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[0])} className="border-t border-line">
              {r.map((c, i) => (
                <td key={i} className="td">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Single-series horizontal bars with direct value labels; optional drill-down. */
export function BarsChart({ label, data, onSelect }: { label: string; data: { name: string; value: number }[]; onSelect?: (name: string) => void }) {
  const t = useChartTheme();
  if (!data.some((d) => d.value)) return <Empty title="No data for this selection" />;
  return (
    <figure aria-label={label}>
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 30 + 12)}>
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 30, top: 0, bottom: 0 }}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="name" width={128} tickLine={false} axisLine={false} tick={{ fill: t.ink, fontSize: 11 }} />
          <Tooltip cursor={{ fill: t.grid, opacity: 0.3 }} contentStyle={t.tip} itemStyle={{ color: t.tip.color }} />
          <Bar dataKey="value" name="Count" fill={t.a} barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false} cursor={onSelect ? 'pointer' : undefined} onClick={(d: { name?: string }) => d.name && onSelect?.(d.name)}>
            <LabelList dataKey="value" position="right" fill={t.ink} fontSize={11} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      {/* Keyboard route to the same drill-down. */}
      {onSelect && (
        <div className="sr-only focus-within:not-sr-only">
          {data.map((d) => (
            <button key={d.name} type="button" className="btn btn-sm m-0.5" onClick={() => onSelect(d.name)}>
              Open {d.name}: {d.value}
            </button>
          ))}
        </div>
      )}
      <DataFallback caption={label} head={['Item', 'Count']} rows={data.map((d) => [d.name, d.value])} />
    </figure>
  );
}

export function FlowChart({ data }: { data: { month: string; raised: number; verified: number }[] }) {
  const t = useChartTheme();
  if (!data.length) return <Empty title="No findings or closures in this selection" />;
  return (
    <figure aria-label="Findings raised and actions verified by month">
      <ResponsiveContainer width="100%" height={210}>
        <BarChart data={data} margin={{ left: -28, right: 4, top: 4, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke={t.grid} />
          <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: t.grid }} tick={{ fill: t.ink, fontSize: 11 }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: t.ink, fontSize: 11 }} />
          <Tooltip cursor={{ fill: t.grid, opacity: 0.3 }} contentStyle={t.tip} />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span style={{ color: t.ink }}>{v}</span>} />
          <Bar dataKey="raised" name="Findings raised" fill={t.a} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
          <Bar dataKey="verified" name="Actions verified" fill={t.b} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <DataFallback caption="Monthly flow" head={['Month', 'Findings raised', 'Actions verified']} rows={data.map((d) => [d.month, d.raised, d.verified])} />
    </figure>
  );
}

export function ScoreTrend({ data }: { data: { name: string; date: string; score: number }[] }) {
  const t = useChartTheme();
  if (!data.length) return <Empty title="No approved audits in this selection" />;
  return (
    <figure aria-label="Configured score of approved audits over time">
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ left: -22, right: 12, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={t.grid} />
          <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: t.grid }} tick={{ fill: t.ink, fontSize: 10 }} />
          <YAxis domain={[0, 100]} unit="%" tickLine={false} axisLine={false} tick={{ fill: t.ink, fontSize: 11 }} />
          <Tooltip contentStyle={t.tip} formatter={(v: number) => [`${v}%`, 'Score']} />
          <Line dataKey="score" stroke={t.a} strokeWidth={2} dot={{ r: 4, fill: t.a }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
      <DataFallback caption="Scores" head={['Audit', 'Date', 'Score %']} rows={data.map((d) => [d.name, d.date, d.score])} />
    </figure>
  );
}
