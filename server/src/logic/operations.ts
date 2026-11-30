import { hook, hooks, nextSeq, write, log, type Ctx } from '../orm.ts';
import type { Db } from '../db.ts';
import { get, setState, requireState, round2, today, addDays, daysBetween, codeOf, one, all, UserError } from './util.ts';

// ---------------- masters ----------------
hook('res.partner', {
  async afterWrite(c, id) {
    await c.query(`update res_partner p set is_principal = exists (select 1 from rel_res_partner_category_ids r join res_partner_type t on t.id = r.b
      where r.a = p.id and upper(t.code) = 'PRINCIPAL') where p.id = $1`, [id]);
  },
});
hook('account.account', {
  async afterWrite(c, id) { await c.query(`update account_account set full_name = code || ' ' || name where id = $1`, [id]); },
});
hook('freight.schedule', {
  async defaults(_c, v) { v.name ??= 'New Schedule'; },
});

// ---------------- charges ----------------
const CHARGE_LINK: Record<string, string> = {
  'nvocc.revenue.charge': 'nvocc_revenue_charge_id', 'nvocc.cost.charge': 'nvocc_cost_charge_id',
  'nvocc.principal.charge': 'nvocc_principal_charge_id', 'nvocc.detention.charge': 'nvocc_detention_charge_id',
};
const CHARGE_TABLE: Record<string, string> = {
  'nvocc.revenue.charge': 'nvocc_revenue_charge', 'nvocc.cost.charge': 'nvocc_cost_charge',
  'nvocc.principal.charge': 'nvocc_principal_charge', 'nvocc.detention.charge': 'nvocc_detention_charge',
};

/** Recompute amounts + invoicing status of one charge line (company currency). */
export async function recomputeCharge(c: Db, model: string, id: number) {
  const t = CHARGE_TABLE[model], link = CHARGE_LINK[model];
  await c.query(`
    with inv as (
      select coalesce(sum(case when m.move_type in ('out_refund','in_refund') then -1 else 1 end * l.price_subtotal * coalesce(nullif(m.currency_exchange_rate, 0), 1)), 0) amt
      from account_invoice_line l join account_move m on m.id = l.move_id where l.${link} = $1 and m.state = 'posted')
    update ${t} x set
      total_currency_amount = round((coalesce(quantity,0) * coalesce(amount_rate,0))::numeric, 2),
      total_amount = round((coalesce(quantity,0) * coalesce(amount_rate,0) * coalesce(nullif(amount_conversion_rate,0),1))::numeric, 2),
      discount_amount = round((coalesce(quantity,0) * coalesce(amount_rate,0) * coalesce(nullif(amount_conversion_rate,0),1) * coalesce(discount_percentage,0) / 100)::numeric, 2),
      total_amount_after_discount = round((coalesce(quantity,0) * coalesce(amount_rate,0) * coalesce(nullif(amount_conversion_rate,0),1) * (1 - coalesce(discount_percentage,0) / 100))::numeric, 2),
      commission_amount = round((coalesce(quantity,0) * coalesce(amount_rate,0) * coalesce(nullif(amount_conversion_rate,0),1) * (1 - coalesce(discount_percentage,0) / 100) * coalesce(commission_percentage,0) / 100)::numeric, 2),
      invoiced_amount = inv.amt
    from inv where x.id = $1`, [id]);
  await c.query(`update ${t} set amount_residual = total_amount_after_discount - coalesce(invoiced_amount, 0),
    status = case when coalesce(invoiced_amount,0) = 0 then 'no' when abs(total_amount_after_discount - invoiced_amount) < 0.01 or invoiced_amount > total_amount_after_discount then 'fully_invoiced' else 'partial' end
    where id = $1`, [id]);
  const job = (await one(c, `select nvocc_service_job_id j from ${t} where id = $1`, [id]))?.j;
  if (job) await recomputeJobTotals(c, job);
}
for (const model of Object.keys(CHARGE_TABLE)) {
  hook(model, {
    async defaults(c, v) {
      if (!v.amount_currency_id && v.nvocc_service_job_id) v.amount_currency_id = (await one(c, `select currency_id from res_company where id = (select company_id from nvocc_service_job where id = $1)`, [Number(v.nvocc_service_job_id?.[0] ?? v.nvocc_service_job_id)]))?.currency_id;
    },
    async beforeWrite(c, v) {
      if (v.product_id && !v.charge_description) v.charge_description = (await one(c, `select name from product_product where id = $1`, [Number(v.product_id?.[0] ?? v.product_id)]))?.name;
    },
    async afterWrite(c, id) { await recomputeCharge(c, model, id); },
  });
}
/** Refresh invoicing status of every charge linked to a move's invoice lines. */
export async function recomputeChargesOfMove(c: Db, moveId: number) {
  for (const [model, l] of Object.entries(CHARGE_LINK)) {
    const ids = await all(c, `select distinct ${l} id from account_invoice_line where move_id = $1 and ${l} is not null`, [moveId]);
    for (const r of ids) await recomputeCharge(c, model, r.id);
  }
}

