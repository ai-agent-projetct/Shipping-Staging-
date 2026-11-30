/** Client-side helpers for Odoo-style domains: token resolution, prefix-notation evaluation, date periods. */
import type { Domain } from './api.ts';

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function resolveTokens(domain: any[], uid: number): any[] {
  const now = new Date();
  const map: Record<string, unknown> = {
    $uid: uid, $today: iso(now),
    $month_start: iso(new Date(now.getFullYear(), now.getMonth(), 1)), $next_month_start: iso(new Date(now.getFullYear(), now.getMonth() + 1, 1)),
  };
  return domain.map((t) => (Array.isArray(t) ? t.map((x) => (typeof x === 'string' && x in map ? map[x] : x)) : t));
}

/** Evaluate a prefix-notation domain ('|', '&', '!' + leaves) against a record. */
export function evalDomain(domain: any[] | undefined, rec: Record<string, any>): boolean {
  if (!domain?.length) return false;
  const val = (f: string) => { const v = rec[f]; return Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'string' ? v[0] : v; };
  const empty = (v: unknown) => v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && v.length === 0);
  const leaf = ([f, op, x]: [string, string, any]) => {
    const v = val(f);
    switch (op) {
      case '=': case '==': return x === false || (Array.isArray(x) && !x.length) ? empty(v) : v === x;
      case '!=': return x === false || (Array.isArray(x) && !x.length) ? !empty(v) : v !== x;
      case 'in': return (x as any[]).includes(v);
      case 'not in': return !(x as any[]).includes(v);
      case '<': return v < x; case '>': return v > x; case '<=': return v <= x; case '>=': return v >= x;
      default: return false;
    }
  };
  const stack: boolean[] = [];
  for (let i = domain.length - 1; i >= 0; i--) {
    const t = domain[i];
    if (t === '|' || t === '&') { const a = stack.pop()!, b = stack.pop()!; stack.push(t === '|' ? a || b : a && b); } // pop both: no short-circuit
    else if (t === '!') stack.push(!stack.pop()!);
    else stack.push(leaf(t));
  }
  return stack.reduce((a, b) => a && b, true);
}

export const PERIODS = ['This Month', 'Last Month', 'This Quarter', 'This Year', 'Last Year'] as const;
export function periodDomain(field: string, period: (typeof PERIODS)[number]): Domain {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), q = Math.floor(m / 3) * 3;
  const [a, b] = period === 'This Month' ? [new Date(y, m, 1), new Date(y, m + 1, 1)] : period === 'Last Month' ? [new Date(y, m - 1, 1), new Date(y, m, 1)]
    : period === 'This Quarter' ? [new Date(y, q, 1), new Date(y, q + 3, 1)] : period === 'This Year' ? [new Date(y, 0, 1), new Date(y + 1, 0, 1)] : [new Date(y - 1, 0, 1), new Date(y, 0, 1)];
  return [[field, '>=', iso(a)], [field, '<', iso(b)]];
}

/** OR together several domains (each an implicit AND of its leaves). */
export function orDomains(ds: Domain[]): any[] {
  const parts = ds.filter((d) => d.length).map((d) => [...Array(d.length - 1).fill('&'), ...d]);
  return parts.length ? [...Array(parts.length - 1).fill('|'), ...parts.flat()] : [];
}
