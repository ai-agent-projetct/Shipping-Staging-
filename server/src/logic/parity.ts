/** Workflow details matching the source app (button rules, computed totals, credit limit, deposits, activities). */
import { hook, hooks, nextSeq, write, log, type Ctx } from '../orm.ts';
import type { Db } from '../db.ts';
import { get, setState, requireState, round2, one, all, UserError } from './util.ts';
import { postMove, reconcileMoves } from './accounting.ts';

const ADMIN: Ctx = { uid: 0, company_id: 0, admin: true };

// ---------------- booking ----------------
async function ensureCro(c: Db, id: number) {
  if (!(await one(c, `select 1 from nvocc_pre_booking_container_lines where pre_booking_id = $1`, [id]))) throw new UserError('Add container requirement lines before generating the CRO');
  await c.query(`update nvocc_pre_booking set cro_no = coalesce(cro_no, $1), booking_expiry_date = coalesce(booking_expiry_date, current_date + 7) where id = $2`, [await nextSeq(c, 'cro', '{YYYY}-', 5), id]);
}
hook('nvocc.pre.booking', {
  async afterWrite(c, id) { await c.query(`update nvocc_pre_booking set chargeable = greatest(coalesce(gross_weight_unit,0), coalesce(weight_volume_unit,0)) where id = $1`, [id]); },
  actions: {
    async action_change_status(c, id, ctx, p) {
      const b = await get(c, 'nvocc.pre.booking', id);
      if (['accept', 'cancel', 'expire', 'reject', 'to_approve'].includes(b.state)) throw new UserError('Status cannot be changed from here in this state');
      const to = String(p?.state ?? '');
      if (!to) throw new UserError('Choose a status');
      if (['accept', 'to_approve'].includes(to)) throw new UserError('Use Send for Approval / Approve for this step');
      if (to === 'cro_generated') await ensureCro(c, id);
      if (p.reason_id) await c.query(`update nvocc_pre_booking set change_reason_id = $1 where id = $2`, [Number(p.reason_id), id]);
      await setState(c, 'nvocc.pre.booking', id, to, ctx, 'state', p.reason ? String(p.reason) : undefined);
    },
    async action_generate_cro(c, id, ctx) { requireState(await get(c, 'nvocc.pre.booking', id), ['draft']); await ensureCro(c, id); await setState(c, 'nvocc.pre.booking', id, 'cro_generated', ctx); },
    async action_send_approval(c, id, ctx) {
      const b = await get(c, 'nvocc.pre.booking', id); requireState(b, ['cro_generated', 'edit_approved_job']);
      if (b.allow_approval === false) throw new UserError('Approval is not allowed for this booking');
      if (!b.cro_no) await ensureCro(c, id);
      await setState(c, 'nvocc.pre.booking', id, 'to_approve', ctx);
    },
  },
});

