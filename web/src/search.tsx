/** Odoo-style search bar: text + facets, Filters / Group By / Favorites menus. */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs, type Domain, type Model } from './api.ts';
import { useMeta } from './App.tsx';
import { PERIODS, periodDomain, resolveTokens, orDomains } from './domain.ts';
import { groupOptions } from './views.tsx';

export interface SearchState {
  text: string;
  filters: string[];
  dates: { field: string; label: string; period: (typeof PERIODS)[number] }[];
  groupby: string[];
  favorite?: { id: number; name: string; domain: Domain; groupby?: string | null };
}
export const emptySearch: SearchState = { text: '', filters: [], dates: [], groupby: [] };

export function searchDomain(mo: Model, s: SearchState, uid: number): Domain {
  // as in Odoo: filters of one group are OR'ed, groups are AND'ed
  const groups = new Map<string, Domain[]>();
  for (const f of mo.filters ?? []) if (f.domain && s.filters.includes(f.label)) groups.set(f.group ?? '', [...(groups.get(f.group ?? '') ?? []), resolveTokens(f.domain, uid) as Domain]);
  return [...[...groups.values()].flatMap((g) => orDomains(g)), ...s.dates.flatMap((d) => periodDomain(d.field, d.period)), ...(s.favorite ? resolveTokens(s.favorite.domain, uid) : []),
    ...(s.filters.includes('__archived') ? [['active', '=', false]] : [])] as Domain;
}

