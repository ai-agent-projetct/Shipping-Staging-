import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs, fmt, type Field, type Domain } from './api.ts';
import { useMeta } from './App.tsx';
import { evalDomain } from './domain.ts';

/** Odoo tag colour palette (index = colour field value) */
export const TAG_COLORS = ['', '#F06050', '#F4A460', '#F7CD1F', '#6CC1ED', '#814968', '#EB7E7F', '#2C8397', '#475577', '#D6145F', '#30C381', '#9365B8'];
/** colours of the given related records, when that model has a colour field */
export function useTagColors(relation: string | undefined, ids: number[]) {
  const meta = useMeta();
  const has = !!relation && !!meta.models[relation]?.fields.color;
  const q = useQuery({ queryKey: ['tag-colors', relation, ids.join(',')], enabled: has && ids.length > 0, staleTime: 60000,
    queryFn: () => api('GET', `/m/${relation}?${qs({ domain: [['id', 'in', ids]], fields: 'color', limit: 200 })}`) });
  return new Map<number, string>((q.data?.rows ?? []).map((r: any) => [r.id, TAG_COLORS[r.color] ?? '']));
}
export function Tag({ name, color, onRemove }: { name: string; color?: string; onRemove?: () => void }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold ${color ? 'text-[#212529]' : 'border border-[#6c757d] bg-white font-normal text-[#495057]'}`} style={color ? { background: color } : undefined}>{name}
    {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${name}`}>✖</button>}</span>;
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`flex max-h-[90vh] w-full ${wide ? 'max-w-5xl' : 'max-w-lg'} flex-col rounded bg-white shadow-xl`}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3"><b className="text-[15px]">{title}</b><button onClick={onClose} aria-label="Close">✕</button></div>
        <div className="overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export function Many2One({ relation, value, onChange, domain, required, placeholder }: { relation: string; value: any; onChange: (v: any) => void; domain?: Domain; required?: boolean; placeholder?: string }) {
  const meta = useMeta();
  const [text, setText] = useState<string | null>(null);
  const [opts, setOpts] = useState<[number, string][]>([]);
  const [open, setOpen] = useState(false);
  const term = useDebounced(text ?? '');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api<[number, string][]>('GET', `/m/${relation}/name_search?${qs({ q: term, domain, limit: 8 })}`).then((r) => live && setOpts(r)).catch(() => {});
    return () => { live = false; };
  }, [term, open, relation, JSON.stringify(domain)]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setText(null); } };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  const rel = meta.models[relation];
  const canQuickCreate = rel && rel.fields[rel.rec]?.type === 'char' && text;
  const pick = (v: any) => { onChange(v); setText(null); setOpen(false); };
  return (
    <div ref={box} className="relative flex items-center">
      <input className={`inp ${required ? 'inp-req' : ''}`} placeholder={placeholder} value={text ?? (Array.isArray(value) ? value[1] ?? '' : '')}
        onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' && opts[0]) { e.preventDefault(); pick(opts[0]); } if (e.key === 'Escape') { setOpen(false); setText(null); } }} />
      {Array.isArray(value) && value[0] && <Link to={`/m/${relation}/${value[0]}`} className="px-1 text-primary" title="Open">↗</Link>}
      {Array.isArray(value) && !required && <button type="button" className="px-1 text-muted" onClick={() => pick(null)} title="Clear">×</button>}
      {open && (
        <div className="absolute left-0 top-full z-40 max-h-64 w-full min-w-56 overflow-y-auto rounded border border-line bg-white shadow-lg">
          {opts.map(([id, name]) => <button type="button" key={id} className="block w-full px-2 py-1 text-left hover:bg-[#f1f3f5]" onMouseDown={() => pick([id, name])}>{name}</button>)}
          {!opts.length && <div className="px-2 py-1 text-muted">No records</div>}
          {canQuickCreate && (
            <button type="button" className="block w-full px-2 py-1 text-left text-primary hover:bg-[#f1f3f5]" onMouseDown={async () => {
              try { const r = await api('POST', `/m/${relation}`, { [rel.rec]: text }); pick([r.id, r.display_name]); } catch (e) { alert((e as Error).message); }
            }}>Create “{text}”</button>
          )}
        </div>
      )}
    </div>
  );
}

