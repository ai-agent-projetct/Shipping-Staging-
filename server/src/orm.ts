import { models, m2mTable, type Model, type Field } from './meta.ts';
import { all, one, UserError, type Db } from './db.ts';
import { hashPassword } from './auth.ts';

export interface Ctx { uid: number; company_id: number; admin: boolean; name?: string; login?: string }

export interface Hook {
  /** create only, after field defaults, before required-check */
  defaults?(c: Db, vals: any, ctx: Ctx): Promise<void> | void;
  beforeWrite?(c: Db, vals: any, id: number | null, ctx: Ctx): Promise<void> | void;
  /** recompute stored computed fields */
  afterWrite?(c: Db, id: number, ctx: Ctx): Promise<void>;
  beforeDelete?(c: Db, id: number, ctx: Ctx): Promise<void>;
  /** dynamic defaults for new records (UI new form + API create), m2o values as ids */
  /** values for a new record; `given` holds the defaults the caller already passed (menu context) */
  defaultGet?(c: Db, ctx: Ctx, given?: Record<string, unknown>): Promise<Record<string, unknown>>;
  actions?: Record<string, (c: Db, id: number, ctx: Ctx, params: any) => Promise<any>>;
}
export const hooks: Record<string, Hook> = {};
/** Register hooks; lifecycle handlers chain (earlier first), actions merge (later wins). */
export function hook(name: string, h: Hook) {
  const prev = hooks[name] ?? {};
  const chain = <K extends 'defaults' | 'beforeWrite' | 'afterWrite' | 'beforeDelete'>(k: K) =>
    prev[k] && h[k] ? (async (...a: any[]) => { await (prev[k] as any)(...a); await (h[k] as any)(...a); }) as Hook[K] : (h[k] ?? prev[k]);
  hooks[name] = { defaults: chain('defaults'), beforeWrite: chain('beforeWrite'), afterWrite: chain('afterWrite'), beforeDelete: chain('beforeDelete'), defaultGet: h.defaultGet ?? prev.defaultGet, actions: { ...prev.actions, ...h.actions } };
}

export function getModel(name: string): Model {
  const mo = models[name];
  if (!mo) throw new UserError(`Unknown model ${name}`);
  return mo;
}

const q = (s: string) => `"${s.replace(/"/g, '')}"`;

/** SQL expression for a record's display name. */
export function nameExpr(mo: Model, alias: string, depth = 0): string {
  if (mo.display) {
    // '[{code}] {name}' → concat; a bracketed/prefixed part disappears when its field is empty
    const parts = mo.display.split(/(\{[\w.]+\})/).filter(Boolean);
    const tok = (t: string) => {
      const [rel, sub] = t.split('.');
      if (!sub) return `${alias}.${q(rel)}::text`;
      const tm = models[mo.fields[rel].relation!];
      return `(select s.${q(sub)}::text from ${q(tm.table)} s where s.id = ${alias}.${q(rel)})`;
    };
    const sql = parts.map((p) => (p.startsWith('{') ? `coalesce(${tok(p.slice(1, -1))}, '')` : `'${p.replace(/'/g, "''")}'`));
    const first = mo.display.match(/\{([\w.]+)\}/)?.[1];
    const recSql = `${alias}.${q(mo.rec)}::text`;
    // empty "()" / "[]" left by a missing related value collapse, e.g. "Sindh ()" → "Sindh"
    const body = `trim(regexp_replace(concat(${sql.join(', ')}), '\\s*(\\(\\)|\\[\\])\\s*', ' ', 'g'))`;
    return first && first !== mo.rec ? `case when nullif(${tok(first)}, '') is null then ${recSql} else ${body} end` : body;
  }
  if (mo.name === 'res.partner') {
    return `case when ${alias}.customer_code is not null and coalesce((select show_contact_prefix from res_company order by id limit 1), true)
      then ${alias}.customer_code || ': ' || ${alias}.name else ${alias}.name end`;
  }
  const f = mo.fields[mo.rec];
  if (!f) return `${alias}.id::text`;
  if (f.type === 'm2o' && depth < 2) {
    const t = models[f.relation!], a = `n${depth}${alias}`;
    return `(select ${nameExpr(t, a, depth + 1)} from ${q(t.table)} ${a} where ${a}.id = ${alias}.${q(f.name)})`;
  }
  return `${alias}.${q(f.name)}::text`;
}

