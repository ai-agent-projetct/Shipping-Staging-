import { useMemo, useState } from 'react';
import { useTagColors } from './fields.tsx';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, fmt, type Domain, type Field, type Model } from './api.ts';
import { useMeta } from './App.tsx';

type Key = unknown; // group value: string | boolean | [id, name] | null
export const keyStr = (v: Key) => JSON.stringify(v ?? null);
const INTERVALS = ['year', 'quarter', 'month', 'day'] as const;

export function keyLabel(f: Field | undefined, v: Key): string {
  if (v === null || v === undefined || v === '') return 'None';
  if (f?.type === 'bool') return v ? 'Yes' : 'No';
  return fmt(f, v) || String(v);
}
/** Order group keys: selection by option order, everything else by label. */
export function sortKeys(f: Field | undefined, keys: Key[]) {
  const idx = (v: Key) => f?.options?.findIndex(([k]) => k === v) ?? -1;
  return [...keys].sort((a, b) => (a === null ? 1 : b === null ? -1 : f?.type === 'sel' ? idx(a) - idx(b) : keyLabel(f, a).localeCompare(keyLabel(f, b), undefined, { numeric: true })));
}
/** Domain selecting one group value (date keys become a [start, end) range). */
export function groupDomain(mo: Model, spec: string, v: Key): Domain {
  const [name, interval] = spec.split(':');
  const f = mo.fields[name];
  if (v === null || v === undefined) return [[name, '=', false]];
  if (f.type === 'date' || f.type === 'dt') {
    const s = String(v);
    const y = Number(s.slice(0, 4));
    const [start, end] = interval === 'year' ? [`${y}-01-01`, `${y + 1}-01-01`]
      : interval === 'quarter' ? (() => { const qn = Number(s.slice(-1)); const m0 = (qn - 1) * 3 + 1; return [`${y}-${String(m0).padStart(2, '0')}-01`, m0 + 3 > 12 ? `${y + 1}-01-01` : `${y}-${String(m0 + 3).padStart(2, '0')}-01`]; })()
      : interval === 'day' ? [s, new Date(Date.parse(s + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)]
      : (() => { const m = Number(s.slice(5, 7)); return [`${s}-01`, m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`]; })();
    return [[name, '>=', start], [name, '<', end]];
  }
  return [[name, '=', Array.isArray(v) ? v[0] : v]];
}
export function groupOptions(mo: Model) {
  const out: [string, string][] = [];
  for (const f of Object.values(mo.fields)) {
    if (['sel', 'm2o', 'bool'].includes(f.type)) out.push([f.name, f.label]);
    else if (f.type === 'date' || f.type === 'dt') for (const i of INTERVALS) out.push([`${f.name}:${i}`, `${f.label}: ${i[0].toUpperCase()}${i.slice(1)}`]);
  }
  return out.sort((a, b) => a[1].localeCompare(b[1]));
}

// ---------------- Kanban ----------------
export function KanbanView({ model, domain, term, base }: { model: string; domain: Domain; term: string; base: string }) {
  const mo = useMeta().models[model];
  const nav = useNavigate();
  const qc = useQueryClient();
  const groupable = useMemo(() => groupOptions(mo).filter(([k]) => !k.includes(':')), [mo]);
  const [group, setGroup] = useState(mo.kanban?.group ?? mo.state ?? '');
  const [err, setErr] = useState('');
  const gf = group ? mo.fields[group] : undefined;
  const cardFields = (mo.kanban?.fields ?? mo.list.filter((c) => c !== mo.rec && c !== group).slice(0, 4)).filter((c) => mo.fields[c] && c !== group);
  const k = mo.kanban;
  const fields = [...new Set([mo.rec, ...(group ? [group] : []), ...cardFields, ...[k?.image, k?.imageKind, k?.tags].filter(Boolean) as string[]])].join(',');
  const rowsQ = useQuery({ queryKey: ['list', model, 'kanban', domain, term, fields], queryFn: () => api('GET', `/m/${model}?${qs({ domain, q: term, limit: 400, fields })}`) });
  const groupsQ = useQuery({ queryKey: ['list', model, 'kanban-groups', domain, term, group], enabled: !!group, queryFn: () => api<any[]>('GET', `/m/${model}/group?${qs({ domain, q: term, groupby: group })}`) });
  // empty m2o columns stay visible as drop targets (like Odoo stage columns); ponytail: capped at 30 related values
  const relQ = useQuery({ queryKey: ['kanban-rel', gf?.relation], enabled: gf?.type === 'm2o', queryFn: () => api<[number, string][]>('GET', `/m/${gf!.relation}/name_search?limit=30`) });
  const rows: any[] = rowsQ.data?.rows ?? [];
  const counts = new Map((groupsQ.data ?? []).map((g) => [keyStr(gf?.type === 'm2o' ? g[group]?.[0] ?? null : g[group]), g]));
  const cols: { key: Key; value: Key; label: string; count: number }[] = !gf ? [] : (() => {
    const keys = gf.type === 'sel' ? [...gf.options!.map(([k]) => k), ...(counts.has('null') ? [null] : [])]
      : gf.type === 'bool' ? [true, false]
      : sortKeys(gf, [...new Map([...(relQ.data ?? []), ...(groupsQ.data ?? []).map((g) => g[group])].map((v) => [keyStr((v as any)?.[0] ?? null), v])).values()]);
    return keys.map((v) => { const id = gf.type === 'm2o' ? (v as any)?.[0] ?? null : v; return { key: id, value: v, label: keyLabel(gf, v), count: counts.get(keyStr(id))?.__count ?? 0 }; });
  })();
  const canDrag = !!gf && !gf.readonly && !(group === mo.state && mo.buttons?.length);
  const tagRel = k?.tags ? mo.fields[k.tags]?.relation : undefined;
  const tagColors = useTagColors(tagRel, [...new Set(rows.flatMap((r) => (k?.tags ? r[k.tags] ?? [] : []).map((x: any) => x[0])))] as number[]);
  const move = async (id: number, col: { value: Key }) => {
    setErr('');
    try { await api('PUT', `/m/${model}/${id}`, { [group]: col.value }); qc.invalidateQueries({ queryKey: ['list', model] }); }
    catch (e) { setErr((e as Error).message); }
  };
  const Card = ({ r }: { r: any }) => (
    <div draggable={canDrag} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(r.id))} onClick={() => nav(`${base}/${r.id}`)}
      className="cursor-pointer rounded border border-line bg-white p-2 shadow-sm hover:border-primary">
      <div className="flex gap-3">
        {k?.image && (
          <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded bg-[#f1f3f5] text-[34px] text-[#adb5bd]">
            {r[k.image] ? <img alt="" className="h-full w-full object-cover" src={`data:image/*;base64,${r[k.image]}`} /> : (k.imageKind && r[k.imageKind]) ? '🏢' : '👤'}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="mb-1 font-semibold uppercase">{r.display_name || `#${r.id}`}</div>
          {k?.tags && (r[k.tags] ?? []).length > 0 && <div className="flex flex-wrap gap-x-2 text-[12px]">{r[k.tags].map((t: any) => <span key={t[0]} className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full" style={{ background: tagColors.get(t[0]) || '#adb5bd' }} />{t[1]}</span>)}</div>}
          {cardFields.filter((c) => c !== k?.tags).map((c) => { const v = fmt(mo.fields[c], r[c]); return v ? <div key={c} className="truncate text-[12px]">{k?.plain ? null : <span className="text-muted">{mo.fields[c].label}: </span>}{v}</div> : null; })}
        </div>
      </div>
    </div>
  );
  return (
    <div className="flex h-full flex-col">
      <div className={`flex items-center gap-2 px-4 py-2 ${k?.plain ? 'hidden' : ''}`}>
        <label className="text-muted" htmlFor="kanban-group">Group by</label>
        <select id="kanban-group" className="btn" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">(none)</option>{groupable.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        {gf && !canDrag && <span className="text-[12px] text-muted">Drag disabled: change {gf.label.toLowerCase()} with the form buttons.</span>}
        {err && <span className="text-red-700" role="alert">{err}</span>}
      </div>
      {!gf ? (
        <div className={`grid gap-2 overflow-auto px-4 pb-4 ${k?.plain ? 'grid-cols-[repeat(auto-fill,minmax(300px,1fr))] pt-3' : 'grid-cols-[repeat(auto-fill,minmax(240px,1fr))]'}`}>{rows.map((r) => <Card key={r.id} r={r} />)}</div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4">
          {cols.map((col) => {
            const cards = rows.filter((r) => keyStr(gf.type === 'm2o' ? r[group]?.[0] ?? null : r[group] ?? (gf.type === 'bool' ? false : null)) === keyStr(col.key));
            return (
              <div key={keyStr(col.key)} className="flex w-64 shrink-0 flex-col rounded bg-pane"
                onDragOver={(e) => canDrag && e.preventDefault()} onDrop={(e) => { const id = Number(e.dataTransfer.getData('text/plain')); if (id) move(id, col); }}>
                <div className="flex items-center justify-between px-2 py-2 font-semibold"><span className="truncate">{col.label}</span><span className="rounded-full bg-white px-2 text-[12px] text-muted">{col.count}</span></div>
                <div className="flex flex-col gap-2 overflow-y-auto px-2 pb-2">
                  {cards.map((r) => <Card key={r.id} r={r} />)}
                  {col.count > cards.length && <div className="text-center text-[12px] text-muted">+{col.count - cards.length} more — narrow the search</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------- Pivot ----------------
export function PivotView({ model, domain, term }: { model: string; domain: Domain; term: string }) {
  const mo = useMeta().models[model];
  const nav = useNavigate();
  const options = useMemo(() => groupOptions(mo), [mo]);
  const numeric = Object.values(mo.fields).filter((f) => ['int', 'float', 'money'].includes(f.type));
  const firstM2o = mo.list.find((c) => mo.fields[c]?.type === 'm2o');
  const [rowSpec, setRowSpec] = useState(mo.pivot?.rows ?? mo.state ?? firstM2o ?? options[0]?.[0] ?? '');
  const [colSpec, setColSpec] = useState(mo.pivot?.cols ?? '');
  const [measures, setMeasures] = useState<string[]>(mo.pivot?.measures ?? numeric.filter((f) => mo.list.includes(f.name) && f.type === 'money').slice(0, 1).map((f) => f.name));
  const groupby = [rowSpec, colSpec].filter(Boolean);
  const { data, error, isFetching } = useQuery({
    queryKey: ['list', model, 'pivot', domain, term, groupby, measures], enabled: !!rowSpec,
    queryFn: () => api<any[]>('GET', `/m/${model}/group?${qs({ domain, q: term, groupby: groupby.join(','), measures: measures.join(',') })}`),
  });
  const field = (spec: string) => mo.fields[spec.split(':')[0]];
  const rf = field(rowSpec), cf = colSpec ? field(colSpec) : undefined;
  const rname = rowSpec.split(':')[0], cname = colSpec.split(':')[0];
  const ms = ['__count', ...measures];
  const mLabel = (m: string) => (m === '__count' ? 'Count' : mo.fields[m].label);
  const groups = data ?? [];
  const rowKeys = sortKeys(rf, [...new Map(groups.map((g) => [keyStr(g[rname]), g[rname]])).values()]);
  const colKeys = cf ? sortKeys(cf, [...new Map(groups.map((g) => [keyStr(g[cname]), g[cname]])).values()]) : [null];
  const cell = (rk: Key | undefined, ck: Key | undefined, m: string) => groups
    .filter((g) => (rk === undefined || keyStr(g[rname]) === keyStr(rk)) && (!cf || ck === undefined || keyStr(g[cname]) === keyStr(ck)))
    .reduce((s, g) => s + Number(g[m] ?? 0), 0);
  const num = (m: string, v: number) => (m === '__count' || mo.fields[m]?.type === 'int' ? v.toLocaleString() : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const drill = (rk?: Key, ck?: Key) => {
    const d: Domain = [...domain, ...(rk !== undefined ? groupDomain(mo, rowSpec, rk) : []), ...(cf && ck !== undefined ? groupDomain(mo, colSpec, ck) : [])];
    nav(`/m/${model}?${qs({ domain: d, title: mo.label })}`);
  };
  const exportCsv = () => {
    const esc = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const head = [rf?.label ?? '', ...colKeys.flatMap((ck) => ms.map((m) => `${cf ? keyLabel(cf, ck) + ' / ' : ''}${mLabel(m)}`)), ...(cf ? ms.map((m) => `Total / ${mLabel(m)}`) : [])];
    const lines = rowKeys.map((rk) => [keyLabel(rf, rk), ...colKeys.flatMap((ck) => ms.map((m) => cell(rk, ck, m))), ...(cf ? ms.map((m) => cell(rk, undefined, m)) : [])]);
    const csv = [head, ...lines].map((r) => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `${model}_pivot.csv`; a.click();
  };
  const td = 'border border-line px-2 py-1';
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <label className="text-muted" htmlFor="pv-rows">Rows</label>
        <select id="pv-rows" className="btn" value={rowSpec} onChange={(e) => setRowSpec(e.target.value)}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="text-muted" htmlFor="pv-cols">Columns</label>
        <select id="pv-cols" className="btn" value={colSpec} onChange={(e) => setColSpec(e.target.value)}><option value="">(none)</option>{options.filter(([k]) => k !== rowSpec).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className="btn" disabled={!colSpec} onClick={() => { setRowSpec(colSpec); setColSpec(rowSpec); }} title="Swap rows and columns">⇄ Flip</button>
        <details className="relative">
          <summary className="btn cursor-pointer list-none">Measures ({measures.length + 1})</summary>
          <div className="absolute z-30 mt-1 max-h-72 w-64 overflow-y-auto rounded border border-line bg-white p-2 shadow-lg">
            <label className="flex items-center gap-2 py-0.5 text-muted"><input type="checkbox" checked disabled /> Count</label>
            {numeric.map((f) => (
              <label key={f.name} className="flex items-center gap-2 py-0.5">
                <input type="checkbox" checked={measures.includes(f.name)} onChange={(e) => setMeasures(e.target.checked ? [...measures, f.name] : measures.filter((m) => m !== f.name))} />{f.label}
              </label>
            ))}
          </div>
        </details>
        <button className="btn ml-auto" onClick={exportCsv} disabled={!groups.length}>Export CSV</button>
      </div>
      {error && <div className="mx-4 mb-2 rounded bg-red-50 p-3 text-red-800">{(error as Error).message}</div>}
      <div className={`min-h-0 flex-1 overflow-auto px-4 pb-4 ${isFetching ? 'opacity-60' : ''}`}>
        <table className="border-collapse text-[12px]">
          <thead className="bg-[#eef2f7]">
            {cf && (
              <tr><th className={td} />{colKeys.map((ck) => <th key={keyStr(ck)} colSpan={ms.length} className={`${td} cursor-pointer text-center hover:underline`} onClick={() => drill(undefined, ck)}>{keyLabel(cf, ck)}</th>)}<th colSpan={ms.length} className={`${td} text-center`}>Total</th></tr>
            )}
            <tr><th className={`${td} text-left`}>{rf?.label}</th>{[...colKeys, ...(cf ? ['__total'] : [])].flatMap((ck) => ms.map((m) => <th key={`${keyStr(ck)}-${m}`} className={`${td} text-right font-semibold`}>{mLabel(m)}</th>))}</tr>
          </thead>
          <tbody>
            {rowKeys.map((rk) => (
              <tr key={keyStr(rk)} className="hover:bg-[#f8f9fa]">
                <th className={`${td} cursor-pointer text-left font-semibold hover:underline`} onClick={() => drill(rk)}>{keyLabel(rf, rk)}</th>
                {colKeys.flatMap((ck) => ms.map((m) => { const v = cell(rk, ck, m); return <td key={`${keyStr(ck)}-${m}`} className={`${td} cursor-pointer text-right tabular-nums hover:bg-[#e7f0fb]`} onClick={() => drill(rk, ck)}>{v ? num(m, v) : ''}</td>; }))}
                {cf && ms.map((m) => <td key={`t-${m}`} className={`${td} bg-[#f8f9fa] text-right font-semibold tabular-nums`}>{num(m, cell(rk, undefined, m))}</td>)}
              </tr>
            ))}
            <tr className="bg-[#eef2f7] font-bold">
              <th className={`${td} text-left`}>Total</th>
              {[...colKeys.map((ck) => [ck, true] as const), ...(cf ? [[undefined, false] as const] : [])].flatMap(([ck, isCol]) => ms.map((m) => <td key={`T-${keyStr(ck)}-${m}`} className={`${td} text-right tabular-nums`}>{num(m, cell(undefined, isCol ? ck : undefined, m))}</td>))}
            </tr>
            {!groups.length && !isFetching && <tr><td colSpan={99} className="py-8 text-center text-muted">No data.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
