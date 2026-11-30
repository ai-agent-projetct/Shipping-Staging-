import { hook, nextSeq, write, type Ctx } from '../orm.ts';
import { models } from '../meta.ts';
import type { Db } from '../db.ts';
import { get, one, all, UserError } from './util.ts';

/** Minimal RFC4180-ish CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string, sep = ','): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

async function resolveRelated(c: Db, relation: string, by: string | null, value: string, create: boolean, ctx: Ctx) {
  const mo = models[relation];
  const fields = by ? [by] : [...new Set([mo.rec, ...(mo.fields.code ? ['code'] : [])])];
  for (const f of fields) {
    const r = await one(c, `select id from "${mo.table}" where "${f}"::text ilike $1 limit 1`, [value]);
    if (r) return r.id;
  }
  const mapped = await one(c, `select m.res_id from edi_data_mapping m join edi_data_map_type t on t.id = m.map_type_id where t.model = $1 and m.name = $2 limit 1`, [relation, value]);
  if (mapped?.res_id) return mapped.res_id;
  if (create) return write(c, relation, null, { [by ?? mo.rec]: value }, ctx);
  return null;
}

hook('nvocc.import.edi', {
  async defaults(c, v) { v.name ??= await nextSeq(c, 'edi.import', 'EDI/{YYYY}/'); },
  actions: {
    async action_import(c, id, ctx) {
      const imp = await get(c, 'nvocc.import.edi', id);
      const tpl = await get(c, 'edi.template', imp.template_id);
      const target = models[tpl.model];
      if (!target) throw new UserError(`Unknown target model ${tpl.model}`);
      const map = await all(c, `select * from edi_template_line where edi_template_id = $1 order by sequence, id`, [tpl.id]);
      const raw = Buffer.from(String(imp.file).replace(/^data:[^,]*,/, ''), 'base64').toString('utf8');
      let records: Record<string, string>[];
      if (tpl.mode === 'json') { const j = JSON.parse(raw); records = Array.isArray(j) ? j : [j]; }
      else if (tpl.mode === 'csv') { const [head, ...rows] = parseCsv(raw); records = rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i]?.trim() ?? '']))); }
      else throw new UserError('XML EDI import is not supported yet — export the file as CSV or JSON');
      const logs: string[] = [], created: number[] = [];
      for (const [n, rec] of records.entries()) {
        const vals: Record<string, unknown> = {};
        try {
          for (const l of map) {
            const f = target.fields[l.field];
            if (!f) throw new UserError(`Template maps unknown field ${l.field}`);
            const value = String(rec[l.name] ?? l.value ?? '').trim();
            if (!value) continue;
            if (f.type === 'm2o') {
              const rid = await resolveRelated(c, f.relation!, l.search_field, value, !!l.auto_create, ctx);
              if (!rid) { await c.query(`insert into edi_discrepancy (name, import_id, field, found, note) values ($1,$2,$3,$4,'No matching record')`, [`${imp.name} row ${n + 1}`, id, l.field, value]); continue; }
              vals[l.field] = rid;
            } else vals[l.field] = value;
          }
          created.push(await write(c, target.name, null, vals, ctx));
        } catch (e: any) { logs.push(`Row ${n + 1}: ${e.message}`); }
      }
      await c.query(`delete from rel_nvocc_import_edi_job_ids where a = $1`, [id]);
      if (target.name === 'nvocc.service.job' && created.length) await c.query(`insert into rel_nvocc_import_edi_job_ids (a, b) select $1, unnest($2::int[])`, [id, created]);
      await c.query(`update nvocc_import_edi set state = $1, log = $2 where id = $3`, [logs.length && !created.length ? 'error' : 'done', [`${created.length} record(s) created`, ...logs].join('\n'), id]);
      return { created: created.length, errors: logs.length };
    },
  },
});