// ---------------- service job ----------------
export async function recomputeJobTotals(c: Db, id: number) {
  await c.query(`update nvocc_service_job j set
    estimated_revenue = coalesce((select sum(total_amount_after_discount) from nvocc_revenue_charge where nvocc_service_job_id = j.id), 0)
                      + coalesce((select sum(total_amount_after_discount) from nvocc_detention_charge where nvocc_service_job_id = j.id), 0),
    estimated_cost = coalesce((select sum(total_amount_after_discount) from nvocc_cost_charge where nvocc_service_job_id = j.id), 0),
    received_revenue = coalesce((select sum(invoiced_amount) from nvocc_revenue_charge where nvocc_service_job_id = j.id), 0)
                     + coalesce((select sum(invoiced_amount) from nvocc_detention_charge where nvocc_service_job_id = j.id), 0),
    paid_cost = coalesce((select sum(invoiced_amount) from nvocc_cost_charge where nvocc_service_job_id = j.id), 0),
    deposit_received = coalesce((select sum(posted_amount) from security_deposit where service_job_id = j.id and deposit_type = 'receive' and state <> 'draft'), 0)
    where j.id = $1`, [id]);
  await c.query(`update nvocc_service_job set estimated_profit = coalesce(estimated_revenue,0) - coalesce(estimated_cost,0) where id = $1`, [id]);
}

hook('nvocc.service.job', {
  async defaults(c, v) {
    const st = Number(v.shipment_type_id?.[0] ?? v.shipment_type_id) || null;
    const dir = (await codeOf(c, 'shipment.type', st)).toUpperCase().startsWith('I') ? 'I' : 'E';
    const mode = (await codeOf(c, 'transport.mode', Number(v.transport_mode_id?.[0] ?? v.transport_mode_id) || null)) || 'SEA';
    const cargo = (await codeOf(c, 'cargo.type', Number(v.cargo_type_id?.[0] ?? v.cargo_type_id) || null)) || 'GEN';
    v.name ??= await nextSeq(c, `job.${mode}.${dir}.${cargo}`, `${mode}-${dir}-${cargo}-{YYYY}-`, 5, '', v.shipment_date);
  },
  async afterWrite(c, id) {
    await c.query(`update nvocc_service_job j set
      direction = case when upper(coalesce((select code from shipment_type where id = j.shipment_type_id), 'E')) like 'I%' then 'import' else 'export' end,
      teu_total = coalesce((select sum(coalesce(nullif(sc.no_of_teu, 0), ct.total_teu, 1)) from nvocc_shipment_container sc
        left join freight_container_type ct on ct.id = sc.container_type_id where sc.nvocc_service_job_id = j.id), 0)
      where j.id = $1`, [id]);
    await c.query(`update nvocc_service_job j set
      pack_unit = s.packs, gross_weight_unit = s.w, net_weight_unit = s.nw, volume_unit = s.v
      from (select sum(quantity) packs, sum(weight_unit) w, sum(net_weight_unit) nw, sum(volume_unit) v from nvocc_shipment_container where nvocc_service_job_id = $1) s
      where j.id = $1 and j.auto_update_weight_volume and exists (select 1 from nvocc_shipment_container where nvocc_service_job_id = $1)`, [id]);
    await recomputeJobTotals(c, id);
  },
  actions: {
    async action_generate_hbl(c, id, ctx) {
      const j = await get(c, 'nvocc.service.job', id); requireState(j, ['created']);
      if (!j.hbl_number) await c.query(`update nvocc_service_job set hbl_number = $1 where id = $2`, [await nextSeq(c, 'hbl', 'HBL{YY}', 6), id]);
      await setState(c, 'nvocc.service.job', id, j.direction === 'import' ? 'bl_generated' : 'hbl_generated', ctx);
    },
    async action_booked(c, id, ctx) { requireState(await get(c, 'nvocc.service.job', id), ['hbl_generated']); await setState(c, 'nvocc.service.job', id, 'booked', ctx); },
    async action_confirm(c, id, ctx) { requireState(await get(c, 'nvocc.service.job', id), ['booked']); await setState(c, 'nvocc.service.job', id, 'confirmed', ctx); },
    async action_arrival_notice(c, id, ctx) { requireState(await get(c, 'nvocc.service.job', id), ['bl_generated']); await setState(c, 'nvocc.service.job', id, 'arrival_notice', ctx); },
    async action_request_do(c, id, ctx) { requireState(await get(c, 'nvocc.service.job', id), ['invoice_generated', 'payment_received']); await setState(c, 'nvocc.service.job', id, 'request_for_do', ctx); },
    async action_generate_do(c, id, ctx) {
      const j = await get(c, 'nvocc.service.job', id); requireState(j, ['payment_received', 'request_for_do']);
      const due = Number((await one(c, `select coalesce(sum(amount_residual),0) d from account_move where nvocc_service_job_id = $1 and state = 'posted' and move_type = 'out_invoice'`, [id]))!.d);
      if (due > 0.01) throw new UserError(`Cannot issue D/O: ${due.toFixed(2)} still due on job invoices`);
      await c.query(`update nvocc_service_job set do_number = coalesce(do_number, $1), do_date = coalesce(do_date, current_date),
        do_validity = coalesce(do_validity, current_date + 7), do_issue_by = coalesce(do_issue_by, $2) where id = $3`, [await nextSeq(c, 'delivery.order', 'DO/{YYYY}/'), ctx.name ?? '', id]);
      await setState(c, 'nvocc.service.job', id, 'd_o_generated', ctx);
    },
    async action_change_status(c, id, ctx, p) {
      if (!p?.state) throw new UserError('Choose a status');
      await setState(c, 'nvocc.service.job', id, String(p.state), ctx, 'state', p.reason ? String(p.reason) : undefined);
    },
    async action_create_invoices(c, id, ctx) { return { move_ids: await invoiceCharges(c, id, ctx, 'out') }; },
    async action_create_bills(c, id, ctx) { return { move_ids: await invoiceCharges(c, id, ctx, 'in') }; },
    async action_compute_detention(c, id, ctx) { return computeDetention(c, id, ctx); },
  },
});