// ---------------- service job ----------------
export async function refreshJob(c: Db, id: number) {
  await c.query(`update nvocc_service_job j set
    voyage_number = (select name from freight_voyage where id = j.voyage_id),
    due_revenue = coalesce(estimated_revenue,0) - coalesce(received_revenue,0), due_cost = coalesce(estimated_cost,0) - coalesce(paid_cost,0),
    deposit_amount = coalesce((select sum(deposit_amount) from security_deposit where service_job_id = j.id and state <> 'draft'), 0),
    deposit_adjusted_amount = coalesce((select sum(adjusted_amount) from security_deposit where service_job_id = j.id), 0),
    deposit_refunded_amount = coalesce((select sum(refunded_amount) from security_deposit where service_job_id = j.id), 0),
    is_refund_requisition = exists (select 1 from security_deposit_refund_requisition where nvocc_service_job_id = j.id and state = 'approve'),
    total_detention_received = coalesce((select sum(invoiced_amount) from nvocc_detention_charge where nvocc_service_job_id = j.id), 0),
    detention_adjusted = coalesce((select sum(dl.adjusted_amount) from detention_adjustment_line dl join account_move m on m.id = dl.move_id where m.nvocc_service_job_id = j.id and m.state = 'posted'), 0),
    detention_refunded = coalesce(detention_refunded, 0)
    where j.id = $1`, [id]);
  await c.query(`update nvocc_service_job set detention_balance = total_detention_received - detention_adjusted - detention_refunded where id = $1`, [id]);
}
hook('nvocc.service.job', {
  async afterWrite(c, id) { await refreshJob(c, id); },
  actions: {
    async action_change_status(c, id, ctx, p) {
      const to = String(p?.state ?? '');
      if (!to) throw new UserError('Choose a status');
      const j = await get(c, 'nvocc.service.job', id);
      if (['hbl_generated', 'bl_generated'].includes(to) && !j.hbl_number) await c.query(`update nvocc_service_job set hbl_number = $1 where id = $2`, [await nextSeq(c, 'hbl', 'HBL{YY}', 6), id]);
      if (to === 'd_o_generated') return hooks['nvocc.service.job'].actions!.action_generate_do(c, id, ctx, { force: true });
      await setState(c, 'nvocc.service.job', id, to, ctx, 'state', p.reason ? String(p.reason) : undefined);
    },
    async action_request_do(c, id, ctx) {
      const j = await get(c, 'nvocc.service.job', id);
      if (j.direction !== 'import') throw new UserError('D/O applies to import jobs');
      requireState(j, ['arrival_notice', 'invoice_generated', 'payment_received']);
      await setState(c, 'nvocc.service.job', id, 'request_for_do', ctx);
    },
    async action_generate_do(c, id, ctx, p) {
      const j = await get(c, 'nvocc.service.job', id);
      if (!p?.force) requireState(j, ['request_for_do']);
      const due = Number((await one(c, `select coalesce(sum(amount_residual),0) d from account_move where nvocc_service_job_id = $1 and state = 'posted' and move_type = 'out_invoice'`, [id]))!.d);
      // ponytail: hard credit-control rule (no D/O while invoices are unpaid); relax to a warning if the agency releases on credit
      if (due > 0.01) throw new UserError(`Cannot issue D/O: ${due.toFixed(2)} still due on job invoices`);
      await c.query(`update nvocc_service_job set do_number = coalesce(do_number, $1), do_date = coalesce(do_date, current_date),
        do_validity = coalesce(do_validity, current_date + 7), do_issue_by = coalesce(do_issue_by, $2) where id = $3`, [await nextSeq(c, 'delivery.order', 'DO/{YYYY}/'), ctx.name ?? '', id]);
      await setState(c, 'nvocc.service.job', id, 'd_o_generated', ctx);
    },
  },
});
hook('security.deposit.refund.requisition', {
  async afterWrite(c, id) { const j = (await one(c, `select nvocc_service_job_id j from security_deposit_refund_requisition where id = $1`, [id]))?.j; if (j) await refreshJob(c, j); },
  actions: {
    async action_approve(c, id, ctx) {
      await setState(c, 'security.deposit.refund.requisition', id, 'approve', ctx);
      const j = (await one(c, `select nvocc_service_job_id j from security_deposit_refund_requisition where id = $1`, [id]))?.j;
      if (j) await refreshJob(c, j);
    },
  },
});

