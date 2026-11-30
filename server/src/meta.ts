/**
 * Model registry. One definition drives DB schema, API validation and the generic list/form UI.
 *
 * Field spec DSL:  [~]type[:arg][!][|Label][@default]
 *   ~        readonly (computed server-side)
 *   type     char text html int float money bool date dt sel m2o o2m m2m bin json
 *   arg      sel: "a,b=Label B"   m2o/m2m: target model   o2m: "child.model/inverse_field"
 *   !        required
 */
import type { Db } from './db.ts';

export type FT = 'char' | 'text' | 'html' | 'int' | 'float' | 'money' | 'bool' | 'date' | 'dt' | 'sel' | 'm2o' | 'o2m' | 'm2m' | 'bin' | 'json';

export interface Field {
  name: string;
  type: FT;
  label: string;
  relation?: string;
  inverse?: string;
  options?: [string, string][];
  required?: boolean;
  readonly?: boolean;
  /** money: the field holding its currency (Odoo currency_field), default currency_id */
  currencyField?: string;
  /** form label chosen by another field's value, e.g. ['move_type', { out_invoice: 'Customer' }] */
  labelBy?: [string, Record<string, string>];
  /** badge colours by value (Odoo decoration-*) */
  decorations?: Record<string, 'info' | 'muted' | 'danger' | 'warning' | 'success'>;
  default?: unknown;
  /** UI widget override: 'groups_by_app' | 'password' | 'image' | 'priority' | 'm2m_table' */
  widget?: string;
  /** o2m only: children of this field match (and new children get) these values, e.g. { category: 'interior' } */
  filter?: Record<string, unknown>;
  /** display hint for readonly values */
  color?: 'red' | 'green';
  /** m2m_table: columns of the related model to show */
  cols?: string[];
  /** input placeholder */
  placeholder?: string;
  /** Odoo-style prefix domain on the record: hide the field (and its label) when true */
  invisible?: unknown[];
}
/**
 * confirm: dialog before running — 'state' | 'reason' | 'payment' | 'csv' | 'pick:<model>:<param>' | 'pick1:<model>:<param>' | 'yes:<question>'
 * invisible: Odoo-style prefix domain evaluated on the record ('|' / '&' / '!' + [field, op, value])
 */