/** Create draft invoices (out) or bills (in) for un-invoiced job charges, one per partner + currency. */
export async function invoiceCharges(c: Db, jobId: number, ctx: Ctx, kind: 'out' | 'in'): Promise<number[]> {
  const j = await get(c, 'nvocc.service.job', jobId);
  const sources = kind === 'out'
    ? [['nvocc_revenue_charge', 'nvocc_revenue_charge_id', 'property_account_income_id', 'out_invoice'], ['nvocc_detention_charge', 'nvocc_detention_charge_id', 'detention_account_id', 'out_invoice'],
       ['nvocc_principal_charge', 'nvocc_principal_charge_id', 'property_account_income_id', 'out_invoice']]
    : [['nvocc_cost_charge', 'nvocc_cost_charge_id', 'property_account_expense_id', 'in_invoice'], ['nvocc_principal_charge', 'nvocc_principal_charge_id', 'property_account_expense_id', 'in_invoice']];
  const groups = new Map<string, { partner: number; currency: number; rate: number; lines: any[] }>();
  for (const [table, link, acctField] of sources) {
    const dirFilter = table === 'nvocc_principal_charge' ? `and x.direction = '${kind === 'out' ? 'receivable' : 'payable'}'` : '';
    const rows = await all(c, `select x.*, p.${acctField} prod_account from ${table} x join product_product p on p.id = x.product_id
      where x.nvocc_service_job_id = $1 and coalesce(x.status, 'no') <> 'fully_invoiced' ${dirFilter} order by x.sequence, x.id`, [jobId]);
    for (const r of rows) {
      const key = `${r.partner_id}-${r.amount_currency_id}`;
      if (!groups.has(key)) groups.set(key, { partner: r.partner_id, currency: r.amount_currency_id, rate: r.amount_conversion_rate || 1, lines: [] });
      const already = Number((await one(c, `select coalesce(sum(l.quantity),0) q from account_invoice_line l join account_move m on m.id = l.move_id
        where l.${link} = $1 and m.state <> 'cancel'`, [r.id]))!.q);
      const qty = round2(Number(r.quantity) - already);
      if (qty <= 0) continue;
      const taxes = (await all(c, `select b from rel_${table}_tax_ids where a = $1`, [r.id])).map((t) => t.b);
      groups.get(key)!.lines.push({
        product_id: r.product_id, name: r.charge_description, account_id: r.property_account_id ?? r.prod_account, quantity: qty, price_unit: r.amount_rate,
        discount: r.discount_percentage ?? 0, tax_ids: taxes, nvocc_service_job_id: jobId, container_registry_id: r.container_registry_id ?? r.container_id ?? null, [link]: r.id,
      });
    }
  }
  const ids: number[] = [];
  // Settings: invoice date from sailing/arrival date; default journal per shipment type
  const co = (await one(c, `select invoice_date_based_on_sailing_eta f, import_journal_id ij, export_journal_id ej from res_company where id = $1`, [ctx.company_id])) ?? {};
  const etaOrSail = j.direction === 'import' ? (j.ata_time ?? j.eta_time) : (j.sailing_date ?? j.etd_time);
  const invDate = co.f && etaOrSail ? new Date(etaOrSail).toLocaleDateString('sv') : today();
  const journal = kind === 'out' ? (j.direction === 'import' ? co.ij : co.ej) ?? undefined : undefined;
  for (const g of groups.values()) {
    if (!g.lines.length) continue;
    const moveType = kind === 'out' ? 'out_invoice' : 'in_invoice';
    ids.push(await write(c, 'account.move', null, {
      move_type: moveType, partner_id: g.partner, currency_id: g.currency, currency_exchange_rate: g.rate, invoice_date: invDate, journal_id: journal,
      nvocc_service_job_id: jobId, charge_service_job_ids: [jobId], vessel_id: j.vessel_id, voyage_id: j.voyage_id, principal_id: j.principal_id,
      invoice_origin: j.name, ref: j.hbl_number ?? j.name, is_import_invoice: j.direction === 'import', invoice_line_ids: g.lines,
    }, ctx));
  }
  if (!ids.length) throw new UserError(kind === 'out' ? 'Nothing to invoice' : 'Nothing to bill');
  await log(c, 'nvocc.service.job', jobId, `${ids.length} draft ${kind === 'out' ? 'invoice(s)' : 'bill(s)'} created`, ctx);
  return ids;
}