// ---------------- manifest / container activity ----------------
hook('nvocc.manifest', {
  async afterWrite(c, id) {
    await c.query(`update nvocc_manifest m set voyage_number = (select name from freight_voyage where id = m.voyage_id),
      shipment_type_code = (select code from shipment_type where id = m.shipment_type_id) where id = $1`, [id]);
  },
});
hook('container.activity', {
  async afterWrite(c, id) {
    await c.query(`update container_activity a set
      status = (select status from container_activity_type where id = a.activity_id),
      voyage_number = (select name from freight_voyage where id = a.voyage_id),
      hbl_number = (select hbl_number from nvocc_service_job where id = a.nvocc_service_job_id),
      activity_mode = coalesce((select direction from nvocc_service_job where id = a.nvocc_service_job_id),
        case when upper((select code from shipment_type where id = a.shipment_type_id)) like 'I%' then 'import' when a.shipment_type_id is not null or a.pre_booking_id is not null then 'export' end),
      shipper_id = coalesce((select jp.partner_id from nvocc_job_partner jp join res_partner_type t on t.id = jp.partner_type_id
        where jp.nvocc_service_job_id = a.nvocc_service_job_id and upper(t.code) = 'SHIPPER' limit 1), (select customer_id from nvocc_service_job where id = a.nvocc_service_job_id))
      where a.id = $1`, [id]);
  },
  async beforeWrite(c, v, id) {
    if (id && (await get(c, 'container.activity', id)).state === 'lock' && !('state' in v)) throw new UserError('This activity is locked');
  },
});

// ---------------- accounting extras ----------------
export async function refreshPartner(c: Db, pid: number | null) {
  if (!pid) return;
  await c.query(`update res_partner p set
    credit = coalesce((select sum(l.amount_residual) from account_move_line l join account_account a on a.id = l.account_id where l.partner_id = p.id and a.account_type = 'asset_receivable' and l.parent_state = 'posted'), 0),
    total_invoiced = coalesce((select sum(amount_total_signed) from account_move where partner_id = p.id and state = 'posted' and move_type in ('out_invoice','out_refund')), 0),
    total_billed = coalesce(-(select sum(amount_total_signed) from account_move where partner_id = p.id and state = 'posted' and move_type in ('in_invoice','in_refund')), 0),
    deposit_amount = coalesce((select sum(refundable_amount) from security_deposit where partner_id = p.id and deposit_type = 'receive' and state in ('posted','adjusted')), 0)
    where p.id = $1`, [pid]);
}
hook('account.move', {
  async defaults(c, v, ctx) {
    if (['out_invoice', 'out_refund'].includes(v.move_type) && !v.narration) {
      const co = await one(c, `select use_invoice_terms, invoice_terms from res_company where id = $1`, [ctx.company_id]);
      if (co?.use_invoice_terms && co.invoice_terms) v.narration = co.invoice_terms;
    }
  },
  async afterWrite(c, id) {
    const m = await get(c, 'account.move', id);
    await refreshPartner(c, m.partner_id);
    await c.query(`update account_move m set partner_credit = (select credit from res_partner where id = m.partner_id),
      partner_credit_limit = (select amount_credit_limit from res_partner where id = m.partner_id),
      invoice_total = case when move_type = 'out_invoice' then amount_total end, credit_total = case when move_type = 'out_refund' then amount_total end,
      bill_total = case when move_type = 'in_invoice' then amount_total end, debit_total = case when move_type = 'in_refund' then amount_total end,
      total_adjusted_amount = coalesce((select sum(adjusted_amount) from detention_adjustment_line where move_id = m.id), 0),
      total_remaining_balance = coalesce((select sum(remaining_balance) from detention_adjustment_line where move_id = m.id), 0),
      total_sd_adjusted_amount = coalesce((select sum(adjustment_amount) from security_deposit_adjustment where move_id = m.id), 0)
      where id = $1`, [id]);
  },
  actions: {
    async action_post(c, id, ctx) {
      const m = await get(c, 'account.move', id);
      if (m.move_type === 'out_invoice' && m.partner_id) {
        const co = (await one(c, `select account_credit_limit, account_default_credit_limit, credit_limit_type from res_company where id = $1`, [m.company_id ?? ctx.company_id]))!;
        const p = (await one(c, `select amount_credit_limit from res_partner where id = $1`, [m.partner_id]))!;
        const limit = Number(p.amount_credit_limit || co.account_default_credit_limit || 0);
        if (co.account_credit_limit && limit > 0) {
          await refreshPartner(c, m.partner_id);
          const credit = Number((await one(c, `select credit from res_partner where id = $1`, [m.partner_id]))!.credit);
          const after = credit + Number(m.amount_total) * (Number(m.currency_exchange_rate) || 1);
          if (after > limit + 0.005) {
            const msg = `Credit limit ${limit.toFixed(2)} exceeded: receivable would be ${after.toFixed(2)}`;
            if (co.credit_limit_type === 'block') throw new UserError(msg);
            await log(c, 'account.move', id, `⚠ ${msg}`, ctx);
          }
        }
      }
      await postMove(c, id, ctx);
      await hooks['account.move'].afterWrite!(c, id, ctx);
    },
    async action_set_checked(c, id) { await c.query(`update account_move set to_check = false where id = $1`, [id]); },
  },
});
hook('account.payment', {
  async afterWrite(c, id) {
    await c.query(`update account_payment p set invoice_bill_number = (select string_agg(m.name, ', ' order by m.id) from rel_account_payment_invoice_ids r join account_move m on m.id = r.b where r.a = p.id) where id = $1`, [id]);
  },
  actions: {
    async action_mark_sent(c, id) { await c.query(`update account_payment set is_move_sent = true where id = $1`, [id]); },
    async action_unmark_sent(c, id) { await c.query(`update account_payment set is_move_sent = false where id = $1`, [id]); },
  },
});