export interface Button { name: string; label: string; states?: string[]; primary?: boolean; confirm?: string; invisible?: unknown[]; print?: string }
export interface SearchFilter { label: string; domain?: [string, string, unknown][]; date?: string; group?: string }
export interface Section { title?: string; fields: string[]; cols?: 1 | 2 | 3; buttons?: Button[]; /** half-width: consecutive half sections sit side by side */ half?: boolean; /** hidden when the record matches (Odoo attrs invisible) */ invisible?: unknown[] }
export interface Model {
  name: string;
  label: string;
  table: string;
  rec: string;
  order: string;
  fields: Record<string, Field>;
  list: string[];
  search: string[];
  form?: { sections: Section[]; tabs?: Section[] };
  state?: string;
  /** statusbar steps shown (subset of state options); may depend on a field value, e.g. export vs import */
  statusbar?: string[] | { field: string; values: Record<string, string[]> };
  buttons?: Button[];
  /** smart buttons: count + link to related records where <field> points to this record */
  smart?: { label: string; model: string; field: string; domain?: [string, string, unknown][]; /** show sum(field) instead of a count */ sum?: string; money?: boolean; icon?: string }[];
  /** print documents available from the form */
  prints?: { name: string; label: string }[];
  /** kanban: default column field + card fields; pivot: default rows/cols/measures */
  kanban?: { group?: string; fields: string[]; /** card avatar: image field + bool deciding company/person placeholder */ image?: string; imageKind?: string; /** m2m shown as coloured dots */ tags?: string; plain?: boolean };
  pivot?: { rows: string; cols?: string; measures: string[] };
  /** search panel: Filters menu (domain or date field) and Group By menu (field) */
  filters?: SearchFilter[];
  groupbys?: { label: string; field: string }[];
  /** fields shown large in the form's title row (default: rec) */
  title?: string[];
  /** extra actions listed under the form's Action menu */
  actionMenu?: Button[];
  /** card rendered under the form sheet, e.g. 'job_summary' */
  footer?: string;
  noCreate?: boolean;
  /** list rows are edited in place (Odoo editable="bottom") */
  editable?: boolean;
  /** title row extras: a field above the title (e.g. Individual/Company), one below it (e.g. the contact code), an image at the right */
  titleTop?: string; titleSub?: string; titleImage?: string;
  /** record has a chatter (messages, followers, activities) */
  chatter?: boolean;
  /** field holding an ISO country code: its flag is shown at the top right of the form */
  flag?: string;
  /** selection field shown as a badge at the top right of the sheet */
  badge?: string;
  /** list Name column shows the display name (e.g. contact code prefix) */
  listDisplay?: boolean;
  /** list shows a "Next Activity" column */
  activity?: boolean;
  /** list: the "Next Activity" column comes after this field */
  activityAfter?: string;
  /** list: rows coloured by a field value (Odoo decoration-info / decoration-muted) */
  rowDecoration?: { field: string; values: Record<string, 'info' | 'muted' | 'danger' | 'warning' | 'success'> };
  /** list: columns and labels chosen by a menu context value (e.g. move_type: invoices vs bills) */
  listCtx?: { key: string; lists: Record<string, { cols: string[]; labels?: Record<string, string> }> };
  /** list: "Upload" button next to Create (new draft record with the file attached) */
  upload?: boolean;
  /** title: show titleTop as a plain label (e.g. "Customer Invoice"); titleDraft replaces an empty number on drafts (e.g. "Draft") */
  titleTopLabel?: boolean;
  titleDraft?: string;
  /** display name template, e.g. '[{code}] {name}' */
  display?: string;
}
type Opts = Partial<Pick<Model, 'rec' | 'order' | 'list' | 'search' | 'form' | 'state' | 'statusbar' | 'buttons' | 'smart' | 'prints'>>;

export const models: Record<string, Model> = {};

export const title = (s: string) =>
  s.replace(/_ids?$/, '').split('_').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join(' ');

const RE = /^(~)?([a-z0-9]+)(?::([^!|@]+))?(!)?(?:\|([^@]+))?(?:@([^|]+))?(?:\|(.+))?$/;
const TYPES = new Set<FT>(['char', 'text', 'html', 'int', 'float', 'money', 'bool', 'date', 'dt', 'sel', 'm2o', 'o2m', 'm2m', 'bin', 'json']);

export function field(name: string, spec: string): Field {
  const m = RE.exec(spec);
  if (!m || !TYPES.has(m[2] as FT)) throw new Error(`bad field spec ${name}: ${spec}`);
  const [, ro, type, arg, req, label1, def, label2] = m;
  const f: Field = { name, type: type as FT, label: label1 ?? label2 ?? title(name) };
  if (ro) f.readonly = true;
  if (req) f.required = true;
  if (type === 'sel') f.options = arg!.split(',').map((o) => { const [v, l] = o.split('='); return [v, l ?? title(v)]; });
  else if (type === 'o2m') { const [rel, inv] = arg!.split('/'); f.relation = rel; f.inverse = inv; }
  else if (arg) f.relation = arg;
  if (def !== undefined) f.default = def === 'true' ? true : def === 'false' ? false : /^-?\d+(\.\d+)?$/.test(def) ? Number(def) : def;
  return f;
}

const NOT_LISTED: FT[] = ['o2m', 'm2m', 'bin', 'html', 'text', 'json'];

