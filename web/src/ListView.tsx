import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, fmt, can, type Domain, type Model } from './api.ts';
import { useMeta } from './App.tsx';
import { KanbanView, PivotView, groupDomain, keyLabel, keyStr, sortKeys } from './views.tsx';
import { FieldInput } from './fields.tsx';
import { SearchBar, emptySearch, searchDomain, type SearchState } from './search.tsx';

const PAGE = 80;
const VIEWS = [['list', '☰'], ['kanban', '▦'], ['pivot', '⊞']] as const;
const VIEW_TITLE: Record<string, string> = { list: 'List', kanban: 'Kanban', pivot: 'Pivot' };
const NUM = ['money', 'float', 'int'];

export default function ListView({ model, domain: baseDomain, ctx, title, base, defaultView, initialSearch }: { model: string; domain: Domain; ctx?: Record<string, unknown>; title: string; base: string; defaultView?: string; initialSearch?: { filters?: string[]; groupby?: string[] } }) {
  const meta = useMeta();
  const mo = meta.models[model];
  const nav = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState<SearchState>(() => { const f = new URLSearchParams(location.search).get('filters'); return { ...emptySearch, ...initialSearch, ...(f ? { filters: f.split(',') } : {}) }; });
  const [order, setOrder] = useState<string | undefined>();
  const [offset, setOffset] = useState(0);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [sp, setSp] = useSearchParams();
  const view = sp.get('view') ?? defaultView ?? 'list';
  const setView = (v: string) => setSp((p) => { const n = new URLSearchParams(p); v === (defaultView ?? 'list') ? n.delete('view') : n.set('view', v); return n; }, { replace: true });
  const variant = mo.listCtx && ctx?.[mo.listCtx.key] != null ? mo.listCtx.lists[String(ctx[mo.listCtx.key])] : undefined;
  const defaultCols = [...new Set([...(variant?.cols ?? mo.list), ...(mo.state && !mo.list.includes(mo.state) ? [mo.state] : [])])].filter((c) => mo.fields[c]);
  const [colPref, setColPref] = useState<string[] | null>(() => { try { const v = localStorage.getItem(`cols:${model}`); return v ? JSON.parse(v) : null; } catch { return null; } });
  const cols = (colPref ?? defaultCols).filter((c) => mo.fields[c]);
  const saveCols = (c: string[] | null) => { setColPref(c); try { c ? localStorage.setItem(`cols:${model}`, JSON.stringify(c)) : localStorage.removeItem(`cols:${model}`); } catch { /* storage unavailable */ } };
  const domain = [...baseDomain, ...searchDomain(mo, search, meta.user.id)] as Domain;
  const term = search.text;
  const group = search.groupby[0];
  const listQ = useQuery({ queryKey: ['list', model, domain, term, order, offset], enabled: view === 'list' && !group,
    queryFn: () => api('GET', `/m/${model}?${qs({ domain, q: term, order, limit: PAGE, offset, fields: cols.join(',') })}`) });
  const rows: any[] = listQ.data?.rows ?? [];
  const total: number = listQ.data?.total ?? 0;
  const ctxQ = ctx && Object.keys(ctx).length ? `?ctx=${encodeURIComponent(JSON.stringify(ctx))}` : '';
  const sortBy = (c: string) => { setOrder(order === `${c} asc` ? `${c} desc` : `${c} asc`); setOffset(0); };
  const open = (id: number, ids: number[]) => nav(`${base}/${id}`, { state: { ids } });
  const onSearch = (s: SearchState) => { setSearch(s); setOffset(0); setSel(new Set()); };
  const del = async () => {
    if (!confirm(`Delete ${sel.size} record(s)? This cannot be undone.`)) return;
    for (const id of sel) { try { await api('DELETE', `/m/${model}/${id}`); } catch (e) { alert(`#${id}: ${(e as Error).message}`); } }
    setSel(new Set()); qc.invalidateQueries({ queryKey: ['list', model] });
  };
  const archive = async (active: boolean) => {
    for (const id of sel) await api('PUT', `/m/${model}/${id}`, { active }).catch((e) => alert(e.message));
    setSel(new Set()); qc.invalidateQueries({ queryKey: ['list', model] });
  };
  // editable lists (Odoo editable="bottom"): rows are created and changed in place
  const [editing, setEditing] = useState<{ id: number | null; vals: Record<string, any> } | null>(null);
  const [editErr, setEditErr] = useState('');
  const startNew = async () => { setEditErr(''); setEditing({ id: null, vals: await api('GET', `/m/${model}/defaults?${qs({ ctx })}`).catch(() => ({})) }); };
  const saveRow = async () => {
    if (!editing) return;
    const body = Object.fromEntries(cols.filter((c) => !mo.fields[c].readonly).map((c) => [c, editing.vals[c] ?? null]));
    try {
      await (editing.id ? api('PUT', `/m/${model}/${editing.id}`, body) : api('POST', `/m/${model}`, body));
      setEditing(null); setEditErr(''); qc.invalidateQueries({ queryKey: ['list', model] });
    } catch (e) { setEditErr((e as Error).message); }
  };
  const setVal = (k: string, v: any) => setEditing((e) => e && { ...e, vals: { ...e.vals, [k]: v } });
  // "Next Activity" column (models with a chatter)
  const actQ = useQuery({ queryKey: ['acts', model, rows.map((r) => r.id).join(',')], enabled: !!mo.activity && rows.length > 0,
    queryFn: () => api<Record<string, { date: string; summary: string }>>('GET', `/activities/${model}?ids=${rows.map((r) => r.id).join(',')}`) });
  const actAfter = mo.activity ? (mo.activityAfter && cols.includes(mo.activityAfter) ? mo.activityAfter : cols.includes('user_id') ? 'user_id' : cols[cols.length - 1]) : null;
  const exportCsv = () => window.open(`/api/export/${model}?${qs({ domain, q: term, fields: cols.join(',') })}`, '_blank');
  return (
    <div className="flex h-full flex-col">
      <div className="no-print flex flex-wrap items-start gap-3 border-b border-line px-4 py-2">
        <div className="mr-auto">
          <div className="text-[18px] text-[#495057]">{title}</div>
          <div className="mt-1 flex gap-2">
            {editing ? <>
              <button className="btn btn-primary" onClick={saveRow}>Save</button>
              <button className="btn" onClick={() => { setEditing(null); setEditErr(''); }}>Discard</button>
            </> : !mo.noCreate && can(meta, model, 'c') && <><button className="btn btn-primary" onClick={() => (mo.editable ? startNew() : nav(`${base}/new${ctxQ}`))}>Create</button>
              {mo.upload && <UploadButton model={model} ctx={ctx} onDone={(id) => nav(`${base}/${id}`)} />}</>}
            <button className="btn" onClick={exportCsv} title="Export all records matching the search">⭳</button>
            {sel.size > 0 && (
              <details className="relative">
                <summary className="btn cursor-pointer list-none">⚙ Action ({sel.size})</summary>
                <div className="absolute z-30 mt-1 w-44 rounded border border-line bg-white py-1 shadow-lg">
                  <button className="block w-full px-3 py-1 text-left hover:bg-[#f1f3f5]" onClick={exportCsv}>Export</button>
                  {mo.fields.active && <button className="block w-full px-3 py-1 text-left hover:bg-[#f1f3f5]" onClick={() => archive(false)}>Archive</button>}
                  {mo.fields.active && <button className="block w-full px-3 py-1 text-left hover:bg-[#f1f3f5]" onClick={() => archive(true)}>Unarchive</button>}
                  <button className="block w-full px-3 py-1 text-left text-red-700 hover:bg-[#f1f3f5]" onClick={del}>Delete</button>
                </div>
              </details>
            )}
          </div>
        </div>
        <SearchBar model={model} value={search} onChange={onSearch} />
        <div className="flex flex-col items-end gap-1">
          {view === 'list' && !group ? (
            <div className="flex items-center gap-1 text-muted">
              {total ? `${offset + 1}-${Math.min(offset + PAGE, total)} / ${total}` : '0'}
              <button className="btn px-2" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} aria-label="Previous page">‹</button>
              <button className="btn px-2" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)} aria-label="Next page">›</button>
            </div>
          ) : <div className="h-7" />}
          <div className="flex" role="group" aria-label="View">
            {VIEWS.map(([v, l]) => <button key={v} title={VIEW_TITLE[v]} aria-label={VIEW_TITLE[v]} className={`btn -ml-px rounded-none px-2.5 first:rounded-l last:rounded-r ${view === v ? 'bg-[#e9ecef]' : ''}`} aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>)}
          </div>
        </div>
      </div>
      {view === 'kanban' ? <div className="min-h-0 flex-1"><KanbanView model={model} domain={domain} term={term} base={base} /></div>
        : view === 'pivot' ? <div className="min-h-0 flex-1"><PivotView model={model} domain={domain} term={term} /></div>
        : (
          <div className="min-h-0 flex-1 overflow-auto">
            {listQ.error && <div className="m-4 rounded bg-red-50 p-3 text-red-800">{(listQ.error as Error).message}</div>}
            {editErr && <div className="m-4 rounded bg-red-50 p-3 text-red-800" role="alert">{editErr}</div>}
            <table className="list">
              <thead><tr>
                <th className="w-8">{!group && <input type="checkbox" aria-label="Select all" checked={rows.length > 0 && rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />}</th>
                {cols.map((c) => {
                  const f = mo.fields[c];
                  return [<th key={c} className={`cursor-pointer select-none ${NUM.includes(f.type) ? 'text-right' : ''}`} onClick={() => sortBy(c)}>{variant?.labels?.[c] ?? f.label}{order?.startsWith(`${c} `) ? (order.endsWith('asc') ? ' ▴' : ' ▾') : ''}</th>,
                    c === actAfter && <th key="__act">Next Activity</th>];
                })}
                <th className="w-8 text-right"><OptionalCols mo={mo} cols={cols} defaults={defaultCols} onChange={saveCols} /></th>
              </tr></thead>
              {group
                ? <GroupedBody mo={mo} cols={cols} domain={domain} term={term} order={order} spec={group} sel={sel} setSel={setSel} open={open} />
                : (
                  <tbody className={listQ.isFetching ? 'opacity-60' : ''}>
                    {rows.map((r) => editing?.id === r.id
                      ? <EditRow key={r.id} mo={mo} cols={cols} vals={editing!.vals} setVal={setVal} onEnter={saveRow} />
                      : <Row key={r.id} mo={mo} cols={cols} r={r} sel={sel} setSel={setSel} act={actQ.data?.[r.id]} actAfter={actAfter}
                          onOpen={() => (mo.editable ? (setEditErr(''), setEditing({ id: r.id, vals: { ...r } })) : open(r.id, rows.map((x) => x.id)))} />)}
                    {editing && editing.id === null && <EditRow mo={mo} cols={cols} vals={editing.vals} setVal={setVal} onEnter={saveRow} />}
                    {!rows.length && !listQ.isFetching && !editing && <tr><td colSpan={cols.length + 2}><Empty create={!mo.noCreate} /></td></tr>}
                  </tbody>
                )}
            </table>
          </div>
        )}
    </div>
  );
}