function colExpr(mo: Model, f: Field, alias = 'x'): string {
  if (f.type === 'm2o') {
    const t = models[f.relation!];
    return `case when ${alias}.${q(f.name)} is null then null else json_build_array(${alias}.${q(f.name)},
      (select ${nameExpr(t, 'r')} from ${q(t.table)} r where r.id = ${alias}.${q(f.name)})) end`;
  }
  if (f.type === 'm2m') {
    const t = models[f.relation!];
    // tags come back in the related model's own order (countries by name), like Odoo
    return `coalesce((select json_agg(json_build_array(r.b, r2.__n) order by ${orderSql(t).replace(/\bx\./g, 'r2.')})
      from ${q(m2mTable(mo, f))} r join lateral (select s.*, ${nameExpr(t, 's')} __n from ${q(t.table)} s where s.id = r.b) r2 on true where r.a = ${alias}.id), '[]'::json)`;
  }
  return `${alias}.${q(f.name)}`;
}

export type Domain = [string, string, unknown][];

function whereSql(mo: Model, domain: Domain, text: string | undefined, params: unknown[]): string {
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const parts: string[] = [];
  const hasActive = !!mo.fields.active && !domain.some(([f]) => f === 'active');
  if (hasActive) parts.push(`x.active is not false`);
  const outer = parts;
  const leafSql = (term: [string, string, unknown]): string => {
    const parts: string[] = [];
    const [fname, op, val] = term;
    if (typeof fname !== 'string' || typeof op !== 'string') throw new UserError('Bad domain term');
    if (fname.includes('.')) {
      const [rel, sub] = fname.split('.');
      const rf = mo.fields[rel];
      const t = rf?.type === 'm2o' ? models[rf.relation!] : undefined;
      if (!t || (!t.fields[sub] && sub !== 'id')) throw new UserError(`Bad domain path ${mo.name}.${fname}`);
      const s = `s.${q(sub)}`;
      const cond = op === 'in' ? `${s} = any(${p(val)})` : op === '=' ? `${s} = ${p(val)}` : op === '!=' ? `${s} is distinct from ${p(val)}`
        : op === 'ilike' ? `${s}::text ilike ${p(`%${val}%`)}` : null;
      if (!cond) throw new UserError(`Bad operator ${op} for path ${fname}`);
      return `exists (select 1 from ${q(t.table)} s where s.id = x.${q(rel)} and ${cond})`;
    }
    const f = mo.fields[fname];
    if (!f && !['id', 'create_date', 'write_date', 'create_uid'].includes(fname)) throw new UserError(`Unknown field ${mo.name}.${fname}`);
    const col = `x.${q(fname)}`;
    const v = Array.isArray(val) && f?.type === 'm2o' && op !== 'in' && op !== 'not in' ? val[0] : val;
    if (f?.type === 'm2m') {
      const rel = q(m2mTable(mo, f));
      const ids = Array.isArray(v) ? v : [v];
      const emptyCheck = ids.length === 0 || (ids.length === 1 && (ids[0] === false || ids[0] === null));
      if (emptyCheck) return `${op === '!=' || op === 'not in' ? '' : 'not '}exists (select 1 from ${rel} r where r.a = x.id)`;
      return `${op === '!=' || op === 'not in' ? 'not ' : ''}exists (select 1 from ${rel} r where r.a = x.id and r.b = any(${p(ids)}::int[]))`;
    }
    // booleans: an unset (NULL) flag counts as false, as in Odoo
    if (f?.type === 'bool' && typeof v === 'boolean' && (op === '=' || op === '!=')) return `${col} is ${(op === '=') === v ? '' : 'not '}true`;
    switch (op) {
      case '=': parts.push(v === null || v === false && f?.type !== 'bool' ? `${col} is null` : `${col} = ${p(v)}`); break;
      case '!=': parts.push(v === null || v === false && f?.type !== 'bool' ? `${col} is not null` : `${col} is distinct from ${p(v)}`); break;
      case '<': case '>': case '<=': case '>=': parts.push(`${col} ${op} ${p(v)}`); break;
      case 'ilike': parts.push(f?.type === 'm2o'
        ? `(select ${nameExpr(models[f.relation!], 'il')} from ${q(models[f.relation!].table)} il where il.id = ${col}) ilike ${p(`%${v}%`)}`
        : `${col}::text ilike ${p(`%${v}%`)}`); break;
      case 'in': parts.push(`${col} = any(${p(v)})`); break;
      case 'not in': parts.push(`not (${col} = any(${p(v)}))`); break;
      default: throw new UserError(`Bad operator ${op}`);
    }
    return parts[0];
  };
  // prefix notation: '|' / '&' / '!' apply to the following terms; remaining terms are ANDed
  const stack: string[] = [];
  for (let i = domain.length - 1; i >= 0; i--) {
    const t = domain[i] as unknown;
    if (t === '|' || t === '&') { const a = stack.pop(), b = stack.pop(); if (!a || !b) throw new UserError('Bad domain'); stack.push(`(${a} ${t === '|' ? 'or' : 'and'} ${b})`); }
    else if (t === '!') { const a = stack.pop(); if (!a) throw new UserError('Bad domain'); stack.push(`(not ${a})`); }
    else if (Array.isArray(t)) stack.push(leafSql(t as [string, string, unknown]));
    else throw new UserError('Bad domain term');
  }
  outer.push(...stack.reverse());
  if (text) {
    const ors = mo.search.map((s) => {
      const f = mo.fields[s];
      if (f?.type === 'm2o') { const t = models[f.relation!]; return `(select ${nameExpr(t, 'sq')} from ${q(t.table)} sq where sq.id = x.${q(s)}) ilike ${p(`%${text}%`)}`; }
      return `x.${q(s)}::text ilike ${p(`%${text}%`)}`;
    });
    parts.push(`(${ors.join(' or ')})`);
  }
  return parts.length ? `where ${parts.join(' and ')}` : '';
}