/** Import detention: chargeable days beyond free days, priced by slab tariff, per container. */
export async function computeDetention(c: Db, jobId: number, ctx: Ctx) {
  const j = await get(c, 'nvocc.service.job', jobId);
  if (!j.customer_id) throw new UserError('Set the customer on the job first');
  const arrival = j.ata_time ?? j.eta_time;
  if (!arrival) throw new UserError('Set ETA/ATA on the job first');
  const start = new Date(arrival).toLocaleDateString('sv');
  const lines = await all(c, `select tl.*, t.currency_id, t.id tariff_id from charges_tariff_line tl join charges_tariff t on t.id = tl.charge_tariff_id
    join product_product p on p.id = tl.charge_id where t.state = 'approved' and t.tariff_type = 'sell_tariff' and tl.tariff_base = 'slab' and p.charge_type = 'detention'
    and (t.valid_from is null or t.valid_from <= $1) and (t.valid_to is null or t.valid_to >= $1) order by t.id`, [start]);
  if (!lines.length) throw new UserError('No approved detention slab tariff found');
  await c.query(`delete from nvocc_detention_charge where nvocc_service_job_id = $1 and coalesce(status, 'no') = 'no'`, [jobId]);
  const containers = await all(c, `select * from nvocc_shipment_container where nvocc_service_job_id = $1`, [jobId]);
  let created = 0;
  for (const ct of containers) {
    const ret = ct.container_registry_id ? await one(c, `select a.date from container_activity a join container_activity_type t on t.id = a.activity_id
      where a.container_id = $1 and t.is_last_activity and a.date >= $2 order by a.date limit 1`, [ct.container_registry_id, start]) : undefined;
    const end = ret?.date ?? today();
    const total = daysBetween(start, end) + 1, free = j.free_days ?? 0, chargeable = Math.max(0, total - free);
    const tl = lines[0]; // ponytail: first matching detention tariff wins; add customer/principal-specific tariff matching if needed
    const slabs = await all(c, `select * from slab_line where slab_tariff_line_id = $1 and (container_type_id is null or container_type_id = $2) order by from_days`, [tl.id, ct.container_type_id]);
    const applied: any[] = []; let amount = 0;
    for (const s of slabs) {
      const from = Math.max(1, s.from_days ?? 1), to = s.to_days || 100000;
      const days = Math.max(0, Math.min(chargeable, to) - from + 1);
      if (days > 0) { applied.push({ container_type_id: ct.container_type_id, from_days: from, to_days: to, days, rate: s.rate, amount: round2(days * s.rate) }); amount += days * s.rate; }
    }
    if (!chargeable || !amount) continue;
    await write(c, 'nvocc.detention.charge', null, {
      nvocc_service_job_id: jobId, product_id: tl.charge_id, partner_id: j.customer_id, charges_tariff_id: tl.tariff_id, tariff_line_id: tl.id,
      container_registry_id: ct.container_registry_id, container_type_id: ct.container_type_id, date_from: start, date_to: end, free_days: free,
      total_days: total, log_days: chargeable, quantity: 1, amount_rate: round2(amount), amount_currency_id: tl.currency_id, amount_conversion_rate: 1, slab_line_ids: applied,
    }, ctx);
    created++;
  }
  await log(c, 'nvocc.service.job', jobId, `Detention computed: ${created} container(s) charged`, ctx);
  return { created };
}

hook('nvocc.shipment.container', {
  async beforeWrite(c, v) {
    const reg = Number(v.container_registry_id?.[0] ?? v.container_registry_id) || null;
    if (reg) {
      const r = await one(c, `select name, container_type_id from container_registry where id = $1`, [reg]);
      v.container_number ??= r?.name; v.container_type_id ??= r?.container_type_id;
    }
  },
  async afterWrite(c, id) {
    const job = (await one(c, `select nvocc_service_job_id j from nvocc_shipment_container where id = $1`, [id]))?.j;
    if (job) await hookAfterJob(c, job);
  },
});
async function hookAfterJob(c: Db, jobId: number) {
  await hooks['nvocc.service.job'].afterWrite!(c, jobId, { uid: 0, company_id: 0, admin: true });
}