function Badge({ mo, v }: { mo: Model; v: string }) {
  const cls = ['draft', 'created', 'registered', 'open'].includes(v) ? 'bg-[#e9ecef]' : ['cancel', 'cancelled', 'reject', 'bounced', 'rejected'].includes(v) ? 'bg-red-100 text-red-800'
    : ['done', 'posted', 'accept', 'paid', 'completed', 'd_o_generated', 'approved'].includes(v) ? 'bg-green-100 text-green-800' : 'bg-[#e7f0fb] text-[#174a8b]';
  return <span className={`rounded px-1.5 py-0.5 text-[11px] ${cls}`}>{fmt(mo.fields[mo.state!], v)}</span>;
}

/** Odoo activity clock: red overdue, orange today, green planned, grey none */
function ActivityClock({ act }: { act?: { date: string; summary: string } }) {
  const today = new Date().toLocaleDateString('sv');
  const tone = !act ? 'text-[#ced4da]' : act.date < today ? 'text-red-600' : act.date === today ? 'text-amber-500' : 'text-green-600';
  return <span className={`text-[15px] ${tone}`} title={act ? `${act.summary || 'Activity'} — due ${act.date}` : 'No activity planned'}>🕓</span>;
}
function EditRow({ mo, cols, vals, setVal, onEnter }: { mo: Model; cols: string[]; vals: any; setVal: (k: string, v: any) => void; onEnter: () => void }) {
  return (
    <tr className="bg-[#f8f9fa]" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } }}>
      <td />
      {cols.map((c) => <td key={c} className="min-w-28"><FieldInput compact field={mo.fields[c]} value={vals[c]} rec={vals} onChange={(v) => setVal(c, v)} /></td>)}
      <td />
    </tr>
  );
}

