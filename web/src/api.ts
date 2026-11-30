export type FT = 'char' | 'text' | 'html' | 'int' | 'float' | 'money' | 'bool' | 'date' | 'dt' | 'sel' | 'm2o' | 'o2m' | 'm2m' | 'bin' | 'json';
export interface Field { name: string; type: FT; label: string; relation?: string; inverse?: string; options?: [string, string][]; required?: boolean; readonly?: boolean; widget?: string;
  filter?: Record<string, unknown>; color?: 'red' | 'green'; cols?: string[]; unit?: string; placeholder?: string; invisible?: any[]; decorations?: Record<string, string>; labelBy?: [string, Record<string, string>]; currencyField?: string }
export interface Button { name: string; label: string; states?: string[]; primary?: boolean; confirm?: string; invisible?: any[]; print?: string }
export interface Section { title?: string; fields: string[]; cols?: 1 | 2 | 3; buttons?: Button[]; half?: boolean; invisible?: any[] }
export interface Model {
  name: string; label: string; rec: string; order: string; fields: Record<string, Field>; list: string[]; search: string[];
  form?: { sections: Section[]; tabs?: Section[] }; state?: string; statusbar?: string[] | { field: string; values: Record<string, string[]> };
  buttons?: Button[]; smart?: { label: string; model: string; field: string; domain?: Domain; sum?: string; money?: boolean; icon?: string }[]; prints?: { name: string; label: string }[];
  kanban?: { group?: string; fields: string[]; image?: string; imageKind?: string; tags?: string; plain?: boolean }; pivot?: { rows: string; cols?: string; measures: string[] };
  filters?: { label: string; domain?: Domain; date?: string; group?: string }[]; groupbys?: { label: string; field: string }[];
  title?: string[]; actionMenu?: Button[]; footer?: string; noCreate?: boolean; editable?: boolean; badge?: string; activity?: boolean; listDisplay?: boolean; activityAfter?: string; upload?: boolean; titleTopLabel?: boolean; titleDraft?: string;
  rowDecoration?: { field: string; values: Record<string, string> }; listCtx?: { key: string; lists: Record<string, { cols: string[]; labels?: Record<string, string> }> };
  titleTop?: string; titleSub?: string; titleImage?: string; flag?: string; chatter?: boolean;
}
export type Domain = [string, string, unknown][];
export interface MenuItem {
  id: string; label: string; icon?: string; model?: string; domain?: Domain; ctx?: Record<string, unknown>;
  report?: string; page?: string; form?: 'company'; children?: MenuItem[]; view?: 'kanban' | 'list';
  /** filters (labels) and group-bys active when the menu opens */
  search?: { filters?: string[]; groupby?: string[] };
}
export interface Meta { models: Record<string, Model>; menu: MenuItem[]; user: { id: number; name: string; login: string; admin: boolean }; company: { id: number; name: string; currency: string; currency_id: number; lock_date?: string | null };
  currencies: Record<string, [string, 'before' | 'after']>;
  /** per-model rights of a non-admin user ("rwcd"); null = admin, everything allowed */
  perms?: Record<string, string> | null }
/** may the current user r(ead) / w(rite) / c(reate) / d(elete) records of this model? */
export const can = (meta: Meta, model: string, p: 'r' | 'w' | 'c' | 'd') => !meta.perms || !!meta.perms[model]?.includes(p);
/** ISO country code → flag emoji */
export const flagOf = (code?: string) => (code && /^[A-Za-z]{2}$/.test(code) ? String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 127397 + ch.charCodeAt(0))) : '');

export class ApiError extends Error { constructor(msg: string, public status: number) { super(msg); } }

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api${url}`, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/login')) { if (location.pathname !== '/login') location.href = '/login'; throw new ApiError('Not logged in', 401); }
  if (!r.ok) throw new ApiError(j.error ?? r.statusText, r.status);
  return j as T;
}

export const qs = (o: Record<string, unknown>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');

/** Assign stable path ids ("2-0-1") to menu items. */
export function indexMenu(items: MenuItem[], prefix = ''): MenuItem[] {
  return items.map((it, i) => {
    const id = prefix ? `${prefix}-${i}` : String(i);
    return { ...it, id, children: it.children ? indexMenu(it.children, id) : undefined };
  });
}
export function findMenu(items: MenuItem[], id: string): MenuItem | undefined {
  for (const it of items) { if (it.id === id) return it; const f = it.children && findMenu(it.children, id); if (f) return f; }
}
export function firstLeaf(it: MenuItem): MenuItem { return it.children?.length ? firstLeaf(it.children[0]) : it; }

/** Currency symbols from /api/meta; money shows "1,234.00 Rs." / "$ 1,234.00" like the original. */
let CUR: Meta['currencies'] = {}, COMPANY_CUR = 0;
export function setCurrencies(m: Meta) { CUR = m.currencies ?? {}; COMPANY_CUR = m.company.currency_id; }
export function money(v: any, cur?: any): string {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const c = CUR[String(Array.isArray(cur) ? cur[0] : cur || COMPANY_CUR)];
  return !c ? n : c[1] === 'after' ? `${n} ${c[0]}` : `${c[0]} ${n}`;
}
export function fmt(f: Field | undefined, v: any, cur?: any): string {
  if (v === null || v === undefined || v === false && f?.type !== 'bool') return '';
  if (!f) return String(v);
  switch (f.type) {
    case 'm2o': return Array.isArray(v) ? v[1] ?? '' : String(v);
    case 'm2m': return Array.isArray(v) ? v.map((x: any) => (Array.isArray(x) ? x[1] : x)).join(', ') : '';
    case 'bool': return v ? '✓' : '';
    case 'sel': return f.options?.find(([k]) => k === v)?.[1] ?? String(v);
    case 'money': return money(v, cur);
    case 'float': return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: f.type === 'float' ? 4 : 2 });
    case 'date': { const [y, m, d] = String(v).slice(0, 10).split('-'); return d ? `${m}/${d}/${y}` : String(v); } // en_US, as the source shows dates
    case 'dt': return new Date(v).toLocaleString();
    case 'html': return htmlToText(String(v));
    default: return String(v);
  }
}
export function htmlToText(html: string) { return new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''; }