// ---------------- booking ----------------
hook('nvocc.pre.booking', {
  async defaults(c, v) {
    // PB-SEA-EXP-FCL/2026/04141 — the same number is the booking's CRO and gate pass (2026-04141)
    if (v.name) return;
    const idOf = (x: any) => (Array.isArray(x) ? x[0] : x && typeof x === 'object' ? x.id : x) ?? null;
    const mode = await codeOf(c, 'transport.mode', idOf(v.transport_mode_id)), type = await codeOf(c, 'shipment.type', idOf(v.shipment_type_id)), cargo = await codeOf(c, 'cargo.type', idOf(v.cargo_type_id));
    const n = await nextSeq(c, 'pre.booking.number', '', 5), y = (v.date ? new Date(v.date) : new Date()).getFullYear();
    v.name = `PB-${mode || 'SEA'}-${type || 'EXP'}-${cargo || 'FCL'}/${y}/${n}`;
    v.cro_no ??= `${y}-${n}`;
    v.gate_pass_no ??= `${y}-${n}`;
  },
  async defaultGet(c) {
    const id = async (t: string, code: string) => (await one(c, `select id from ${t} where code = $1 limit 1`, [code]))?.id;
    const d = new Date(); d.setDate(d.getDate() + 30);
    return { shipment_job_type_id: await id('shipment_job_type', 'LA'), transport_mode_id: await id('transport_mode', 'SEA'), cargo_type_id: await id('cargo_type', 'FCL'),
      shipment_type_id: await id('shipment_type', 'EXP'), booking_expiry_date: d.toLocaleDateString('sv') };
  },
  async afterWrite(c, id) {
    await c.query(`update nvocc_pre_booking_line set
      total_sell_amount = round((coalesce(quantity,0) * coalesce(sell_amount_rate,0) * coalesce(nullif(sell_conversion_rate,0),1))::numeric, 2),
      total_cost_amount = round((coalesce(quantity,0) * coalesce(cost_amount_rate,0) * coalesce(nullif(cost_conversion_rate,0),1))::numeric, 2)
      where pre_booking_id = $1`, [id]);
    await c.query(`update nvocc_pre_booking_line set estimated_margin = total_sell_amount - total_cost_amount,
      estimated_margin_percentage = case when total_sell_amount <> 0 then round(((total_sell_amount - total_cost_amount) / total_sell_amount * 100)::numeric, 2) else 0 end where pre_booking_id = $1`, [id]);
    await c.query(`update nvocc_pre_booking_container_lines l set teu = coalesce(l.count, 0) * coalesce((select total_teu from freight_container_type where id = l.container_type_id), 1) where pre_booking_id = $1`, [id]);
    await c.query(`update nvocc_pre_booking b set estimated_total_revenue = s.r, estimated_total_cost = s.c, estimated_profit = s.r - s.c,
      estimated_margin_percent = case when s.r <> 0 then round(((s.r - s.c) / s.r * 100)::numeric, 2) else 0 end
      from (select coalesce(sum(total_sell_amount),0) r, coalesce(sum(total_cost_amount),0) c from nvocc_pre_booking_line where pre_booking_id = $1) s where b.id = $1`, [id]);
  },
  actions: {
    async action_generate_cro(c, id, ctx) {
      const b = await get(c, 'nvocc.pre.booking', id); requireState(b, ['draft']);
      if (!(await one(c, `select 1 from nvocc_pre_booking_container_lines where pre_booking_id = $1`, [id]))) throw new UserError('Add container requirement lines first');
      await c.query(`update nvocc_pre_booking set cro_no = coalesce(cro_no, $1), booking_expiry_date = coalesce(booking_expiry_date, current_date + 7) where id = $2`, [await nextSeq(c, 'cro', 'CRO{YY}', 6), id]);
      await setState(c, 'nvocc.pre.booking', id, 'cro_generated', ctx);
    },
    async action_send_approval(c, id, ctx) {
      const b = await get(c, 'nvocc.pre.booking', id); requireState(b, ['draft', 'cro_generated', 'edit_approved_job']);
      if (!b.cro_no) await c.query(`update nvocc_pre_booking set cro_no = $1 where id = $2`, [await nextSeq(c, 'cro', 'CRO{YY}', 6), id]);
      await setState(c, 'nvocc.pre.booking', id, 'to_approve', ctx);
    },
    async action_approve(c, id, ctx) {
      requireState(await get(c, 'nvocc.pre.booking', id), ['to_approve']);
      await c.query(`update nvocc_pre_booking set approving_user_id = $1 where id = $2`, [ctx.uid, id]);
      await setState(c, 'nvocc.pre.booking', id, 'accept', ctx);
    },
    async action_reject(c, id, ctx, p) {
      requireState(await get(c, 'nvocc.pre.booking', id), ['to_approve']);
      const reason = String(p?.reason ?? '').trim();
      if (!reason) throw new UserError('A reject reason is required');
      await c.query(`update nvocc_pre_booking set approver_reject_reason = $1 where id = $2`, [reason, id]);
      await c.query(`insert into booking_reject_reason (pre_booking_id, reason, create_uid, write_uid) values ($1, $2, $3, $3)`, [id, reason, ctx.uid]);
      await setState(c, 'nvocc.pre.booking', id, 'reject', ctx, 'state', reason);
    },
    async action_edit_approved(c, id, ctx) { requireState(await get(c, 'nvocc.pre.booking', id), ['accept']); await setState(c, 'nvocc.pre.booking', id, 'edit_approved_job', ctx); },
    async action_change_status(c, id, ctx, p) {
      if (!p?.state) throw new UserError('Choose a status');
      if (p.reason_id) await c.query(`update nvocc_pre_booking set change_reason_id = $1 where id = $2`, [Number(p.reason_id), id]);
      await setState(c, 'nvocc.pre.booking', id, String(p.state), ctx, 'state', p.reason ? String(p.reason) : undefined);
    },
    async action_convert_job(c, id, ctx) {
      const b = await get(c, 'nvocc.pre.booking', id); requireState(b, ['accept']);
      if (b.export_shipment_job_id) throw new UserError('Export job already created');
      const cargo = await all(c, `select * from nvocc_pre_booking_cargo_lines where pre_booking_id = $1`, [id]);
      const req = await all(c, `select * from nvocc_pre_booking_container_lines where pre_booking_id = $1`, [id]);
      const containers = cargo.length
        ? cargo.map((l) => ({ container_registry_id: l.container_registry_id, container_number: l.container_number, container_type_id: l.container_type_id, seal_number: l.seal_number,
          quantity: l.quantity, weight_unit: l.weight, weight_unit_uom_id: l.weight_uom_id, net_weight_unit: l.net_weight_unit, volume_unit: l.volume, volume_unit_uom_id: l.volume_uom_id,
          is_hazardous: l.is_hazardous, haz_class_id: l.haz_class_id, haz_sub_class_id: l.haz_sub_class_id, haz_un_number: l.haz_un_number, container_temperature: l.container_temperature, vent: l.vent, soc: 'N' }))
        : req.flatMap((l) => Array.from({ length: l.count ?? 1 }, () => ({ container_type_id: l.container_type_id, soc: 'N' })));
      const lines = await all(c, `select * from nvocc_pre_booking_line where pre_booking_id = $1 order by sequence, id`, [id]);
      const parties = await all(c, `select * from nvocc_job_partner where pre_booking_id = $1`, [id]);
      const jobId = await write(c, 'nvocc.service.job', null, {
        shipment_type_id: b.shipment_type_id, cargo_type_id: b.cargo_type_id, transport_mode_id: b.transport_mode_id, service_mode_id: b.service_mode_id,
        job_type_id: b.shipment_job_type_id, packaging_mode: b.packaging_mode, pre_booking_id: id, cro_no: b.cro_no, customer_id: b.client_id, empty_depot_id: b.empty_depot_id,
        inco_term_id: b.incoterm_id, team_id: b.team_id, sale_agent_id: b.user_id, shipping_line_id: b.carrier_id, vessel_id: b.vessel_id, voyage_id: b.voyage_id,
        origin_un_location_id: b.origin_un_location_id, origin_port_un_location_id: b.port_of_loading_id, destination_un_location_id: b.destination_un_location_id,
        destination_port_un_location_id: b.port_of_discharge_id, customer_reference_number: b.reference_number, egm_number: b.egm_number, egm_date: b.egm_date,
        gate_pass_no: b.gate_pass_no, is_hazardous: b.is_dangerous_good, haz_class_id: b.haz_class_id, haz_sub_class_id: b.haz_sub_class_id, haz_un_number: b.haz_un_number,
        goods_value_amount: b.goods_value, goods_value_currency_id: b.goods_value_currency_id, insurance_value_amount: b.insurance_value, insurance_value_currency_id: b.insurance_value_currency_id,
        pack_unit: b.pack_unit, gross_weight_unit: b.gross_weight_unit, net_weight_unit: b.net_weight_unit, volume_unit: b.volume_unit, auto_update_weight_volume: !!cargo.length,
        container_ids: containers,
        shipment_partner_ids: parties.map((p) => ({ partner_type_id: p.partner_type_id, partner_id: p.partner_id, party_address_id: p.party_address_id })),
        revenue_line_ids: lines.filter((l) => l.sell_amount_rate).map((l) => ({ product_id: l.product_id, charge_description: l.service_name, partner_id: l.debtor_partner_id ?? b.client_id,
          measurement_basis_id: l.measurement_basis_id, container_type_id: l.container_type_id, quantity: l.quantity, amount_currency_id: l.sell_currency_id,
          amount_rate: l.sell_amount_rate, amount_conversion_rate: l.sell_conversion_rate || 1, pre_booking_line_id: l.id, remarks: l.sell_remarks })),
        cost_line_ids: lines.filter((l) => l.cost_amount_rate && l.creditor_partner_id).map((l) => ({ product_id: l.product_id, charge_description: l.service_name, partner_id: l.creditor_partner_id,
          measurement_basis_id: l.measurement_basis_id, container_type_id: l.container_type_id, quantity: l.quantity, amount_currency_id: l.cost_currency_id,
          amount_rate: l.cost_amount_rate, amount_conversion_rate: l.cost_conversion_rate || 1, pre_booking_line_id: l.id, remarks: l.cost_remarks })),
      }, ctx);
      await c.query(`update nvocc_pre_booking set export_shipment_job_id = $1 where id = $2`, [jobId, id]);
      await c.query(`update container_activity set nvocc_service_job_id = $1 where pre_booking_id = $2 and nvocc_service_job_id is null`, [jobId, id]);
      await log(c, 'nvocc.pre.booking', id, `Export job created`, ctx);
      return { job_id: jobId };
    },
  },
});