export function m(name: string, label: string, spec: Record<string, string>, opts: Opts = {}) {
  const fields = Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, field(k, v)]));
  const rec = opts.rec ?? (fields.name ? 'name' : Object.keys(fields)[0]);
  const plain = Object.values(fields).filter((f) => !NOT_LISTED.includes(f.type) && f.name !== 'active').map((f) => f.name);
  models[name] = {
    name, label, table: name.replace(/\./g, '_'), rec,
    order: opts.order ?? (fields.sequence ? 'sequence, id' : 'id desc'),
    fields,
    list: opts.list ?? plain.slice(0, 7),
    search: opts.search ?? [rec],
    form: opts.form,
    state: opts.state ?? (fields.state?.type === 'sel' ? 'state' : undefined),
    statusbar: opts.statusbar,
    buttons: opts.buttons,
    smart: opts.smart,
    prints: opts.prints,
  };
}

/** Add fields to an already-registered model (like Odoo _inherit). */
export function extend(name: string, spec: Record<string, string>) {
  const mo = models[name];
  if (!mo) throw new Error(`extend: unknown model ${name}`);
  for (const [k, v] of Object.entries(spec)) mo.fields[k] = field(k, v);
}

export const m2mTable = (mo: Model, f: Field) => `rel_${mo.table}_${f.name}`.slice(0, 63);

const COL: Partial<Record<FT, string>> = {
  char: 'varchar', text: 'text', html: 'text', int: 'integer', float: 'double precision', money: 'numeric(18,2)',
  bool: 'boolean', date: 'date', dt: 'timestamptz', sel: 'varchar', bin: 'text', json: 'jsonb',
};

/** Create/extend tables to match the registry. Additive only: never drops columns. */
export async function syncSchema(c: Db) {
  const all = Object.values(models);
  for (const mo of all) {
    await c.query(`create table if not exists "${mo.table}" (id serial primary key, create_date timestamptz default now(),
      write_date timestamptz default now(), create_uid integer, write_uid integer)`);
  }
  const inverses = new Set(all.flatMap((mo) => Object.values(mo.fields).filter((f) => f.type === 'o2m').map((f) => `${f.relation}.${f.inverse}`)));
  for (const mo of all) {
    for (const f of Object.values(mo.fields)) {
      const target = f.relation ? models[f.relation] : undefined;
      if (f.relation && !target) throw new Error(`${mo.name}.${f.name}: unknown relation ${f.relation}`);
      if (f.type === 'o2m') {
        if (!target!.fields[f.inverse!]) throw new Error(`${mo.name}.${f.name}: ${f.relation} has no inverse ${f.inverse}`);
        continue;
      }
      if (f.type === 'm2m') {
        await c.query(`create table if not exists "${m2mTable(mo, f)}" (a integer not null references "${mo.table}"(id) on delete cascade,
          b integer not null references "${target!.table}"(id) on delete cascade, primary key (a, b))`);
        continue;
      }
      let type = COL[f.type]!;
      if (f.type === 'm2o') {
        const del = inverses.has(`${mo.name}.${f.name}`) ? 'cascade' : f.required ? 'restrict' : 'set null';
        type = `integer references "${target!.table}"(id) on delete ${del}`;
      }
      await c.query(`alter table "${mo.table}" add column if not exists "${f.name}" ${type}`);
      if (f.type === 'm2o') {
        const idx = `${mo.table}_${f.name}_idx`.slice(0, 63);
        await c.query(`create index if not exists "${idx}" on "${mo.table}" ("${f.name}")`);
      }
    }
  }
  await c.query(`create table if not exists sessions (token text primary key, uid integer not null references res_users(id) on delete cascade, created timestamptz default now())`);
  await c.query(`create table if not exists account_partial_reconcile (id serial primary key, debit_move_line_id integer not null references account_move_line(id) on delete cascade,
    credit_move_line_id integer not null references account_move_line(id) on delete cascade, amount numeric(18,2) not null, create_date timestamptz default now())`);
}

/** Public, UI-facing view of the registry. */
export function publicMeta() {
  // password stays in meta (write-only input); its value is never returned by reads
  return Object.fromEntries(Object.values(models).map((mo) => [mo.name, mo]));
}
