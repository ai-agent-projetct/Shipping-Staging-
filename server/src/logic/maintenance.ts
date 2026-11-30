import { hook, nextSeq, write, log } from '../orm.ts';
import { get, setState, requireState, one, all, UserError } from './util.ts';

hook('maintenance.request', {
  async defaults(c, v) { v.request_number ??= await nextSeq(c, 'maintenance.request', 'MR/{YYYY}/'); },
  async afterWrite(c, id) {
    await c.query(`update maintenance_request r set principal_id = (select principal_id from container_registry where id = r.container_id),
      damage_count = (select count(*) from maintenance_request_checklist_result where request_id = r.id and is_not_ok) where id = $1`, [id]);
  },
  actions: {
    async action_start(c, id, ctx) {
      requireState(await get(c, 'maintenance.request', id), ['draft']);
      await loadChecklist(c, id);
      await setState(c, 'maintenance.request', id, 'in_progress', ctx);
    },
    async action_load_checklist(c, id) { return { added: await loadChecklist(c, id) }; },
    async action_create_repair(c, id, ctx) {
      const r = await get(c, 'maintenance.request', id); requireState(r, ['in_progress']);
      const damaged = await all(c, `select cl.name, res.remarks from maintenance_request_checklist_result res join maintenance_request_checklist cl on cl.id = res.checklist_id
        where res.request_id = $1 and res.is_not_ok`, [id]);
      const rid = await write(c, 'maintenance.repair.request', null, {
        name: `Repair: ${r.name}`, request_id: id, principal_id: r.principal_id, user_id: r.user_id, request_user_id: ctx.uid,
        remarks: damaged.map((d) => `• ${d.name}${d.remarks ? ` — ${d.remarks}` : ''}`).join('\n') || null,
      }, ctx);
      await log(c, 'maintenance.request', id, 'Repair request created', ctx);
      return { repair_id: rid };
    },
    async action_submit(c, id, ctx) {
      const r = await get(c, 'maintenance.request', id); requireState(r, ['in_progress']);
      const pending = await one(c, `select count(*)::int n from maintenance_request_checklist_result where request_id = $1 and not coalesce(is_ok,false) and not coalesce(is_not_ok,false)`, [id]);
      if (pending!.n) throw new UserError(`${pending!.n} checklist item(s) not marked OK or Damaged`);
      await setState(c, 'maintenance.request', id, 'done', ctx);
    },
  },
});
async function loadChecklist(c: any, id: number) {
  const r = await get(c, 'maintenance.request', id);
  const res = await c.query(`insert into maintenance_request_checklist_result (request_id, checklist_id, category)
    select $1, cl.id, cl.category from maintenance_request_checklist cl where cl.request_type_id = $2
    and not exists (select 1 from maintenance_request_checklist_result x where x.request_id = $1 and x.checklist_id = cl.id) order by cl.sequence, cl.id`, [id, r.request_type_id]);
  return res.rowCount ?? 0;
}

hook('maintenance.repair.request', {
  async defaults(c, v) { v.repair_request_number ??= await nextSeq(c, 'repair.request', 'RR/{YYYY}/'); },
  async afterWrite(c, id) {
    await c.query(`update maintenance_repair_request r set total_cost = coalesce((select sum(price_subtotal) from maintenance_repair_request_job where repair_request_id = r.id), 0) where id = $1`, [id]);
  },
  actions: {
    async action_send_approval(c, id, ctx) {
      requireState(await get(c, 'maintenance.repair.request', id), ['draft']);
      if (!(await one(c, `select 1 from maintenance_repair_request_job where repair_request_id = $1`, [id]))) throw new UserError('Add at least one repair job');
      await setState(c, 'maintenance.repair.request', id, 'to_approve', ctx);
    },
    async action_approve(c, id, ctx) {
      requireState(await get(c, 'maintenance.repair.request', id), ['to_approve']);
      await c.query(`update maintenance_repair_request set approved_date = current_date where id = $1`, [id]);
      await setState(c, 'maintenance.repair.request', id, 'approved', ctx);
    },
    async action_reject(c, id, ctx, p) {
      requireState(await get(c, 'maintenance.repair.request', id), ['to_approve']);
      if (p?.reason) await c.query(`update maintenance_repair_request set reject_reason = $1 where id = $2`, [String(p.reason), id]);
      await setState(c, 'maintenance.repair.request', id, 'rejected', ctx);
    },
    async action_start(c, id, ctx) {
      requireState(await get(c, 'maintenance.repair.request', id), ['approved']);
      await c.query(`update maintenance_repair_request_job set state = 'in_progress' where repair_request_id = $1 and state = 'draft'`, [id]);
      await setState(c, 'maintenance.repair.request', id, 'in_progress', ctx);
    },
    async action_repaired(c, id, ctx) {
      requireState(await get(c, 'maintenance.repair.request', id), ['in_progress']);
      await c.query(`update maintenance_repair_request_job set state = 'done' where repair_request_id = $1`, [id]);
      await setState(c, 'maintenance.repair.request', id, 'repaired', ctx);
    },
    async action_done(c, id, ctx) { requireState(await get(c, 'maintenance.repair.request', id), ['repaired']); await setState(c, 'maintenance.repair.request', id, 'done', ctx); },
    async action_cancel(c, id, ctx) { requireState(await get(c, 'maintenance.repair.request', id), ['draft', 'in_progress', 'rejected']); await setState(c, 'maintenance.repair.request', id, 'cancelled', ctx); },
  },
});
hook('maintenance.repair.request.job', {
  async defaults(c, v) { v.repair_job_number ??= await nextSeq(c, 'repair.job', 'RJ/{YYYY}/'); },
  async afterWrite(c, id) {
    await c.query(`update maintenance_repair_request_job set price_subtotal = round((coalesce(quantity,0) * coalesce(price_unit,0))::numeric, 2) where id = $1`, [id]);
    const rr = (await one(c, `select repair_request_id r from maintenance_repair_request_job where id = $1`, [id]))?.r;
    if (rr) await c.query(`update maintenance_repair_request r set total_cost = coalesce((select sum(price_subtotal) from maintenance_repair_request_job where repair_request_id = r.id), 0) where id = $1`, [rr]);
  },
});