function Row({ mo, cols, r, sel, setSel, onOpen, act, actAfter }: { mo: Model; cols: string[]; r: any; sel: Set<number>; setSel: (s: Set<number>) => void; onOpen: () => void; act?: { date: string; summary: string }; actAfter?: string | null }) {
  const toggle = () => { const s = new Set(sel); s.has(r.id) ? s.delete(r.id) : s.add(r.id); setSel(s); };
  return (
    <tr className={`cursor-pointer ${mo.rowDecoration ? DECO_TEXT[mo.rowDecoration.values[r[mo.rowDecoration.field]]] ?? '' : ''}`} onClick={onOpen}>
      <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${r.display_name}`} checked={sel.has(r.id)} onChange={toggle} /></td>
      {cols.map((c) => {
        const f = mo.fields[c];
        return [<td key={c} className={NUM.includes(f.type) ? 'text-right tabular-nums' : 'max-w-72 truncate'}>{f.widget === 'remaining_days' ? <RemainingDays v={r[c]} hide={['paid', 'in_payment', 'reversed'].includes(r.payment_state)} />
          : (f.widget === 'badge' || (c === mo.state && f.decorations)) ? r[c] && <DecoBadge f={f} v={r[c]} />
          : c === mo.state ? r[c] && <Badge mo={mo} v={r[c]} /> : c === mo.rec && mo.listDisplay && r.display_name ? r.display_name : fmt(f, r[c], f.currencyField ? r[f.currencyField] : r.currency_id ?? r.amount_currency_id)}</td>,
          c === actAfter && <td key="__act"><ActivityClock act={act} /></td>];
      })}
      <td />
    </tr>
  );
}

/** Group header rows with counts + column sums; expanding a group loads its records. */
function GroupedBody({ mo, cols, domain, term, order, spec, sel, setSel, open }: {
  mo: Model; cols: string[]; domain: Domain; term: string; order?: string; spec: string; sel: Set<number>; setSel: (s: Set<number>) => void; open: (id: number, ids: number[]) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const name = spec.split(':')[0];
  const f = mo.fields[name];
  const measures = cols.filter((c) => ['money', 'float'].includes(mo.fields[c].type));
  const gq = useQuery({ queryKey: ['list', mo.name, 'groups', domain, term, spec, measures], queryFn: () => api<any[]>('GET', `/m/${mo.name}/group?${qs({ domain, q: term, groupby: spec, measures: measures.join(',') })}`) });
  const groups = gq.data ?? [];
  const keys = sortKeys(f, groups.map((g) => g[name]));
  const byKey = new Map(groups.map((g) => [keyStr(g[name]), g]));
  const label = (v: unknown) => (f.type === 'date' || f.type === 'dt' ? (v ?? 'None') as string : keyLabel(f, v));
  return (
    <tbody>
      {keys.map((k) => {
        const g = byKey.get(keyStr(k))!;
        const isOpen = expanded.has(keyStr(k));
        return [
          <tr key={`g-${keyStr(k)}`} className="cursor-pointer bg-[#f8f9fa] font-semibold" onClick={() => setExpanded((s) => { const n = new Set(s); n.has(keyStr(k)) ? n.delete(keyStr(k)) : n.add(keyStr(k)); return n; })}>
            <td>{isOpen ? '▾' : '▸'}</td>
            {cols.map((c, i) => <td key={c} className={NUM.includes(mo.fields[c].type) ? 'text-right tabular-nums' : ''}>{i === 0 ? `${label(k)} (${g.__count})` : measures.includes(c) ? fmt(mo.fields[c], g[c]) : ''}</td>)}
            <td />
          </tr>,
          isOpen && <GroupRows key={`r-${keyStr(k)}`} mo={mo} cols={cols} domain={[...domain, ...groupDomain(mo, spec, k)] as Domain} term={term} order={order} sel={sel} setSel={setSel} open={open} />,
        ];
      })}
      {!keys.length && !gq.isFetching && <tr><td colSpan={cols.length + 2}><Empty /></td></tr>}
    </tbody>
  );
}
function GroupRows({ mo, cols, domain, term, order, sel, setSel, open }: { mo: Model; cols: string[]; domain: Domain; term: string; order?: string; sel: Set<number>; setSel: (s: Set<number>) => void; open: (id: number, ids: number[]) => void }) {
  const q = useQuery({ queryKey: ['list', mo.name, 'grouprows', domain, term, order], queryFn: () => api('GET', `/m/${mo.name}?${qs({ domain, q: term, order, limit: 200, fields: cols.join(',') })}`) });
  const rows: any[] = q.data?.rows ?? [];
  return <>{rows.map((r) => <Row key={r.id} mo={mo} cols={cols} r={r} sel={sel} setSel={setSel} onOpen={() => open(r.id, rows.map((x) => x.id))} />)}
    {q.data?.total > rows.length && <tr><td /><td colSpan={cols.length} className="text-muted">… {q.data.total - rows.length} more — refine the search</td></tr>}</>;
}

/** Odoo's "No records available!" empty-list helper. */
function Empty({ create }: { create?: boolean }) {
  return (
    <div className="flex flex-col items-center py-16 text-center text-muted">
      <svg viewBox="0 0 120 90" className="mb-3 h-24 w-32" aria-hidden="true"><rect x="22" y="14" width="76" height="62" rx="6" fill="#f1f3f5" stroke="#ced4da" /><path d="M34 32h52M34 44h40M34 56h28" stroke="#ced4da" strokeWidth="4" strokeLinecap="round" /><circle cx="92" cy="66" r="14" fill="#fff" stroke="#adb5bd" strokeWidth="3" /><path d="M86 66h12" stroke="#adb5bd" strokeWidth="3" strokeLinecap="round" /></svg>
      <div className="text-[18px] font-semibold text-[#495057]">No records available!</div>
      {create && <div className="mt-1">Click <b>Create</b> to add a new record.</div>}
    </div>
  );
}

/** Column picker (Odoo optional columns); the choice is remembered per model in this browser. */
function OptionalCols({ mo, cols, defaults, onChange }: { mo: Model; cols: string[]; defaults: string[]; onChange: (c: string[] | null) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const extra = Object.values(mo.fields).filter((f) => !['o2m', 'm2m', 'bin', 'html', 'json', 'text'].includes(f.type) && !defaults.includes(f.name) && f.widget !== 'password').map((f) => f.name);
  const toggle = (c: string) => onChange(cols.includes(c) ? cols.filter((x) => x !== c) : [...cols, c]);
  return (
    <div ref={ref} className="relative inline-block" onClick={(e) => e.stopPropagation()}>
      <button className="px-1 text-muted hover:text-primary" title="Optional columns" aria-expanded={open} onClick={() => setOpen(!open)}>⋮</button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 max-h-96 w-60 overflow-y-auto rounded border border-line bg-white py-1 text-left font-normal shadow-lg">
          {[...defaults, ...extra].map((c) => <label key={c} className="flex items-center gap-2 px-3 py-0.5 hover:bg-[#f1f3f5]"><input type="checkbox" checked={cols.includes(c)} onChange={() => toggle(c)} />{mo.fields[c].label}</label>)}
          <button className="mt-1 w-full border-t border-line px-3 py-1 text-left text-primary hover:bg-[#f1f3f5]" onClick={() => onChange(null)}>Reset to default</button>
        </div>
      )}
    </div>
  );
}

const DECO_TEXT: Record<string, string> = { info: 'text-[#1f6fb5]', muted: 'text-[#adb5bd]', danger: 'text-[#d9534f]', warning: 'text-[#d98a00]', success: 'text-[#28a745]' };
const DECO_BADGE: Record<string, string> = { info: 'bg-[#17a2b8] text-white', muted: 'bg-[#e9ecef]', danger: 'bg-[#dc3545] text-white', warning: 'bg-[#ffc107] text-[#212529]', success: 'bg-[#28a745] text-white' };
/** Odoo badge widget: coloured by the field's decorations */
function DecoBadge({ f, v }: { f: Model['fields'][string]; v: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] ${DECO_BADGE[f.decorations?.[v] ?? ''] ?? 'border border-line bg-white text-[#495057]'}`}>{fmt(f, v)}</span>;
}
/** Odoo remaining_days widget: "Today", "In 3 days", "46 days ago" (red when past); the date itself beyond 99 days */
function RemainingDays({ v, hide }: { v?: string | null; hide?: boolean }) {
  if (!v || hide) return null;
  const days = Math.round((Date.parse(v.slice(0, 10)) - Date.parse(new Date().toLocaleDateString('sv'))) / 86400000);
  const [y, m, d] = v.slice(0, 10).split('-');
  const text = Math.abs(days) > 99 ? `${m}/${d}/${y}` : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : days > 0 ? `In ${days} days` : `${-days} days ago`;
  return <span className={days < 0 ? 'text-[#d9534f]' : days === 0 ? 'text-[#d98a00]' : ''}>{text}</span>;
}
/** "Upload": a new draft record (menu defaults) with the chosen file attached, then opened */
function UploadButton({ model, ctx, onDone }: { model: string; ctx?: Record<string, unknown>; onDone: (id: number) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const pick = (file?: File) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const rec = await api('POST', `/m/${model}`, { ...(ctx ?? {}) });
        await api('POST', '/m/ir.attachment', { name: file.name, res_model: model, res_id: rec.id, mimetype: file.type, file_size: file.size, datas: String(r.result).split(',')[1] });
        onDone(rec.id);
      } catch (e) { alert((e as Error).message); }
    };
    r.readAsDataURL(file);
  };
  return <><button className="btn" onClick={() => ref.current?.click()}>Upload</button><input ref={ref} type="file" hidden onChange={(e) => pick(e.target.files?.[0])} /></>;
}
