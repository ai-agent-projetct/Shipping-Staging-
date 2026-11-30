/**
 * Tiny band-based report renderer (A4, centimetres), used to reproduce the source app's document layouts.
 * A layout is a stack of bands; each band holds absolutely positioned items. Data bands with `ds` repeat
 * over an array in the data context. Text supports {path} placeholders (dot paths into the context).
 */
export type Align = 'left' | 'center' | 'right' | 'justify';
export type Item =
  | { t: 'text'; x: number; y: number; w: number; h: number; text: string; b?: boolean; size?: number; align?: Align; border?: string; pre?: boolean }
  | { t: 'line'; x: number; y: number; w: number; h: number }
  | { t: 'img'; x: number; y: number; w: number; h: number; src: string }
  | { t: 'panel'; x: number; y: number; w: number; h: number; items: Item[]; ds?: string; rowH?: number };
export interface Band { h: number; items: Item[]; ds?: string; grow?: boolean }
export interface Layout { title: string; bands: Band[]; fontSize?: number }

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
export function get(ctx: any, path: string): unknown {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), ctx);
}
/** "{a.b} text {c}" → values; missing values render empty. */
export function fill(tpl: string, ctx: any): string {
  return tpl.replace(/\{([\w.]+)\}/g, (_, p) => { const v = get(ctx, p); return v == null || v === false ? '' : String(v); });
}
/** Drop empty/duplicate comma-separated parts left by optional fields ("a, , b, b" → "a, b"). */
export function tidy(s: string): string {
  return s.split(/\\n|\n/).map((line) => {
    if (!line.includes(',')) return line;
    const parts = line.split(/\s*,\s*/).map((p) => p.trim()).filter((p) => p && !/^[.\-/]+$/.test(p));
    return parts.filter((p, i) => p !== parts[i - 1]).join(', ');
  }).join('\n');
}
const borderCss =(b?: string) => !b ? '' : (b === 'all' ? ['top', 'right', 'bottom', 'left'] : b.split(',')).map((s) => `border-${s.trim()}:0.5pt solid #000;`).join('');

function renderItems(items: Item[], ctx: any): string {
  return items.map((it) => {
    const pos = `left:${it.x}cm;top:${it.y}cm;width:${it.w}cm;`;
    if (it.t === 'line') return it.h === 0 && it.w > 0
      ? `<div style="position:absolute;${pos}height:0;border-top:0.5pt solid #000"></div>`
      : `<div style="position:absolute;${pos}width:0;height:${it.h}cm;border-left:0.5pt solid #000"></div>`;
    if (it.t === 'img') { const src = get(ctx, it.src); return src ? `<img alt="" style="position:absolute;${pos}height:${it.h}cm;object-fit:contain" src="data:image/*;base64,${esc(src)}">` : ''; }
    if (it.t === 'panel') {
      if (it.ds) {
        const rows = (get(ctx, it.ds) as any[]) ?? [];
        const rh = it.rowH ?? it.h;
        return `<div style="position:absolute;${pos}min-height:${it.h}cm">${rows.map((r, i) => `<div style="position:relative;height:${rh}cm">${renderItems(it.items, { ...ctx, row: r, index: i + 1 })}</div>`).join('')}</div>`;
      }
      return `<div style="position:absolute;${pos}height:${it.h}cm">${renderItems(it.items, ctx)}</div>`;
    }
    const style = `${pos}min-height:${it.h}cm;font-weight:${it.b ? 700 : 400};${it.size ? `font-size:${it.size}pt;` : ''}text-align:${it.align ?? 'left'};${borderCss(it.border)}`;
    const value = it.text.includes('{') ? tidy(fill(it.text, ctx)) : it.text;
    return `<div class="t" style="${style}">${esc(value).replace(/\\n|\n/g, '<br>')}</div>`;
  }).join('');
}

export function renderLayout(layout: Layout, ctx: any): string {
  const bands = layout.bands.map((b) => {
    const rows = b.ds ? ((get(ctx, b.ds) as any[]) ?? []) : [null];
    return rows.map((r, i) => `<div class="band" style="height:${b.h}cm">${renderItems(b.items, r === null ? ctx : { ...ctx, row: r, index: i + 1 })}</div>`).join('');
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(layout.title)}</title><style>
  @page{size:A4;margin:0.5cm} body{margin:0;font:${layout.fontSize ?? 8}pt Arial,Helvetica,sans-serif;color:#000}
  .sheet{width:20cm;margin:0 auto;padding:0.5cm 0} .band{position:relative;break-inside:avoid} .t{position:absolute;padding:0.05cm 0.08cm;box-sizing:border-box;overflow:hidden;line-height:1.2}
  .no-print{width:20cm;margin:8px auto} @media print{.no-print{display:none}}
  </style></head><body><div class="no-print"><button onclick="print()">Print / Save PDF</button></div><div class="sheet">${bands}</div></body></html>`;
}

// ---------------- amount in words ----------------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function under1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ''}`;
  return [h ? `${ONES[h]} Hundred` : '', rest].filter(Boolean).join(' ');
}
export function amountInWords(amount: number, currency = '', sub = 'Cents'): string {
  const n = Math.floor(Math.abs(amount)), cents = Math.round((Math.abs(amount) - n) * 100);
  if (n === 0 && cents === 0) return `Zero ${currency}`.trim();
  const parts: string[] = [];
  const scales: [number, string][] = [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand'], [1, '']];
  let rem = n;
  for (const [v, name] of scales) { const q = Math.floor(rem / v); if (q) { parts.push(`${under1000(q)}${name ? ` ${name}` : ''}`); rem -= q * v; } }
  return `${currency ? `${currency} ` : ''}${parts.join(' ') || 'Zero'}${cents ? ` and ${under1000(cents)} ${sub}` : ''} Only`;
}
