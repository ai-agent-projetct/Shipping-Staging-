import { models } from '../meta.ts';
import { one, all, UserError, type Db } from '../db.ts';
import { log, type Ctx } from '../orm.ts';

export const tbl = (model: string) => `"${models[model].table}"`;

export async function get(c: Db, model: string, id: number): Promise<any> {
  const r = await one(c, `select * from ${tbl(model)} where id = $1`, [id]);
  if (!r) throw Object.assign(new UserError(`${models[model].label} #${id} not found`), { status: 404 });
  return r;
}

export async function setState(c: Db, model: string, id: number, state: string, ctx: Ctx, field = 'state', note?: string) {
  const f = models[model].fields[field];
  if (!f.options!.some(([k]) => k === state)) throw new UserError(`Invalid state ${state}`);
  await c.query(`update ${tbl(model)} set "${field}" = $1, write_date = now(), write_uid = $2 where id = $3`, [state, ctx.uid, id]);
  const label = f.options!.find(([k]) => k === state)![1];
  await log(c, model, id, `Status → <b>${label}</b>${note ? `: ${note}` : ''}`, ctx);
}

export function requireState(rec: any, states: string[], field = 'state') {
  if (!states.includes(rec[field])) throw new UserError(`Not allowed in state "${rec[field]}"`);
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const today = () => new Date().toLocaleDateString('sv');
export const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

export async function company(c: Db, ctx: Ctx) {
  return (await one(c, `select * from res_company where id = $1`, [ctx.company_id]))!;
}

export async function codeOf(c: Db, model: string, id: number | null): Promise<string> {
  if (!id) return '';
  return (await one(c, `select code from ${tbl(model)} where id = $1`, [id]))?.code ?? '';
}

export { one, all, UserError };