const ACCENTS = `'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöøùúûüýÿ', 'AAAAAACEEEEIIIINOOOOOOUUUUYaaaaaaceeeeiiiinoooooouuuuyy'`;
function orderSql(mo: Model, order?: string) {
  const o = order || mo.order;
  return o.split(',').map((s) => {
    const [f, dir = 'asc'] = s.trim().split(/\s+/);
    if (f !== 'id' && !mo.fields[f] && f !== 'create_date') throw new UserError(`Bad order ${s}`);
    if (!/^(asc|desc)$/i.test(dir)) throw new UserError(`Bad order ${s}`);
    // text sorts like a person reads it (Åland next to Albania, case-insensitive). The bundled Postgres has no ICU collations,
    // so accents are folded by hand; ponytail: Latin-1 accents only, use an ICU collation if the server is ever swapped.
    if (['char', 'text'].includes(mo.fields[f]?.type)) {
      return `lower(translate(x.${q(f)}, ${ACCENTS})) ${dir} nulls last, x.${q(f)} ${dir}`;
    }
    return `x.${q(f)} ${dir} nulls last`;
  }).join(', ');
}

export interface SearchOpts { domain?: Domain; q?: string; order?: string; limit?: number; offset?: number; fields?: string[] }

export async function search(c: Db, model: string, o: SearchOpts = {}) {
  const mo = getModel(model);
  const want = o.fields ?? [...new Set([mo.rec, ...mo.list, ...(mo.state ? [mo.state] : [])])];
  const cols = want.filter((n) => n !== 'id' && n !== 'password').map((n) => {
    const f = mo.fields[n];
    if (!f) throw new UserError(`Unknown field ${model}.${n}`);
    if (f.type === 'o2m') throw new UserError(`Cannot list one2many ${n}`);
    return `${colExpr(mo, f)} as ${q(n)}`;
  });
  const params: unknown[] = [];
  const where = whereSql(mo, o.domain ?? [], o.q, params);
  const limit = Math.min(o.limit ?? 80, 5000);
  const rows = await all(c, `select x.id, ${nameExpr(mo, 'x')} as display_name${cols.length ? ', ' + cols.join(', ') : ''}
    from ${q(mo.table)} x ${where} order by ${orderSql(mo, o.order)} limit ${limit} offset ${Math.max(0, o.offset ?? 0)}`, params);
  const total = (await one(c, `select count(*)::int n from ${q(mo.table)} x ${where}`, params))!.n as number;
  return { rows, total };
}