function Menu({ label, children, open, setOpen }: { label: string; children: React.ReactNode; open: boolean; setOpen: (v: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open, setOpen]);
  return (
    <div ref={ref} className="relative">
      <button className={`rounded px-2 py-1 hover:bg-[#f1f3f5] ${open ? 'bg-[#e9ecef]' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>{label}</button>
      {open && <div className="absolute right-0 top-full z-40 mt-1 max-h-[70vh] min-w-56 overflow-y-auto rounded border border-line bg-white py-1 shadow-lg">{children}</div>}
    </div>
  );
}
const Item = ({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button className="flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-[#f1f3f5]" onClick={onClick}><span className="w-3 text-primary">{on ? '✓' : ''}</span>{children}</button>
);

export function SearchBar({ model, value, onChange }: { model: string; value: SearchState; onChange: (s: SearchState) => void }) {
  const meta = useMeta();
  const mo = meta.models[model];
  const [text, setText] = useState(value.text);
  const [menu, setMenu] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const favs = useQuery({ queryKey: ['favorites', model], queryFn: () => api('GET', `/m/ir.filters?${qs({ domain: [['model', '=', model]], fields: 'name,domain,groupby,user_id,is_default' })}`) });
  const applied = useRef(false);
  useEffect(() => {
    const d = favs.data?.rows?.find((f: any) => f.is_default && (!f.user_id || f.user_id[0] === meta.user.id));
    if (d && !applied.current) { applied.current = true; onChange({ ...value, favorite: { id: d.id, name: d.name, domain: d.domain ?? [], groupby: d.groupby }, groupby: d.groupby ? [d.groupby] : value.groupby }); }
  }, [favs.data]);
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const gLabel = (g: string) => mo.groupbys?.find((x) => x.field === g)?.label ?? groupOptions(mo).find(([k]) => k === g)?.[1] ?? g;
  const facets: { key: string; label: string; remove: () => void }[] = [
    // one facet per filter group, as in Odoo
    ...[...new Set(value.filters.map((l) => mo.filters?.find((f) => f.label === l)?.group ?? ''))].map((g) => {
      const ls = value.filters.filter((l) => (mo.filters?.find((f) => f.label === l)?.group ?? '') === g);
      return { key: `f${g}`, label: ls.join(' or '), remove: () => onChange({ ...value, filters: value.filters.filter((l) => !ls.includes(l)) }) };
    }),
    ...value.dates.map((d, i) => ({ key: `d${i}`, label: `${d.label}: ${d.period}`, remove: () => onChange({ ...value, dates: value.dates.filter((_, j) => j !== i) }) })),
    ...(value.groupby.length ? [{ key: 'g', label: `Group by ${value.groupby.map(gLabel).join(' › ')}`, remove: () => onChange({ ...value, groupby: [] }) }] : []),
    ...(value.favorite ? [{ key: 'fav', label: `★ ${value.favorite.name}`, remove: () => onChange({ ...value, favorite: undefined }) }] : []),
    ...(value.text ? [{ key: 't', label: `Search: ${value.text}`, remove: () => { setText(''); onChange({ ...value, text: '' }); } }] : []),
  ];
  const saveFavorite = async () => {
    const name = prompt('Name of this search:');
    if (!name) return;
    const domain = searchDomain(mo, value, meta.user.id);
    await api('POST', '/m/ir.filters', { name, model, user_id: meta.user.id, domain, groupby: value.groupby[0] ?? null, is_default: false });
    favs.refetch(); setMenu(null);
  };
  const dateFilters = (mo.filters ?? []).filter((f) => f.date);
  return (
    <div className="flex w-full max-w-2xl flex-col gap-1">
      <form className="flex min-h-8 flex-wrap items-center gap-1 rounded border border-line px-1" onSubmit={(e) => { e.preventDefault(); onChange({ ...value, text }); }}>
        {facets.map((f) => (
          <span key={f.key} className="inline-flex items-center gap-1 rounded bg-[#e7f0fb] px-1.5 py-0.5 text-[12px]">{f.label}
            <button type="button" aria-label={`Remove ${f.label}`} onClick={f.remove}>×</button></span>
        ))}
        <input className="min-w-40 flex-1 py-1 outline-none" placeholder={`Search ${mo.search.map((s) => mo.fields[s]?.label ?? s).join(', ')}…`} value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Backspace' && !text && facets.length) facets[facets.length - 1].remove(); }} />
        <button aria-label="Search" className="px-1">⌕</button>
      </form>
      <div className="flex justify-end gap-1 text-[13px]">
        <Menu label="▼ Filters" open={menu === 'f'} setOpen={(o) => setMenu(o ? 'f' : null)}>
          {(mo.filters ?? []).filter((f) => f.domain).map((f, i, a) => <div key={f.label} className={i && a[i - 1].group !== f.group ? 'border-t border-line' : ''}><Item on={value.filters.includes(f.label)} onClick={() => onChange({ ...value, filters: toggle(value.filters, f.label) })}>{f.label}</Item></div>)}
          {dateFilters.map((f) => (
            <div key={f.label} className="border-t border-line py-1">
              <div className="px-3 text-[11px] font-bold uppercase text-muted">{f.label}</div>
              {PERIODS.map((p) => { const on = value.dates.some((d) => d.field === f.date && d.period === p); return (
                <Item key={p} on={on} onClick={() => onChange({ ...value, dates: on ? value.dates.filter((d) => !(d.field === f.date && d.period === p)) : [...value.dates.filter((d) => d.field !== f.date), { field: f.date!, label: f.label, period: p }] })}>{p}</Item>); })}
            </div>
          ))}
          {mo.fields.active && <div className="border-t border-line"><Item on={value.filters.includes('__archived')} onClick={() => onChange({ ...value, filters: toggle(value.filters, '__archived') })}>Archived</Item></div>}
          {!mo.filters?.length && !mo.fields.active && <div className="px-3 py-1 text-muted">No predefined filters</div>}
        </Menu>
        <Menu label="≡ Group By" open={menu === 'g'} setOpen={(o) => setMenu(o ? 'g' : null)}>
          {(mo.groupbys ?? []).map((g) => <Item key={g.field} on={value.groupby.includes(g.field)} onClick={() => onChange({ ...value, groupby: value.groupby.includes(g.field) ? [] : [g.field] })}>{g.label}</Item>)}
          <div className="border-t border-line px-3 py-2">
            <select className="inp" value={custom} onChange={(e) => { setCustom(''); if (e.target.value) onChange({ ...value, groupby: [e.target.value] }); }} aria-label="Add custom group">
              <option value="">Add Custom Group…</option>{groupOptions(mo).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
        </Menu>
        <Menu label="★ Favorites" open={menu === 'v'} setOpen={(o) => setMenu(o ? 'v' : null)}>
          {(favs.data?.rows ?? []).map((f: any) => (
            <div key={f.id} className="flex items-center">
              <Item on={value.favorite?.id === f.id} onClick={() => onChange({ ...value, favorite: value.favorite?.id === f.id ? undefined : { id: f.id, name: f.name, domain: f.domain ?? [], groupby: f.groupby }, groupby: f.groupby ? [f.groupby] : value.groupby })}>{f.name}</Item>
              <button className="px-2 text-muted hover:text-red-700" title="Delete favorite" onClick={async () => { if (confirm(`Delete favorite "${f.name}"?`)) { await api('DELETE', `/m/ir.filters/${f.id}`); favs.refetch(); } }}>🗑</button>
            </div>
          ))}
          <div className="border-t border-line"><Item onClick={saveFavorite}>Save current search…</Item></div>
        </Menu>
      </div>
    </div>
  );
}