// ---------------- security deposit: confirm → transfer → adjust → refund (refund needs an approved requisition) ----------------
async function sdAccount(c: Db, d: any, ctx: Ctx) {
  const co = (await one(c, `select security_deposit_account_id r, security_deposit_in_hand_account_id p from res_company where id = $1`, [d.company_id ?? ctx.company_id]))!;
  const acc = d.deposit_type === 'receive' ? co.r : co.p;
  if (!acc) throw new UserError('Configure the Security Deposit accounts in Settings');
  return acc as number;
}
async function entry(c: Db, ctx: Ctx, d: any, journal: number, ref: string, dr: number, cr: number, amount: number) {
  const id = await write(c, 'account.move', null, { move_type: 'entry', journal_id: journal, partner_id: d.partner_id, ref, deposit_move_id: d.id, nvocc_service_job_id: d.service_job_id,
    line_ids: [{ account_id: dr, debit: round2(amount), credit: 0, name: ref, partner_id: d.partner_id }, { account_id: cr, debit: 0, credit: round2(amount), name: ref, partner_id: d.partner_id }] }, ctx);
  await postMove(c, id, ctx);
  return id;
}
async function sdRefresh(c: Db, id: number) {
  await c.query(`update security_deposit set refundable_amount = coalesce(posted_amount,0) - coalesce(adjusted_amount,0) - coalesce(refunded_amount,0),
    job_bl_number = (select hbl_number from nvocc_service_job where id = service_job_id) where id = $1`, [id]);
  await c.query(`update security_deposit set is_refunded_posted = coalesce(refunded_amount,0) > 0 and refundable_amount < 0.005 where id = $1`, [id]);
  const d = await get(c, 'security.deposit', id);
  if (d.service_job_id) await refreshJob(c, d.service_job_id);
  await refreshPartner(c, d.partner_id);
}
hook('security.deposit', {
  async afterWrite(c, id) { await sdRefresh(c, id); },
  actions: {
    async action_confirm(c, id, ctx) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['draft']);
      const bank = (await get(c, 'account.journal', d.journal_id)).default_account_id;
      if (!bank) throw new UserError('Deposit journal has no default account');
      const sd = await sdAccount(c, d, ctx), receive = d.deposit_type === 'receive';
      const mv = await entry(c, ctx, d, d.journal_id, `${d.name} deposit`, receive ? bank : sd, receive ? sd : bank, Number(d.deposit_amount));
      await c.query(`update security_deposit set posted_amount = deposit_amount, posted_date = current_date where id = $1`, [id]);
      await c.query(`insert into received_payment_details (security_deposit_id, received_journal_id, amount, payment_status, transferred_move_id) values ($1,$2,$3,'received',$4)`, [id, d.journal_id, d.deposit_amount, mv]);
      await setState(c, 'security.deposit', id, 'posted', ctx);
      await sdRefresh(c, id);
    },
    async action_transfer(c, id, ctx, p) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['posted', 'adjusted']);
      if (d.is_transferred) throw new UserError('Already transferred');
      const dest = Number(p?.destination_journal_id);
      if (!dest) throw new UserError('Choose the bank journal');
      const from = (await get(c, 'account.journal', d.journal_id)).default_account_id, to = (await get(c, 'account.journal', dest)).default_account_id;
      const mv = await entry(c, ctx, d, dest, `${d.name} transfer to bank`, to, from, Number(d.refundable_amount));
      await c.query(`insert into account_internal_transfer (security_deposit_id, journal_id, destination_journal_id, deposit_date, company_id) values ($1,$2,$3,current_date,$4)`, [id, d.journal_id, dest, d.company_id]);
      await c.query(`update received_payment_details set payment_status = 'transferred', transferred_move_id = $1 where security_deposit_id = $2`, [mv, id]);
      await c.query(`update security_deposit set is_transferred = true, deposit_in_bank_date = current_date, journal_id = $1 where id = $2`, [dest, id]);
      await log(c, 'security.deposit', id, 'Transferred to bank', ctx);
    },
    async action_refund(c, id, ctx, p) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['posted', 'adjusted']);
      if (d.service_job_id && !(await one(c, `select 1 from security_deposit_refund_requisition where nvocc_service_job_id = $1 and state = 'approve'`, [d.service_job_id])))
        throw new UserError('An approved SD Refund Requisition is required for this job before refunding');
      const amt = Number(p?.amount) || Number(d.refundable_amount);
      if (!(amt > 0) || amt > Number(d.refundable_amount) + 0.005) throw new UserError(`Refund must be between 0 and ${d.refundable_amount}`);
      const bank = (await get(c, 'account.journal', d.journal_id)).default_account_id, sd = await sdAccount(c, d, ctx), receive = d.deposit_type === 'receive';
      const mv = await entry(c, ctx, d, d.journal_id, `${d.name} refund`, receive ? sd : bank, receive ? bank : sd, amt);
      await c.query(`insert into refunded_payment_details (security_deposit_id, refunded_journal_id, amount, pay_to, refund_move_id, refunded_cheque_number, refunded_cheque_date) values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, d.journal_id, amt, p?.pay_to ?? null, mv, p?.cheque_no ?? null, p?.cheque_date ?? null]);
      await c.query(`update security_deposit set refunded_amount = coalesce(refunded_amount,0) + $1, refund_date = current_date where id = $2`, [amt, id]);
      await c.query(`insert into rel_security_deposit_refunded_move_ids (a, b) values ($1, $2) on conflict do nothing`, [id, mv]);
      await sdRefresh(c, id);
      if (Number((await get(c, 'security.deposit', id)).refundable_amount) < 0.005) await setState(c, 'security.deposit', id, 'refunded', ctx);
    },
    async action_adjust(c, id, ctx, p) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['posted', 'adjusted']);
      if (d.deposit_type !== 'receive') throw new UserError('Only received deposits can be adjusted against invoices');
      const inv = await get(c, 'account.move', Number(p?.invoice_id));
      if (inv.state !== 'posted' || inv.partner_id !== d.partner_id) throw new UserError('Pick a posted invoice of the same customer');
      const amt = round2(Math.min(Number(p?.amount) || Infinity, Number(d.refundable_amount), Number(inv.amount_residual) * (Number(inv.currency_exchange_rate) || 1)));
      if (!(amt > 0)) throw new UserError('Nothing to adjust');
      const recv = (await one(c, `select l.account_id from account_move_line l join account_account a on a.id = l.account_id where l.move_id = $1 and a.account_type = 'asset_receivable' limit 1`, [inv.id]))!.account_id;
      const mv = await entry(c, ctx, d, d.journal_id, `${d.name} adjusted with ${inv.name}`, await sdAccount(c, d, ctx), recv, amt);
      await reconcileMoves(c, mv, inv.id);
      await c.query(`insert into security_deposit_adjustment (move_id, security_deposit_id, adjusted_move_id, adjustment_amount) values ($1,$2,$3,$4)`, [inv.id, id, mv, amt]);
      await c.query(`insert into rel_account_move_deposit_adjusted_move_ids (a, b) values ($1, $2) on conflict do nothing`, [inv.id, mv]);
      await c.query(`update security_deposit set adjusted_amount = coalesce(adjusted_amount,0) + $1 where id = $2`, [amt, id]);
      await hooks['account.move'].afterWrite!(c, inv.id, ctx);
      await setState(c, 'security.deposit', id, 'adjusted', ctx);
      await sdRefresh(c, id);
    },
  },
});

// ---------------- Document Validation setting: max upload size ----------------
for (const [model, field] of [['ir.attachment', 'datas'], ['nvocc.service.job.document', 'document_file'], ['maintenance.request.checklist.result', 'inspection_file']] as const) {
  hook(model, {
    async beforeWrite(c, v, _id, ctx) {
      const data = v[field];
      if (typeof data !== 'string' || !data) return;
      const mb = Number((await one(c, `select doc_file_size from res_company where id = $1`, [ctx.company_id]))?.doc_file_size ?? 0);
      const size = Math.floor(data.length * 3 / 4) / (1024 * 1024);
      if (mb > 0 && size > mb) throw new UserError(`File is ${size.toFixed(1)} MB; the maximum allowed is ${mb} MB (Settings › Freight › Document Validation)`);
    },
  });
}

// ---------------- activities ----------------
hook('mail.activity', {
  async defaults(c, v) {
    if (v.activity_type_id && !v.summary) v.summary = (await one(c, `select summary from mail_activity_type where id = $1`, [Number(v.activity_type_id?.[0] ?? v.activity_type_id)]))?.summary ?? null;
  },
  async afterWrite(c, id) {
    const a = await get(c, 'mail.activity', id);
    const { models } = await import('../meta.ts');
    const mo = models[a.res_model];
    if (mo && !a.res_name) {
      const { nameExpr } = await import('../orm.ts');
      const r = await one(c, `select ${nameExpr(mo, 'x')} n from "${mo.table}" x where x.id = $1`, [a.res_id]);
      await c.query(`update mail_activity set res_name = $1 where id = $2`, [r?.n ?? `${a.res_model} #${a.res_id}`, id]);
    }
  },
  actions: {
    async action_done(c, id, ctx, p) {
      const a = await get(c, 'mail.activity', id);
      await c.query(`update mail_activity set done = true where id = $1`, [id]);
      await log(c, a.res_model, a.res_id, `Activity done: ${a.summary ?? ''}${p?.feedback ? ` — ${p.feedback}` : ''}`, ctx);
    },
  },
});