export function Many2Many({ relation, value, onChange, domain, required, placeholder }: { relation: string; value: any[]; onChange: (v: any[]) => void; domain?: Domain; required?: boolean; placeholder?: string }) {
  const tags = (value ?? []).map((x: any) => (Array.isArray(x) ? x : [x, `#${x}`])) as [number, string][];
  const colors = useTagColors(relation, tags.map((t) => t[0]));
  return (
    <div className={`flex flex-wrap items-center gap-1 rounded border border-[#ced4da] px-1 ${required ? 'inp-req' : ''}`}>
      {tags.map(([id, name]) => <Tag key={id} name={name} color={colors.get(id)} onRemove={() => onChange(tags.filter((t) => t[0] !== id))} />)}
      <div className="min-w-40 flex-1 [&_.inp]:border-0 [&_.inp]:bg-transparent"><Many2One relation={relation} value={null} domain={[...(domain ?? []), ['id', 'not in', tags.map((t) => t[0])]]} onChange={(v) => v && onChange([...tags, v])} placeholder={placeholder ?? (tags.length ? '' : 'Add…')} /></div>
    </div>
  );
}
function TagList({ relation, value }: { relation?: string; value: any[] }) {
  const colors = useTagColors(relation, (value ?? []).map((x: any) => x[0]));
  return <span className="flex flex-wrap gap-1">{(value ?? []).map((x: any) => <Tag key={x[0]} name={x[1]} color={colors.get(x[0])} />)}</span>;
}