// ---------------- consolidation ----------------
hook('nvocc.master.service.job', {
  async defaults(c, v) { v.name ??= await nextSeq(c, 'consolidation', 'CONS/{YYYY}/'); },
  actions: {
    async action_attach_jobs(c, id, ctx, p) {
      const ids = (p?.job_ids ?? []).map(Number);
      if (!ids.length) throw new UserError('Select jobs to attach');
      const m = await get(c, 'nvocc.master.service.job', id);
      await c.query(`update nvocc_service_job set parent_id = $1, mbl_number = coalesce($2, mbl_number) where id = any($3)`, [id, m.mbl_number, ids]);
      await setState(c, 'nvocc.master.service.job', id, 'attached_bl', ctx);
    },
    async action_detach_jobs(c, id, ctx, p) {
      await c.query(`update nvocc_service_job set parent_id = null where parent_id = $1 and id = any($2)`, [id, (p?.job_ids ?? []).map(Number)]);
      if (!(await one(c, `select 1 from nvocc_service_job where parent_id = $1`, [id]))) await setState(c, 'nvocc.master.service.job', id, 'draft', ctx);
    },
    async action_cancel(c, id, ctx) {
      await c.query(`update nvocc_service_job set parent_id = null where parent_id = $1`, [id]);
      await setState(c, 'nvocc.master.service.job', id, 'cancelled', ctx);
    },
  },
});