// ---------------- roles (same names/categories as the source app's user form) ----------------
const OPS = ['nvocc.', 'container.', 'auto.assign', 'booking.', 'freight.schedule', 'charges.', 'slab.line', 'edi.', 'detention.'];
const MASTERS = ['freight.', 'transport.', 'shipment.', 'cargo.', 'consolidation.', 'container.', 'haz.', 'package.', 'harmonized.', 'res.partner', 'res.country', 'res.city', 'res.currency', 'uom.', 'product.', 'account.incoterms', 'job.stage', 'change.reason', 'charge.type', 'res.bank', 'sale.team', 'mail.', 'ir.attachment', 'ir.filters'];
const ACC = ['account.', 'pdc.', 'security.', 'invoice.terms', 'payment.acquirer', 'received.', 'refunded.', 'res.partner.bank'];
const MNR = ['maintenance.'];
type Role = { name: string; category: string; full?: string[]; read?: string[] };
export const ROLES: Role[] = [
  { name: 'User: Own Documents Only', category: 'Sales', full: ['nvocc.pre.booking', 'nvocc.job.partner'], read: MASTERS },
  { name: 'User: All Documents', category: 'Sales', full: ['nvocc.pre.booking', 'nvocc.job.partner', 'res.partner'], read: MASTERS },
  { name: 'Administrator', category: 'Sales', full: ['nvocc.pre.booking', 'nvocc.job.partner', 'res.partner', 'sale.team', 'charges.'], read: MASTERS },
  { name: 'Auditor', category: 'Invoicing', read: [...ACC, ...MASTERS, 'nvocc.'] },
  { name: 'Billing', category: 'Invoicing', full: ['account.move', 'account.invoice.line', 'account.move.line', 'account.payment', 'pdc.', 'mail.'], read: [...ACC, ...MASTERS, 'nvocc.'] },
  { name: 'Billing Administrator', category: 'Invoicing', full: [...ACC, 'mail.'], read: [...MASTERS, 'nvocc.'] },
  { name: 'Associate', category: 'Operations', full: [...OPS, 'mail.'], read: MASTERS },
  { name: 'Operation Manager', category: 'Operations', full: [...OPS, 'security.deposit', 'mail.'], read: [...MASTERS, 'account.move'] },
  { name: 'Administrator', category: 'Operations', full: [...OPS, ...MASTERS], read: ['account.'] },
  { name: 'Export User', category: 'Service Job Export', full: ['nvocc.service.job', 'nvocc.shipment.', 'nvocc.revenue.', 'nvocc.cost.', 'container.activity'], read: MASTERS },
  { name: 'Export Manager', category: 'Service Job Export', full: [...OPS], read: MASTERS },
  { name: 'Export Admin', category: 'Service Job Export', full: [...OPS, ...MASTERS] },
  { name: 'Import User', category: 'Service Job Import', full: ['nvocc.service.job', 'nvocc.shipment.', 'nvocc.revenue.', 'nvocc.cost.', 'nvocc.detention.', 'container.activity'], read: MASTERS },
  { name: 'Import Manager', category: 'Service Job Import', full: [...OPS, 'security.deposit.refund.requisition'], read: MASTERS },
  { name: 'Import Admin', category: 'Service Job Import', full: [...OPS, ...MASTERS, 'security.deposit.refund.requisition'] },
  { name: 'User', category: 'Repair', full: ['maintenance.repair.'], read: [...MASTERS, 'maintenance.'] },
  { name: 'Super Admin', category: 'Repair', full: ['maintenance.repair.', 'maintenance.'], read: MASTERS },
  { name: 'User', category: 'Maintenance & Repair', full: MNR, read: MASTERS },
  { name: 'Super Admin', category: 'Maintenance & Repair', full: [...MNR, 'container.registry'], read: MASTERS },
  { name: 'Access Rights', category: 'Administration', full: ['res.users', 'res.groups', 'model.access.config', 'res.user.role'] },
  { name: 'Settings', category: 'Administration', full: ['res.users', 'res.groups', 'model.access.config', 'res.user.role', 'res.company', 'ir.sequence', 'mail.server', 'mail.template'] },
  { name: 'Allow D/O Generate', category: 'Permissions' }, { name: 'Consolidate User', category: 'Permissions', full: ['nvocc.master.service.job'] },
  { name: 'Freight Approver Team', category: 'Permissions' }, { name: 'Freight Manifest Job Report Export Admin', category: 'Permissions', full: ['nvocc.manifest'] },
  { name: 'GL Account User', category: 'Permissions', full: ['account.account'] }, { name: 'Manage Documents', category: 'Permissions', full: ['nvocc.service.job.document', 'freight.document.type', 'docx.template', 'ir.attachment'] },
  { name: 'Manage Pricing', category: 'Permissions', full: ['charges.', 'slab.line', 'product.product'] }, { name: 'System Data Manager', category: 'Permissions', full: MASTERS },
];