/** Odoo boolean_toggle: a switch */
function Toggle({ value, onChange, readonly, label }: { value: boolean; onChange: (v: boolean) => void; readonly?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={!!value} aria-label={label} disabled={readonly} onClick={() => onChange(!value)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${value ? 'bg-primary' : 'bg-[#ced4da]'} ${readonly ? 'cursor-default' : ''}`}>
    <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${value ? 'translate-x-4' : 'translate-x-0.5'}`}>{value && <span className="block text-center text-[10px] leading-4 text-primary">✓</span>}</span>
  </button>;
}
/** Odoo colour picker: one swatch per tag colour */
function ColorPicker({ value, onChange, readonly }: { value: number; onChange: (v: number) => void; readonly?: boolean }) {
  return <span className="flex flex-wrap gap-1" role="radiogroup" aria-label="Color">{TAG_COLORS.map((c, i) => (
    <button key={i} type="button" role="radio" aria-checked={Number(value ?? 0) === i} aria-label={i ? `Color ${i}` : 'No color'} disabled={readonly} onClick={() => onChange(i)}
      className={`h-5 w-7 rounded-sm border ${Number(value ?? 0) === i ? 'border-[#212529] ring-1 ring-[#212529]' : 'border-line'}`}
      style={{ background: c || 'linear-gradient(to top left, #fff calc(50% - 1px), #e03 50%, #fff calc(50% + 1px))' }} />))}</span>;
}
/** Odoo address block: street / street 2 / state, city, zip / country in one field */
function AddressBlock({ rec, setField, readonly }: { rec: any; setField?: (k: string, v: any) => void; readonly?: boolean }) {
  if (readonly || !setField) {
    const cityLine = [rec?.city_id?.[1] ?? rec?.city, rec?.state_id?.[1], rec?.zip].filter(Boolean).join(' ');
    return <div className="whitespace-pre-line">{[rec?.street, rec?.street2, cityLine, rec?.country_id?.[1]].filter(Boolean).join('\n')}</div>;
  }
  const inp = (k: string, ph: string) => <input className="inp" placeholder={ph} value={rec?.[k] ?? ''} onChange={(e) => setField(k, e.target.value)} />;
  return (
    <div className="space-y-1">
      {inp('street', 'Street...')}{inp('street2', 'Street 2...')}
      <div className="grid grid-cols-[1fr_1fr_0.7fr] gap-1">
        <Many2One relation="res.country.state" value={rec?.state_id} placeholder="State" onChange={(v) => setField('state_id', v)} />
        <Many2One relation="res.city" value={rec?.city_id} placeholder="City" onChange={(v) => { setField('city_id', v); setField('city', v?.[1] ?? null); }} />
        {inp('zip', 'ZIP')}
      </div>
      <Many2One relation="res.country" value={rec?.country_id} placeholder="Country" onChange={(v) => setField('country_id', v)} />
    </div>
  );
}

const toLocalDt = (v: any) => { if (!v) return ''; const d = new Date(v); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

/** User access rights like Odoo: one dropdown per application, checkboxes for standalone permissions. */
function GroupsByApp({ value, onChange, readonly }: { value: any[]; onChange: (v: any[]) => void; readonly?: boolean }) {
  const q = useQuery({ queryKey: ['all-groups'], queryFn: () => api('GET', `/m/res.groups?${qs({ limit: 500, order: 'id', fields: 'name,category' })}`) });
  const groups: { id: number; name: string; category: string | null }[] = q.data?.rows ?? [];
  const cats = [...new Set(groups.map((g) => g.category || 'Other'))];
  const byCat = (c: string) => groups.filter((g) => (g.category || 'Other') === c);
  const isCheck = (c: string) => c === 'Permissions' || c === 'Other' || byCat(c).length === 1;
  const sel = new Set((value ?? []).map((v: any) => (Array.isArray(v) ? v[0] : v)));
  const pair = (g: { id: number; name: string; category: string | null }) => [g.id, g.category ? `${g.category} / ${g.name}` : g.name];
  const setCat = (c: string, gid: number | null) => onChange([...(value ?? []).filter((v: any) => !byCat(c).some((g) => g.id === (Array.isArray(v) ? v[0] : v))), ...(gid ? [pair(groups.find((g) => g.id === gid)!)] : [])]);
  const toggle = (g: { id: number; name: string; category: string | null }) => onChange(sel.has(g.id) ? (value ?? []).filter((v: any) => (Array.isArray(v) ? v[0] : v) !== g.id) : [...(value ?? []), pair(g)]);
  const selects = cats.filter((c) => !isCheck(c)), checks = cats.filter(isCheck);
  return (
    <div className="w-full">
      <div className="grid-form two">
        {selects.map((c) => {
          const cur = byCat(c).find((g) => sel.has(g.id));
          return [<label key={`l${c}`}>{c}</label>, <div key={`v${c}`}>{readonly ? (cur?.name ?? '') : (
            <select className="inp" value={cur?.id ?? ''} onChange={(e) => setCat(c, e.target.value ? Number(e.target.value) : null)} aria-label={c}>
              <option value="" />{byCat(c).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>)}</div>];
        })}
      </div>
      {checks.map((c) => (
        <div key={c} className="mt-3">
          <h4 className="mb-1 border-b border-line pb-1 font-semibold text-section">{c === 'Permissions' ? 'Extra Rights' : c}</h4>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {byCat(c).map((g) => <label key={g.id} className="flex items-center gap-2"><input type="checkbox" disabled={readonly} checked={sel.has(g.id)} onChange={() => toggle(g)} />{g.name}</label>)}
          </div>
        </div>
      ))}
    </div>
  );
}

function ImageField({ value, onChange, readonly }: { value: string | null; onChange: (v: any) => void; readonly?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {value ? <img alt="" className="h-20 w-20 rounded border border-line object-cover" src={`data:image/*;base64,${value}`} /> : <div className="grid h-20 w-20 place-items-center rounded border border-dashed border-line text-muted">No image</div>}
      {!readonly && <input type="file" accept="image/*" aria-label="Upload image" onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; const r = new FileReader(); r.onload = () => onChange(String(r.result).split(',')[1] ?? ''); r.readAsDataURL(file); }} />}
    </div>
  );
}

/** Odoo priority widget: one star per level above "0". */
function Priority({ f, value, onChange, readonly }: { f: Field; value: any; onChange: (v: any) => void; readonly?: boolean }) {
  const levels = (f.options ?? []).slice(1);
  const cur = Number(value ?? 0);
  return <span className="inline-flex text-[16px]" role="radiogroup" aria-label={f.label}>{levels.map(([k, l], i) => (
    <button key={k} type="button" title={l} role="radio" aria-checked={cur === i + 1} disabled={readonly} className={`px-0.5 ${i < cur ? 'text-amber-500' : 'text-[#ced4da]'} ${readonly ? 'cursor-default' : ''}`}
      onClick={() => onChange(cur === i + 1 ? '0' : k)}>★</button>))}</span>;
}

/** Many2many shown as a table of the related records' columns (e.g. booking Vessel Details). */
function M2MTable({ f, value, onChange, readonly }: { f: Field; value: any[]; onChange: (v: any[]) => void; readonly?: boolean }) {
  const meta = useMeta();
  const rel = meta.models[f.relation!];
  const ids = (value ?? []).map((x: any) => (Array.isArray(x) ? x[0] : x));
  const cols = (f.cols ?? rel.list).filter((c) => rel.fields[c]);
  const q = useQuery({ queryKey: ['m2mt', f.relation, ids], enabled: ids.length > 0, queryFn: () => api('GET', `/m/${f.relation}?${qs({ domain: [['id', 'in', ids]], fields: cols.join(','), limit: 200 })}`) });
  const rows: any[] = ids.length ? q.data?.rows ?? [] : [];
  return (
    <div className="overflow-x-auto">
      <table className="list min-w-full">
        <thead><tr>{cols.map((c) => <th key={c}>{rel.fields[c].label}</th>)}{!readonly && <th className="w-8" />}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c}>{fmt(rel.fields[c], r[c])}</td>)}
            {!readonly && <td><button type="button" className="px-1 text-red-600" title="Remove" onClick={() => onChange((value ?? []).filter((x: any) => (Array.isArray(x) ? x[0] : x) !== r.id))}>🗑</button></td>}</tr>)}
          {!rows.length && readonly && <tr><td colSpan={cols.length} className="py-3 text-center text-muted">No records</td></tr>}
        </tbody>
      </table>
      {!readonly && <div className="mt-1 max-w-80"><Many2One relation={f.relation!} value={null} domain={[['id', 'not in', ids]]} placeholder="Add a line" onChange={(v) => v && onChange([...(value ?? []), v])} /></div>}
    </div>
  );
}