// ---------------- manifest ----------------
async function manifestTotals(c: Db, id: number) {
  await c.query(`update nvocc_manifest m set
    total_hbl_count = (select count(*) from nvocc_service_job where job_manifest_id = m.id and hbl_number is not null),
    total_mbl_count = (select count(distinct mbl_number) from nvocc_service_job where job_manifest_id = m.id and mbl_number is not null),
    total_container_count = (select count(*) from nvocc_shipment_container sc join nvocc_service_job j on j.id = sc.nvocc_service_job_id where j.job_manifest_id = m.id),
    total_20ft_count = (select count(*) from nvocc_shipment_container sc join nvocc_service_job j on j.id = sc.nvocc_service_job_id
      join freight_container_type ct on ct.id = sc.container_type_id where j.job_manifest_id = m.id and ct.code like '2%'),
    total_40ft_count = (select count(*) from nvocc_shipment_container sc join nvocc_service_job j on j.id = sc.nvocc_service_job_id
      join freight_container_type ct on ct.id = sc.container_type_id where j.job_manifest_id = m.id and ct.code like '4%')
    where m.id = $1`, [id]);
}
hook('nvocc.manifest', {
  async defaults(c, v) {
    const code = (await codeOf(c, 'shipment.type', Number(v.shipment_type_id?.[0] ?? v.shipment_type_id) || null)) || 'MAN';
    v.name ??= await nextSeq(c, `manifest.${code}`, `${code}-MH-`, 5, '/{YY}', v.arrival_date);
    v.year ??= String(new Date().getFullYear());
  },
  async afterWrite(c, id) {
    const m = await get(c, 'nvocc.manifest', id);
    await c.query(`update nvocc_service_job set vessel_id = coalesce(vessel_id, $1), voyage_id = coalesce(voyage_id, $2), igm_number = coalesce(igm_number, $3),
      igm_date = coalesce(igm_date, $4), vir_no = coalesce(vir_no, $5) where job_manifest_id = $6`, [m.vessel_id, m.voyage_id, m.igm_no, m.igm_date, m.vir_no, id]);
    await manifestTotals(c, id);
  },
  actions: {
    async action_attach_jobs(c, id, ctx, p) {
      const ids = (p?.job_ids ?? []).map(Number);
      if (!ids.length) throw new UserError('Select jobs to attach');
      await c.query(`update nvocc_service_job set job_manifest_id = $1 where id = any($2)`, [id, ids]);
      await hooks['nvocc.manifest'].afterWrite!(c, id, ctx);
      await log(c, 'nvocc.manifest', id, `${ids.length} job(s) attached`, ctx);
    },
    async action_detach_jobs(c, id, ctx, p) {
      await c.query(`update nvocc_service_job set job_manifest_id = null where job_manifest_id = $1 and id = any($2)`, [id, (p?.job_ids ?? []).map(Number)]);
      await manifestTotals(c, id);
    },
    async action_update_index(c, id, ctx) {
      const m = await get(c, 'nvocc.manifest', id);
      const jobs = await all(c, `select id from nvocc_service_job where job_manifest_id = $1 order by hbl_number nulls last, id`, [id]);
      for (const [i, j] of jobs.entries()) await c.query(`update nvocc_service_job set index_number = $1 where id = $2`, [String((m.starting_index ?? 1) + i), j.id]);
      await log(c, 'nvocc.manifest', id, `Job index updated (${jobs.length})`, ctx);
    },
    async action_generate_weboc(c, id, ctx) {
      await c.query(`update nvocc_service_job set is_weboc_generated = true where job_manifest_id = $1`, [id]);
      await log(c, 'nvocc.manifest', id, 'WeBOC generated', ctx);
      return { print: 'weboc_csv' };
    },
    async action_confirm(c, id, ctx) { await setState(c, 'nvocc.manifest', id, 'confirmed', ctx, 'status'); },
  },
});

// ---------------- container activity ----------------
hook('container.activity', {
  async beforeWrite(c, v, id) {
    const cid = Number(v.container_id?.[0] ?? v.container_id) || (id ? (await get(c, 'container.activity', id)).container_id : null);
    if (cid) {
      const r = await one(c, `select container_type_id, principal_id from container_registry where id = $1`, [cid]);
      v.container_type_id = r?.container_type_id; v.principal_id ??= r?.principal_id;
      if (!id) v.nvocc_container_last_activity_id = (await one(c, `select activity_id from container_activity where container_id = $1 order by date desc, id desc limit 1`, [cid]))?.activity_id ?? null;
    }
  },
  async afterWrite(c, id) {
    const a = await get(c, 'container.activity', id);
    await c.query(`update container_activity set is_newest_activity = (id = (select id from container_activity where container_id = $1 order by date desc, id desc limit 1)) where container_id = $1`, [a.container_id]);
    await c.query(`update container_registry r set last_activity_id = a.activity_id, last_activity_date = a.date, current_location_id = a.location_id, container_status = a.container_status
      from (select * from container_activity where container_id = $1 order by date desc, id desc limit 1) a where r.id = $1`, [a.container_id]);
  },
});