hook('res.groups', {
  async afterWrite(c, id) { await c.query(`update res_groups set full_name = concat_ws(' / ', nullif(category, ''), name) where id = $1`, [id]); },
});

/** Non-admins need the named permission group for gated actions (e.g. D/O generation, booking approval). */
export async function requireGroup(c: Db, ctx: Ctx, name: string) {
  if (ctx.admin || !ctx.uid) return;
  const ok = await one(c, `select 1 from rel_res_users_groups_id r join res_groups g on g.id = r.b where r.a = $1 and g.name = $2`, [ctx.uid, name]);
  if (!ok) throw Object.assign(new UserError(`You need the "${name}" permission for this action`), { status: 403 });
}
for (const [model, actions, group] of [['nvocc.service.job', ['action_generate_do'], 'Allow D/O Generate'], ['nvocc.pre.booking', ['action_approve', 'action_reject'], 'Freight Approver Team']] as const) {
  for (const a of actions) {
    const inner = hooks[model].actions![a];
    hook(model, { actions: { [a]: async (c, id, ctx, p) => { await requireGroup(c, ctx, group); return inner(c, id, ctx, p); } } });
  }
}

/** Base data added after the first seed (idempotent; runs at startup). */
export async function ensureData(c: Db) {
  if (!(await one(c, `select 1 from res_company limit 1`))) return;
  const { models } = await import('../meta.ts');
  for (const r of ROLES) {
    if (await one(c, `select 1 from res_groups where name = $1 and category = $2`, [r.name, r.category])) continue;
    const gid = (await one(c, `insert into res_groups (name, category) values ($1, $2) returning id`, [r.name, r.category]))!.id;
    const match = (ps: string[] = []) => Object.keys(models).filter((m) => ps.some((p) => m === p || m.startsWith(p)));
    const full = new Set(match(r.full)), read = match(r.read).filter((m) => !full.has(m));
    for (const m of full) await c.query(`insert into model_access_config (group_id, model, perm_read, perm_write, perm_create, perm_unlink, active) values ($1,$2,true,true,true,true,true)`, [gid, m]);
    for (const m of read) await c.query(`insert into model_access_config (group_id, model, perm_read, perm_write, perm_create, perm_unlink, active) values ($1,$2,true,false,false,false,true)`, [gid, m]);
  }
  await c.query(`update res_groups set full_name = concat_ws(' / ', nullif(category, ''), name) where full_name is null`);
  // new company settings columns start empty on existing databases: apply their defaults
  for (const f of Object.values(models['res.company'].fields)) {
    if (f.default !== undefined && !['o2m', 'm2m'].includes(f.type)) await c.query(`update res_company set "${f.name}" = $1 where "${f.name}" is null`, [f.default]);
  }
  if (!(await one(c, `select 1 from mail_activity_type limit 1`))) {
    for (const [i, name] of ['Email', 'Call', 'Meeting', 'To Do', 'Upload Document'].entries()) await c.query(`insert into mail_activity_type (name, summary, sequence, active) values ($1, $1, $2, true)`, [name, i]);
  }
  for (const j of await all(c, `select id, name from account_journal where type in ('bank','cash') and not exists (select 1 from account_payment_method_line m where m.journal_id = account_journal.id)`)) {
    await c.query(`insert into account_payment_method_line (name, journal_id, payment_type, allow_cheque_pay_no) values ('Manual', $1, 'inbound', true), ('Manual', $1, 'outbound', true), ('Cheque', $1, 'outbound', true)`, [j.id]);
  }
  void ADMIN;
}