export function FieldInput({ field: f, value, onChange, readonly, compact, rec, onUnit, setField }: { field: Field; value: any; onChange: (v: any) => void; readonly?: boolean; compact?: boolean; rec?: any; onUnit?: (v: any) => void; setField?: (k: string, v: any) => void }) {
  if (f.widget === 'boolean_toggle') return <Toggle value={!!value} onChange={onChange} readonly={readonly || f.readonly} label={f.label} />;
  if (f.widget === 'color_picker') return <ColorPicker value={value} onChange={onChange} readonly={readonly || f.readonly} />;
  if (f.widget === 'address') return <AddressBlock rec={rec} setField={setField} readonly={readonly || f.readonly} />;
  if (f.widget === 'radio' && (readonly || f.readonly)) return (
    <span className="flex flex-wrap gap-4">{f.options!.map(([k, l]) => <label key={k} className="flex items-center gap-1"><input type="radio" disabled checked={value === k} readOnly />{l}</label>)}</span>);
  if (f.widget === 'priority') return <Priority f={f} value={value} onChange={onChange} readonly={readonly || f.readonly} />;
  if (f.widget === 'm2m_table') return <M2MTable f={f} value={value ?? []} onChange={onChange} readonly={readonly || f.readonly} />;
  // value + unit of measure side by side (Packs 1200 | Pieces); the unit is a dropdown while editing
  if (f.unit && !compact) {
    const u = rec?.[f.unit];
    return <span className="flex items-center gap-2"><span className="min-w-0 flex-1"><FieldInput field={{ ...f, unit: undefined }} value={value} onChange={onChange} readonly={readonly} rec={rec} /></span>
      {readonly || f.readonly || !onUnit ? <span className="text-muted">{Array.isArray(u) ? u[1] : ''}</span> : <span className="w-32 shrink-0"><Many2One relation="uom.uom" value={u} onChange={onUnit} /></span>}</span>;
  }
  if (f.widget === 'groups_by_app') return <GroupsByApp value={value ?? []} onChange={onChange} readonly={readonly || f.readonly} />;
  if (f.widget === 'image') return <ImageField value={value} onChange={onChange} readonly={readonly || f.readonly} />;
  if (f.widget === 'password') return readonly ? <span className="text-muted">••••••••</span>
    : <input type="password" autoComplete="new-password" className="inp" placeholder="Leave empty to keep the current password" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  if (readonly || f.readonly) {
    if (f.type === 'bin') return value ? <a className="text-primary" download="file" href={`data:application/octet-stream;base64,${value}`}>Download</a> : <span />;
    if (f.type === 'm2o' && Array.isArray(value)) return <Link className="text-primary" to={`/m/${f.relation}/${value[0]}`}>{value[1]}</Link>;
    if (f.type === 'o2m') return <One2Many field={f} value={value ?? []} onChange={onChange} readonly />;
    if (f.type === 'm2m') return <TagList relation={f.relation} value={value ?? []} />;
    if (f.type === 'bool') return <input type="checkbox" className="h-4 w-4" checked={!!value} disabled aria-label={f.label} />;
    if (f.type === 'html' && value) return <div className="whitespace-pre-wrap">{fmt(f, value)}</div>;
    const tone = f.color === 'red' ? 'text-red-600 font-semibold' : f.color === 'green' ? 'text-green-700 font-semibold' : '';
    return <span className={`${f.type === 'money' || f.type === 'float' || f.type === 'int' ? 'block tabular-nums' : 'whitespace-pre-wrap'} ${tone}`}>{fmt(f, value, rec?.currency_id ?? rec?.amount_currency_id)}</span>;
  }
  const req = f.required;
  const cls = `inp ${req ? 'inp-req' : ''}`;
  switch (f.type) {
    case 'm2o': return <Many2One relation={f.relation!} value={value} onChange={onChange} required={f.required} placeholder={f.placeholder} />;
    case 'm2m': return <Many2Many relation={f.relation!} value={value ?? []} onChange={onChange} required={f.required} placeholder={f.placeholder} />;
    case 'o2m': return <One2Many field={f} value={value ?? []} onChange={onChange} />;
    case 'bool': return <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
    case 'sel': if (f.widget === 'radio') return (
      <span className="flex flex-wrap gap-4" role="radiogroup" aria-label={f.label}>{f.options!.map(([k, l]) => (
        <label key={k} className="flex items-center gap-1"><input type="radio" name={f.name} checked={value === k} onChange={() => onChange(k)} />{l}</label>))}</span>
    ); return (
      <select className={cls} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="" />{f.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    );
    case 'int': case 'float': case 'money':
      return <input type="number" step={f.type === 'int' ? 1 : 'any'} className={`${cls} text-right tabular-nums`} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'date': return <input type="date" className={cls} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />;
    case 'dt': return <input type="datetime-local" className={cls} value={toLocalDt(value)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />;
    case 'text': case 'html': return compact
      ? <input className={cls} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      : <textarea className={`w-full rounded border border-[#ced4da] p-2 ${req ? 'inp-req' : ''}`} rows={f.type === 'html' ? 6 : 3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'bin': return (
      <span className="flex items-center gap-2">
        <input type="file" onChange={(e) => {
          const file = e.target.files?.[0]; if (!file) return;
          const r = new FileReader(); r.onload = () => onChange(String(r.result).split(',')[1] ?? ''); r.readAsDataURL(file);
        }} />
        {value && <a className="text-primary" download href={`data:application/octet-stream;base64,${value}`}>Download</a>}
      </span>
    );
    default: return <input className={cls} placeholder={f.placeholder} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  }
}

/** Grid of label/value pairs. */
export const isWide = (f: Field) => f.type === 'o2m' || f.widget === 'm2m_table' || f.widget === 'groups_by_app';
export function FieldGrid({ model, names, rec, set, two, three, ro }: { model: string; names: string[]; rec: any; set: (k: string, v: any) => void; two?: boolean; three?: boolean; ro?: boolean }) {
  const mo = useMeta().models[model];
  const fs = names.map((n) => mo.fields[n]).filter((f) => f && !(f.invisible && evalDomain(f.invisible, rec ?? {})));
  return (
    <div className={`grid-form ${three ? 'three' : two ? 'two' : ''}`}>
      {fs.map((f) => isWide(f) ? <div key={f.name} className="col-span-full min-w-0 py-1"><FieldInput field={f} value={rec?.[f.name]} onChange={(v) => set(f.name, v)} readonly={ro} rec={rec} /></div> : [
        <label key={`l-${f.name}`} htmlFor={`${model}-${f.name}`}>{(f.labelBy && f.labelBy[1][rec?.[f.labelBy[0]]]) || f.label}</label>,
        <div key={`v-${f.name}`} id={`${model}-${f.name}`} className="min-h-[26px] min-w-0 py-0.5"><FieldInput field={f} value={rec?.[f.name]} onChange={(v) => set(f.name, v)} readonly={ro} rec={rec} setField={set} onUnit={f.unit ? (v) => set(f.unit!, v) : undefined} /></div>,
      ])}
    </div>
  );
}

/** Inline editable child lines; ⤢ opens the full line form. */
export function One2Many({ field, value, onChange, readonly }: { field: Field; value: any[]; onChange: (v: any[]) => void; readonly?: boolean }) {
  const meta = useMeta();
  const child = meta.models[field.relation!];
  const [edit, setEdit] = useState<number | null>(null);
  const cols = (field.cols ?? child.list).filter((c) => c !== field.inverse && child.fields[c]); // a field can pick its own columns (the source's embedded tree)
  const update = (i: number, k: string, v: any) => onChange(value.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const add = async () => {
    const d = await api('GET', `/m/${child.name}/defaults`).catch(() => ({}));
    delete d[field.inverse!];
    Object.assign(d, field.filter ?? {});
    onChange([...value, d]); setEdit(child.list.length > 8 ? value.length : null);
  };
  const all = Object.values(child.fields).filter((f) => f.name !== field.inverse && f.type !== 'o2m' || (f.type === 'o2m' && f.name !== field.inverse)).map((f) => f.name);
  if (field.widget === 'o2m_cards') {
    const names = [...new Set(['type', child.rec, ...(child.form?.sections ?? []).flatMap((s) => s.fields)])].filter((n) => child.fields[n] && n !== field.inverse && child.fields[n].type !== 'o2m');
    return (
      <div>
        {!readonly && <button type="button" className="btn mb-2" onClick={async () => { await add(); setEdit(value.length); }}>Add</button>}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {value.map((r, i) => (
            <button key={r.id ?? `new-${i}`} type="button" className="rounded border border-line bg-white p-2 text-left hover:border-primary" onClick={() => setEdit(i)}>
              <b className="block">{r[child.rec] || 'New'}</b>
              {['email', 'phone', 'mobile'].map((k) => r[k] ? <span key={k} className="block truncate text-[12px] text-muted">{r[k]}</span> : null)}
            </button>
          ))}
        </div>
        {edit !== null && value[edit] && (
          <Modal wide title={`${readonly ? '' : 'Create: '}${field.label}`} onClose={() => setEdit(null)} footer={<>
            <button className="btn btn-primary" onClick={() => setEdit(null)}>{readonly ? 'Close' : 'Save & Close'}</button>
            {!readonly && <button className="btn" onClick={() => { onChange(value.filter((_, j) => j !== edit)); setEdit(null); }}>Remove</button>}</>}>
            <FieldGrid model={child.name} two names={names} rec={value[edit]} set={(k, v) => update(edit, k, v)} ro={readonly} />
          </Modal>
        )}
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="list min-w-full">
        <thead><tr>{cols.map((c) => <th key={c}>{child.fields[c].label}</th>)}<th className="w-14" /></tr></thead>
        <tbody>
          {value.map((r, i) => (
            <tr key={r.id ?? `new-${i}`} className={readonly ? 'cursor-pointer' : ''} onClick={readonly ? () => setEdit(i) : undefined}>
              {cols.map((c) => <td key={c} className="min-w-28"><FieldInput compact readonly={readonly} field={child.fields[c]} value={r[c]} rec={r} onChange={(v) => update(i, c, v)} /></td>)}
              <td className="whitespace-nowrap text-right">
                <button type="button" className="px-1 text-primary" title="Open line" onClick={(e) => { e.stopPropagation(); setEdit(i); }}>⤢</button>
                {!readonly && <button type="button" className="px-1 text-red-600" title="Delete line" onClick={() => onChange(value.filter((_, j) => j !== i))}>🗑</button>}
              </td>
            </tr>
          ))}
          {readonly && !value.length && <tr><td colSpan={cols.length + 1} className="py-3 text-center text-muted">No lines</td></tr>}
        </tbody>
      </table>
      {!readonly && <button type="button" className="mt-1 px-2 py-1 text-primary hover:underline" onClick={add}>Add a line</button>}
      {edit !== null && value[edit] && (
        <Modal wide title={child.label} onClose={() => setEdit(null)} footer={<button className="btn btn-primary" onClick={() => setEdit(null)}>{readonly ? 'Close' : 'Done'}</button>}>
          <FieldGrid model={child.name} two names={all} rec={value[edit]} set={(k, v) => update(edit, k, v)} ro={readonly} />
        </Modal>
      )}
    </div>
  );
}