const INTERVAL_FMT: Record<string, string> = { year: 'YYYY', quarter: 'YYYY-"Q"Q', month: 'YYYY-MM', day: 'YYYY-MM-DD' };
const GROUPABLE: Field['type'][] = ['m2o', 'sel', 'bool', 'char', 'int', 'date', 'dt'];
const NUMERIC: Field['type'][] = ['int', 'float', 'money'];

/**
 * Aggregate like Odoo read_group. groupby: ['partner_id', 'invoice_date:month'], measures: ['amount_total'].
 * Returns one row per group combination: { <field>: value | [id, name] | null, __count, <measure>: sum }.
 */
/** sum(field) over a domain, e.g. a contact's invoiced total for its smart button */
export async function sumOf(c: Db, model: string, domain: Domain, field: string): Promise<number> {
  const mo = getModel(model);
  const params: unknown[] = [];
  const w = whereSql(mo, domain, undefined, params);
  return Number((await one(c, `select coalesce(sum(x.${q(field)}), 0)::float s from ${q(mo.table)} x ${w}`, params))?.s ?? 0);
}

export async function readGroup(c: Db, model: string, o: { domain?: Domain; q?: string; groupby: string[]; measures?: string[] }) {
  const mo = getModel(model);
  if (!o.groupby.length || o.groupby.length > 2) throw new UserError('Group by one or two fields');
  const keys = o.groupby.map((g, i) => {
    const [name, interval = 'month'] = g.split(':');
    const f = mo.fields[name];
    if (!f || !GROUPABLE.includes(f.type)) throw new UserError(`Cannot group by ${mo.name}.${name}`);
    if ((f.type === 'date' || f.type === 'dt') && !INTERVAL_FMT[interval]) throw new UserError(`Bad interval ${interval}`);
    const expr = f.type === 'date' || f.type === 'dt' ? `to_char(date_trunc('${interval}', x.${q(name)}), '${INTERVAL_FMT[interval]}')` : `x.${q(name)}`;
    return { name, f, expr, alias: `g${i}` };
  });
  const measures = (o.measures ?? []).filter((m) => m && m !== '__count').map((m) => {
    const f = mo.fields[m];
    if (!f || !NUMERIC.includes(f.type)) throw new UserError(`Cannot sum ${mo.name}.${m}`);
    return m;
  });
  const params: unknown[] = [];
  const where = whereSql(mo, o.domain ?? [], o.q, params);
  const sel = [...keys.map((k) => `${k.expr} as ${k.alias}`), 'count(*)::int as __count', ...measures.map((m) => `coalesce(sum(x.${q(m)}), 0) as ${q(m)}`)];
  const rows = await all(c, `select ${sel.join(', ')} from ${q(mo.table)} x ${where} group by ${keys.map((_, i) => i + 1).join(', ')} order by ${keys.map((_, i) => `${i + 1} nulls last`).join(', ')}`, params);
  for (const k of keys.filter((k) => k.f.type === 'm2o')) {
    const t = models[k.f.relation!];
    const ids = [...new Set(rows.map((r) => r[k.alias]).filter((v) => v != null))];
    const names = new Map((ids.length ? await all(c, `select r.id, ${nameExpr(t, 'r')} as n from ${q(t.table)} r where r.id = any($1)`, [ids]) : []).map((r) => [r.id, r.n]));
    for (const r of rows) r[k.alias] = r[k.alias] == null ? null : [r[k.alias], names.get(r[k.alias]) ?? `#${r[k.alias]}`];
  }
  return rows.map((r) => {
    const out: any = { __count: r.__count };
    keys.forEach((k) => { out[k.name] = r[k.alias]; });
    for (const m of measures) out[m] = r[m];
    return out;
  });
}