// ---------------- tariff + charge assignment ----------------
hook('charges.tariff', {
  actions: {
    async action_approve(c, id, ctx) { await setState(c, 'charges.tariff', id, 'approved', ctx); },
    async action_unapprove(c, id, ctx) { await setState(c, 'charges.tariff', id, 'unapproved', ctx); },
  },
});
hook('auto.assign.charges', {
  async defaults(c, v) { v.name ??= await nextSeq(c, 'charge.assign', 'CA/{YYYY}/'); },
  actions: {
    async action_load_jobs(c, id) {
      const a = await get(c, 'auto.assign.charges', id);
      const jobs = await all(c, `select id from nvocc_service_job where ($1::int is null or vessel_id = $1) and ($2::int is null or voyage_id = $2)
        and ($3::int is null or shipment_type_id = $3) and state <> 'cancelled'`, [a.vessel_id, a.voyage_id, a.shipment_type_id]);
      await c.query(`delete from rel_auto_assign_charges_job_ids where a = $1`, [id]);
      if (jobs.length) await c.query(`insert into rel_auto_assign_charges_job_ids (a, b) select $1, unnest($2::int[])`, [id, jobs.map((j) => j.id)]);
      return { jobs: jobs.length };
    },
    async action_assign(c, id, ctx) {
      const a = await get(c, 'auto.assign.charges', id);
      const jobs = await all(c, `select j.* from nvocc_service_job j join rel_auto_assign_charges_job_ids r on r.b = j.id where r.a = $1`, [id]);
      if (!jobs.length) throw new UserError('No jobs selected — use Load Jobs or pick jobs');
      const picked = (await all(c, `select b from rel_auto_assign_charges_tariff_ids where a = $1`, [id])).map((r) => r.b);
      let created = 0;
      for (const j of jobs) {
        const tariffs = await all(c, `select * from charges_tariff t where t.state = 'approved' and t.tariff_type = $1
          and ($2::int[] is null or cardinality($2::int[]) = 0 or t.id = any($2)) and (t.transport_mode_id = $3)
          and (t.shipping_line_id is null or t.shipping_line_id = $4) and (t.operation_id is null or t.operation_id = $5)
          and (t.valid_from is null or t.valid_from <= $6) and (t.valid_to is null or t.valid_to >= $6)`,
          [a.tariff_type, a.tariff_for === 'specific' ? picked : null, j.transport_mode_id, j.shipping_line_id, j.shipment_type_id, j.shipment_date]);
        for (const t of tariffs) {
          for (const l of await all(c, `select tl.*, mb.name basis from charges_tariff_line tl left join freight_measurement_basis mb on mb.id = tl.measurement_basis_id
            where tl.charge_tariff_id = $1 and tl.tariff_base = 'normal'`, [t.id])) {
            const types = (await all(c, `select b from rel_charges_tariff_line_container_type_ids where a = $1`, [l.id])).map((r) => r.b);
            const basis = String(l.basis ?? '').toLowerCase();
            const groups: { type: number | null; qty: number }[] = [];
            if (basis.includes('container') || basis.includes('teu')) {
              for (const g of await all(c, `select container_type_id t, count(*)::int n from nvocc_shipment_container where nvocc_service_job_id = $1 group by 1`, [j.id]))
                if (!types.length || types.includes(g.t)) groups.push({ type: g.t, qty: g.n });
            } else if (basis.includes('weight') || basis.includes('kg') || basis.includes('ton')) groups.push({ type: null, qty: Number(j.gross_weight_unit ?? 0) / (basis.includes('ton') ? 1000 : 1) });
            else if (basis.includes('cbm') || basis.includes('volume')) groups.push({ type: null, qty: Number(j.volume_unit ?? 0) });
            else groups.push({ type: null, qty: 1 });
            const model = a.tariff_type === 'buy_tariff' ? 'nvocc.cost.charge' : 'nvocc.revenue.charge';
            const table = a.tariff_type === 'buy_tariff' ? 'nvocc_cost_charge' : 'nvocc_revenue_charge';
            const partner = a.tariff_type === 'buy_tariff' ? t.client_id : (j.customer_id ?? t.client_id);
            if (!partner) continue;
            for (const g of groups.filter((x) => x.qty > 0)) {
              if (await one(c, `select 1 from ${table} where nvocc_service_job_id = $1 and tariff_line_id = $2 and container_type_id is not distinct from $3`, [j.id, l.id, g.type])) continue;
              await write(c, model, null, { nvocc_service_job_id: j.id, product_id: l.charge_id, partner_id: partner, tariff_line_id: l.id, measurement_basis_id: l.measurement_basis_id,
                container_type_id: g.type, quantity: g.qty, amount_rate: l.shipment_rate, amount_currency_id: t.currency_id, amount_conversion_rate: 1,
                commission_percentage: l.is_commission_on_tariff ? l.commission_in_percentage : 0 }, ctx);
              created++;
            }
          }
        }
      }
      await c.query(`update auto_assign_charges set state = 'done', result = $1 where id = $2`, [`${created} charge line(s) created on ${jobs.length} job(s)`, id]);
      return { created };
    },
  },
});

// helpers used by other modules
export { addDays };