export async function nameSearch(c: Db, model: string, text: string, domain: Domain = [], limit = 10) {
  const mo = getModel(model);
  const { rows } = await search(c, model, { domain, q: text, limit, fields: [], order: mo.order });
  return rows.map((r: any) => [r.id, r.display_name]);
}

export async function readOne(c: Db, model: string, id: number, depth = 0): Promise<any> {
  const mo = getModel(model);
  const flds = Object.values(mo.fields).filter((f) => f.type !== 'o2m' && f.name !== 'password');
  const rec = await one(c, `select x.id, ${nameExpr(mo, 'x')} as display_name, x.create_date, x.write_date
    ${flds.length ? ', ' + flds.map((f) => `${colExpr(mo, f)} as ${q(f.name)}`).join(', ') : ''}
    from ${q(mo.table)} x where x.id = $1`, [id]);
  if (!rec) throw Object.assign(new UserError(`${mo.label} #${id} not found`), { status: 404 });
  for (const f of Object.values(mo.fields).filter((f) => f.type === 'o2m')) {
    const child = models[f.relation!];
    const childFields = Object.values(child.fields).filter((cf) => cf.type !== 'o2m' && cf.name !== 'password').map((cf) => cf.name);
    const fdom = Object.entries(f.filter ?? {}).map(([k, v]) => [k, '=', v] as [string, string, unknown]);
    const { rows } = await search(c, child.name, { domain: [[f.inverse!, '=', id], ...fdom], fields: childFields, limit: 5000, order: child.fields.sequence ? 'sequence, id' : 'id' });
    if (depth < 1 && Object.values(child.fields).some((cf) => cf.type === 'o2m')) {
      rec[f.name] = await Promise.all(rows.map((r: any) => readOne(c, child.name, r.id, depth + 1)));
    } else rec[f.name] = rows;
  }
  return rec;
}

function norm(mo: Model, f: Field, v: any): unknown {
  if (v === undefined) return undefined;
  switch (f.type) {
    case 'm2o': { const id = Array.isArray(v) ? v[0] : v; return id === false || id === '' || id == null ? null : Number(id); }
    case 'bool': return !!v;
    case 'int': case 'float': case 'money': {
      if (v === '' || v === null || v === false) return null;
      const n = Number(v);
      if (Number.isNaN(n)) throw new UserError(`${f.label}: not a number`);
      return f.type === 'int' ? Math.round(n) : n;
    }
    case 'sel':
      if (v === '' || v === null || v === false) return null;
      if (!f.options!.some(([k]) => k === String(v))) throw new UserError(`${f.label}: invalid value ${v}`);
      return String(v);
    case 'json': return v == null ? null : JSON.stringify(v);
    case 'date': case 'dt': return v === '' || v === false ? null : v;
    default:
      if (v === false || v === null) return null;
      if (mo.name === 'res.users' && f.name === 'password') return v ? hashPassword(String(v)) : undefined;
      return String(v);
  }
}

const empty = (f: Field, v: unknown) => v === undefined || v === null || v === '' || (v === false && f.type !== 'bool') || (Array.isArray(v) && f.type === 'm2o' && v[0] == null);

export async function write(c: Db, model: string, id: number | null, input: any, ctx: Ctx): Promise<number> {
  const mo = getModel(model);
  const h = hooks[model];
  const vals: any = { ...input };
  for (const k of ['id', 'display_name', 'create_date', 'write_date', 'create_uid', 'write_uid']) delete vals[k];
  if (id === null) {
    for (const f of Object.values(mo.fields)) {
      if (vals[f.name] !== undefined) continue;
      if (f.default !== undefined) vals[f.name] = f.default === 'today' ? new Date().toLocaleDateString('sv') : f.default === 'now' ? new Date().toISOString() : f.default;
      else if (f.name === 'company_id' && f.relation === 'res.company') vals.company_id = ctx.company_id;
      else if (f.name === 'currency_id' && f.relation === 'res.currency' && ctx.company_id) vals.currency_id = (await one(c, 'select currency_id from res_company where id=$1', [ctx.company_id]))?.currency_id;
      else if (f.name === 'user_id' && f.relation === 'res.users') vals.user_id = ctx.uid;
    }
    for (const [k, v] of Object.entries((await h?.defaultGet?.(c, ctx, input)) ?? {})) if (input[k] === undefined && v != null) vals[k] = v;
    await h?.defaults?.(c, vals, ctx);
  }
  await h?.beforeWrite?.(c, vals, id, ctx);
  for (const f of Object.values(mo.fields)) {
    if (!f.required || f.readonly || f.type === 'o2m' || f.type === 'm2m') continue;
    if ((id === null || f.name in vals) && empty(f, vals[f.name])) throw new UserError(`${mo.label}: "${f.label}" is required`);
  }
  const cols: string[] = [], params: unknown[] = [];
  const m2ms: [Field, number[]][] = [], o2ms: [Field, any[]][] = [];
  for (const [k, v] of Object.entries(vals)) {
    const f = mo.fields[k];
    if (!f) throw new UserError(`Unknown field ${model}.${k}`);
    if (f.type === 'o2m') { if (Array.isArray(v)) o2ms.push([f, v]); continue; }
    if (f.type === 'm2m') { if (Array.isArray(v)) m2ms.push([f, v.map((x: any) => Number(Array.isArray(x) ? x[0] : typeof x === 'object' ? x.id : x))]); continue; }
    const nv = norm(mo, f, v);
    if (nv === undefined) continue;
    cols.push(k); params.push(nv);
  }
  const created = id === null;
  const trackCols = !created && hasChatter(mo) ? cols.filter((k) => TRACKED.has(mo.fields[k].type) && !mo.fields[k].readonly && mo.fields[k].widget !== 'password') : [];
  const before = trackCols.length ? await one(c, `select ${trackCols.map(q).join(', ')} from ${q(mo.table)} where id = $1`, [id]) : null;
  if (id === null) {
    cols.push('create_uid', 'write_uid'); params.push(ctx.uid, ctx.uid);
    id = (await one(c, `insert into ${q(mo.table)} (${cols.map(q).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, params))!.id as number;
  } else {
    params.push(ctx.uid, id);
    const sets = cols.map((k, i) => `${q(k)} = $${i + 1}`);
    const r = await c.query(`update ${q(mo.table)} set ${[...sets, `write_date = now()`, `write_uid = $${params.length - 1}`].join(', ')} where id = $${params.length}`, params);
    if (!r.rowCount) throw Object.assign(new UserError(`${mo.label} #${id} not found`), { status: 404 });
  }
  for (const [f, ids] of m2ms) {
    const t = q(m2mTable(mo, f));
    await c.query(`delete from ${t} where a = $1`, [id]);
    if (ids.length) await c.query(`insert into ${t} (a, b) select $1, unnest($2::int[]) on conflict do nothing`, [id, ids]);
  }
  for (const [f, items] of o2ms) {
    const child = models[f.relation!];
    const filt = Object.entries(f.filter ?? {});
    const existing = (await all(c, `select id from ${q(child.table)} where ${q(f.inverse!)} = $1${filt.map(([k], i) => ` and ${q(k)} = $${i + 2}`).join('')}`, [id, ...filt.map(([, v]) => v)])).map((r) => r.id as number);
    const keep = new Set<number>();
    for (const item of items) {
      const { id: cid, ...rest } = item;
      if (cid && existing.includes(Number(cid))) { keep.add(Number(cid)); await write(c, child.name, Number(cid), rest, ctx); }
      else keep.add(await write(c, child.name, null, { ...rest, ...Object.fromEntries(filt), [f.inverse!]: id }, ctx));
    }
    for (const old of existing.filter((e) => !keep.has(e))) await remove(c, child.name, old, ctx);
  }
  await h?.afterWrite?.(c, id, ctx);
  if (hasChatter(mo) && ctx.uid) {
    if (created) {
      await log(c, model, id, `${mo.label} created`, ctx);
      await c.query(`insert into mail_followers (res_model, res_id, user_id) select $1::varchar, $2::int, $3::int where not exists (select 1 from mail_followers where res_model = $1 and res_id = $2 and user_id = $3)`, [model, id, ctx.uid]);
    } else if (before) await trackChanges(c, mo, id, before, ctx);
  }
  return id;
}

/** Records with a chatter (workflow documents + partners) get "created" + field-change tracking messages. */
export const hasChatter = (mo: Model) => mo.chatter ?? (!!mo.state || ['res.partner', 'calendar.event'].includes(mo.name));
const TRACKED = new Set(['char', 'sel', 'm2o', 'date', 'dt', 'money', 'float', 'int', 'bool']);

async function trackChanges(c: Db, mo: Model, id: number, before: any, ctx: Ctx) {
  const keys = Object.keys(before);
  const after = (await one(c, `select ${keys.map(q).join(', ')} from ${q(mo.table)} where id = $1`, [id]))!;
  const show = async (f: Field, v: any): Promise<string> => {
    if (v === null || v === undefined || v === '') return '';
    if (f.type === 'm2o') { const t = models[f.relation!]; return (await one(c, `select ${nameExpr(t, 'r')} n from ${q(t.table)} r where r.id = $1`, [v]))?.n ?? ''; }
    if (f.type === 'sel') return f.options!.find(([k]) => k === v)?.[1] ?? String(v);
    if (f.type === 'bool') return v ? 'Yes' : 'No';
    if (v instanceof Date) return f.type === 'date' ? v.toISOString().slice(0, 10) : v.toISOString().slice(0, 16).replace('T', ' ');
    return String(v);
  };
  const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!);
  const lines: string[] = [];
  for (const k of keys) {
    const f = mo.fields[k], a = await show(f, before[k]), b = await show(f, after[k]);
    if (a !== b) lines.push(`<li>${esc(a || 'None')} → ${esc(b || 'None')} <i>(${esc(f.label)})</i></li>`);
  }
  if (lines.length) await c.query(`insert into mail_message (res_model, res_id, body, author_id, message_type, tracking, create_uid, write_uid) values ($1, $2, $3, $4, 'notification', true, $4, $4)`,
    [mo.name, id, `<ul class="o-tracking">${lines.join('')}</ul>`, ctx.uid]);
}

export async function remove(c: Db, model: string, id: number, ctx: Ctx) {
  const mo = getModel(model);
  await hooks[model]?.beforeDelete?.(c, id, ctx);
  await c.query(`delete from ${q(mo.table)} where id = $1`, [id]);
}

export async function defaultsFor(c: Db, model: string, ctx: Ctx, overrides: any = {}) {
  const mo = getModel(model);
  const out: any = {};
  for (const f of Object.values(mo.fields)) {
    if (f.default !== undefined) out[f.name] = f.default === 'today' ? new Date().toLocaleDateString('sv') : f.default === 'now' ? new Date().toISOString() : f.default;
    else if (f.type === 'o2m' || f.type === 'm2m') out[f.name] = [];
  }
  const asPair = async (rel: string, idv: number | null | undefined) => idv ? [idv, (await nameSearch(c, rel, '', [['id', '=', idv]], 1))[0]?.[1]] : null;
  if (mo.fields.company_id?.relation === 'res.company') out.company_id = await asPair('res.company', ctx.company_id);
  if (mo.fields.user_id?.relation === 'res.users') out.user_id = await asPair('res.users', ctx.uid);
  if (mo.fields.currency_id?.relation === 'res.currency') out.currency_id = await asPair('res.currency', (await one(c, 'select currency_id from res_company where id=$1', [ctx.company_id]))?.currency_id);
  for (const [k, v] of Object.entries({ ...((await hooks[model]?.defaultGet?.(c, ctx, overrides)) ?? {}), ...overrides })) {
    const f = mo.fields[k];
    if (f?.type === 'm2o' && v && !Array.isArray(v)) out[k] = await asPair(f.relation!, Number(v));
    else if (f?.type === 'm2m' && Array.isArray(v)) out[k] = (await Promise.all(v.map((x) => (Array.isArray(x) ? x : asPair(f.relation!, Number(x)))))).filter(Boolean);
    else if (f) out[k] = v;
  }
  return out;
}

export async function check(c: Db, model: string, perm: 'read' | 'write' | 'create' | 'unlink', ctx: Ctx) {
  getModel(model);
  if (ctx.admin) return;
  const r = await one(c, `select bool_or(a.perm_${perm}) ok from model_access_config a
    join rel_res_users_groups_id ug on ug.b = a.group_id where ug.a = $1 and a.model = $2 and a.active is not false`, [ctx.uid, model]);
  if (!r?.ok) throw Object.assign(new UserError(`Access denied: ${perm} on ${getModel(model).label}`), { status: 403 });
}

/** Next number from a named sequence. Prefix tokens: {YYYY} {YY} {MM} come from `date` (the document date) or today. */
export async function nextSeq(c: Db, code: string, fallbackPrefix = `${code.toUpperCase()}/{YYYY}/`, padding = 5, fallbackSuffix = '', date?: string | Date | null): Promise<string> {
  let r = await one(c, `update ir_sequence set number_next = number_next + 1 where code = $1 and active is not false returning prefix, suffix, padding, number_next - 1 as n`, [code]);
  if (!r) {
    await c.query(`insert into ir_sequence (name, code, prefix, suffix, padding, number_next, active) values ($1, $1, $2, $3, $4, 2, true)`, [code, fallbackPrefix, fallbackSuffix, padding]);
    r = { prefix: fallbackPrefix, suffix: fallbackSuffix, padding, n: 1 };
  }
  const d = date ? new Date(date) : new Date();
  const fmt = (s: string | null) => String(s ?? '').replace('{YYYY}', String(d.getFullYear())).replace('{YY}', String(d.getFullYear()).slice(2)).replace('{MM}', String(d.getMonth() + 1).padStart(2, '0'));
  return fmt(r.prefix) + String(r.n).padStart(r.padding ?? padding, '0') + fmt(r.suffix);
}

/** Post a chatter message on a record. */
export async function log(c: Db, model: string, id: number, body: string, ctx: Ctx) {
  await c.query(`insert into mail_message (res_model, res_id, body, author_id, message_type, create_uid, write_uid) values ($1, $2, $3, $4, 'notification', $4, $4)`, [model, id, body, ctx.uid]);
}
