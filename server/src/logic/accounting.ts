import { hook, nextSeq, write, log, type Ctx } from '../orm.ts';
import type { Db } from '../db.ts';
import { get, setState, requireState, round2, today, addDays, one, all, UserError } from './util.ts';
import { recomputeChargesOfMove } from './operations.ts';

const PARTNER_TYPES = `('asset_receivable','liability_payable')`;
const OUT_TYPES = ['out_invoice', 'out_refund', 'out_receipt'];
const signed = (t: string) => (['out_invoice', 'out_receipt', 'in_refund', 'entry'].includes(t) ? 1 : -1);
const REVERSE: Record<string, string> = { out_invoice: 'out_refund', out_refund: 'out_invoice', in_invoice: 'in_refund', in_refund: 'in_invoice', entry: 'entry', out_receipt: 'out_refund', in_receipt: 'in_refund' };

/** company units per 1 unit of currency on date (1 for company currency) */
export async function rateOf(c: Db, currencyId: number | null, companyId: number, date: string) {
  const co = await one(c, `select currency_id from res_company where id = $1`, [companyId]);
  if (!currencyId || currencyId === co?.currency_id) return 1;
  return Number((await one(c, `select rate from res_currency_rate where currency_id = $1 and name <= $2 order by name desc limit 1`, [currencyId, date]))?.rate ?? 1);
}

async function lineTaxes(c: Db, line: any) {
  const taxes = await all(c, `select t.* from account_tax t join rel_account_invoice_line_tax_ids r on r.b = t.id where r.a = $1 order by t.sequence, t.id`, [line.id]);
  let sub = Number(line.quantity ?? 0) * Number(line.price_unit ?? 0) * (1 - Number(line.discount ?? 0) / 100);
  for (const t of taxes) if (t.price_include && t.amount_type === 'percent') sub = sub / (1 + Number(t.amount) / 100);
  sub = round2(sub);
  const amounts = taxes.map((t) => ({ tax: t, amount: round2(t.amount_type === 'percent' ? sub * Number(t.amount) / 100 : Number(t.amount) * Number(line.quantity ?? 0)) }));
  return { subtotal: sub, taxes: amounts, total: round2(sub + amounts.reduce((s, a) => s + a.amount, 0)) };
}

export async function recomputeMove(c: Db, id: number) {
  const m = await get(c, 'account.move', id);
  if (m.move_type !== 'entry') {
    let untaxed = 0, tax = 0;
    for (const l of await all(c, `select * from account_invoice_line where move_id = $1`, [id])) {
      const r = await lineTaxes(c, l);
      await c.query(`update account_invoice_line set price_subtotal = $1, price_total = $2 where id = $3`, [r.subtotal, r.total, l.id]);
      untaxed += r.subtotal; tax += r.total - r.subtotal;
    }
    await c.query(`update account_move set amount_untaxed = $1, amount_tax = $2, amount_total = $3 where id = $4`, [round2(untaxed), round2(tax), round2(untaxed + tax), id]);
  } else {
    await c.query(`update account_move set amount_untaxed = s.d, amount_tax = 0, amount_total = s.d from (select coalesce(sum(debit),0) d from account_move_line where move_id = $1) s where id = $1`, [id]);
  }
  await c.query(`update account_move_line l set balance = coalesce(debit,0) - coalesce(credit,0), date = m.date, journal_id = m.journal_id, parent_state = m.state,
    currency_id = coalesce(l.currency_id, m.currency_id) from account_move m where m.id = l.move_id and l.move_id = $1`, [id]);
  const rate = Number(m.currency_exchange_rate) || 1;
  await c.query(`update account_move m set
    amount_total_signed = round(coalesce(amount_total,0) * $2 * $3, 2),
    amount_residual = case when m.state = 'posted' then round(coalesce((select sum(abs(l.amount_residual)) from account_move_line l join account_account a on a.id = l.account_id
      where l.move_id = m.id and a.account_type in ${PARTNER_TYPES}), 0) / $2, 2) else coalesce(amount_total, 0) end
    where id = $1`, [id, rate, signed(m.move_type)]);
  await c.query(`update account_move set payment_state = case when state <> 'posted' or move_type = 'entry' then 'not_paid'
    when coalesce(amount_residual,0) < 0.005 and coalesce(amount_total,0) > 0 then case when exists (select 1 from account_move r where r.reversed_entry_id = account_move.id and r.state = 'posted') then 'reversed' else 'paid' end
    when amount_residual < amount_total then 'partial' else 'not_paid' end where id = $1`, [id]);
}

hook('account.move', {
  async defaults(c, v, ctx) {
    const type = v.move_type ?? 'entry';
    if (!v.journal_id) {
      const jt = OUT_TYPES.includes(type) ? 'sale' : type === 'entry' ? 'general' : 'purchase';
      v.journal_id = (await one(c, `select id from account_journal where type = $1 and active is not false and (company_id = $2 or company_id is null) order by sequence, id limit 1`, [jt, ctx.company_id]))?.id;
    }
  },
  async beforeWrite(c, v, id) {
    if (id) { const m = await get(c, 'account.move', id); if (m.state === 'posted' && ('invoice_line_ids' in v || 'line_ids' in v || 'partner_id' in v)) throw new UserError('Reset the entry to draft before editing it'); }
  },
  async afterWrite(c, id) { await recomputeMove(c, id); },
  async beforeDelete(c, id) { const m = await get(c, 'account.move', id); if (m.state === 'posted') throw new UserError('Cannot delete a posted entry; reset it to draft first'); },
  actions: {
    action_post: (c, id, ctx) => postMove(c, id, ctx),
    async action_draft(c, id, ctx) {
      const m = await get(c, 'account.move', id); requireState(m, ['posted', 'cancel']);
      const lock = (await one(c, `select fiscalyear_lock_date d from res_company where id = $1`, [m.company_id ?? ctx.company_id]))?.d;
      if (lock && m.date <= lock) throw new UserError(`Entries on or before the lock date ${lock} cannot be modified`);
      await unreconcileMove(c, id);
      if (m.move_type !== 'entry') await c.query(`delete from account_move_line where move_id = $1`, [id]);
      else await c.query(`update account_move_line set amount_residual = null, reconciled = false where move_id = $1`, [id]);
      await setState(c, 'account.move', id, 'draft', ctx);
      await recomputeMove(c, id);
      await recomputeChargesOfMove(c, id);
    },
    async action_cancel(c, id, ctx) { requireState(await get(c, 'account.move', id), ['draft']); await setState(c, 'account.move', id, 'cancel', ctx); await recomputeMove(c, id); },
    async action_reverse(c, id, ctx) {
      const m = await get(c, 'account.move', id); requireState(m, ['posted']);
      const inv = await all(c, `select * from account_invoice_line where move_id = $1 order by sequence, id`, [id]);
      const lines = m.move_type === 'entry' ? await all(c, `select * from account_move_line where move_id = $1`, [id]) : [];
      const taxesOf = async (lid: number) => (await all(c, `select b from rel_account_invoice_line_tax_ids where a = $1`, [lid])).map((r) => r.b);
      const newId = await write(c, 'account.move', null, {
        move_type: REVERSE[m.move_type], partner_id: m.partner_id, journal_id: m.journal_id, currency_id: m.currency_id, currency_exchange_rate: m.currency_exchange_rate,
        ref: `Reversal of: ${m.name}`, reversed_entry_id: id, nvocc_service_job_id: m.nvocc_service_job_id, vessel_id: m.vessel_id, voyage_id: m.voyage_id, principal_id: m.principal_id,
        invoice_date: today(), date: today(),
        invoice_line_ids: await Promise.all(inv.map(async (l) => ({ product_id: l.product_id, name: l.name, account_id: l.account_id, quantity: l.quantity, price_unit: l.price_unit, discount: l.discount,
          tax_ids: await taxesOf(l.id), nvocc_service_job_id: l.nvocc_service_job_id, container_registry_id: l.container_registry_id, nvocc_revenue_charge_id: l.nvocc_revenue_charge_id,
          nvocc_cost_charge_id: l.nvocc_cost_charge_id, nvocc_principal_charge_id: l.nvocc_principal_charge_id, nvocc_detention_charge_id: l.nvocc_detention_charge_id }))),
        line_ids: lines.map((l) => ({ account_id: l.account_id, partner_id: l.partner_id, name: l.name, debit: l.credit, credit: l.debit, nvocc_service_job_id: l.nvocc_service_job_id })),
      }, ctx);
      if (m.move_type === 'entry') await postMove(c, newId, ctx);
      return { move_id: newId };
    },
    async action_register_payment(c, id, ctx, p) {
      const m = await get(c, 'account.move', id); requireState(m, ['posted']);
      if (m.move_type === 'entry') throw new UserError('Payments apply to invoices and bills');
      if (Number(m.amount_residual) <= 0) throw new UserError('Nothing left to pay');
      const journal = Number(p?.journal_id) || (await one(c, `select id from account_journal where type in ('bank','cash') and active is not false order by type, sequence, id limit 1`))?.id;
      if (!journal) throw new UserError('Create a bank or cash journal first');
      const out = OUT_TYPES.includes(m.move_type), refund = m.move_type.endsWith('refund');
      const payId = await write(c, 'account.payment', null, {
        payment_type: out !== refund ? 'inbound' : 'outbound', partner_type: out ? 'customer' : 'supplier', partner_id: m.partner_id,
        amount: Number(p?.amount) || Number(m.amount_residual), currency_id: m.currency_id, currency_rate: Number(p?.currency_rate) || Number(m.currency_exchange_rate) || 1,
        date: p?.date || today(), journal_id: journal,
        ref: p?.ref || m.name, invoice_ids: [id], cheque_no: p?.cheque_no ?? null, withholding_tax_id: p?.withholding_tax_id ?? null,
      }, ctx);
      await postPayment(c, payId, ctx);
      return { payment_id: payId };
    },
  },
});

hook('account.move.line', {
  actions: {
    /** manual reconciliation: params { other_id } */
    async action_reconcile_with(c, id, _ctx, p) {
      const other = Number(p?.other_id);
      if (!other) throw new UserError('Pick the line to reconcile with');
      await reconcileLines(c, id, other);
    },
  },
  async afterWrite(c, id) {
    await c.query(`update account_move_line l set balance = coalesce(debit,0) - coalesce(credit,0), date = m.date, journal_id = m.journal_id, parent_state = m.state
      from account_move m where m.id = l.move_id and l.id = $1`, [id]);
  },
});

async function insertLine(c: Db, m: any, l: any) {
  const bal = round2((l.debit ?? 0) - (l.credit ?? 0));
  await c.query(`insert into account_move_line (move_id, account_id, partner_id, name, debit, credit, balance, amount_currency, currency_id, date, journal_id, parent_state,
    date_maturity, amount_residual, reconciled, tax_line_id, nvocc_service_job_id, product_id, quantity, create_uid, write_uid)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'posted',$12,$13,false,$14,$15,$16,$17,$18,$18)`,
    [m.id, l.account_id, l.partner_id ?? m.partner_id, l.name, round2(l.debit ?? 0), round2(l.credit ?? 0), bal, l.amount_currency ?? bal, m.currency_id, m.date, m.journal_id,
      m.invoice_date_due ?? m.date, l.partnerLine ? bal : null, l.tax_line_id ?? null, l.nvocc_service_job_id ?? m.nvocc_service_job_id, l.product_id ?? null, l.quantity ?? null, m.write_uid]);
}

export async function postMove(c: Db, id: number, ctx: Ctx) {
  let m = await get(c, 'account.move', id); requireState(m, ['draft']);
  if (!m.journal_id) throw new UserError('Journal is required');
  if (m.move_type !== 'entry' && !m.partner_id) throw new UserError('Customer/Vendor is required');
  const co = (await one(c, `select * from res_company where id = $1`, [m.company_id ?? ctx.company_id]))!;
  if (co.fiscalyear_lock_date && m.date <= co.fiscalyear_lock_date) {
    if (today() <= co.fiscalyear_lock_date) throw new UserError(`Accounting date is on or before the lock date ${co.fiscalyear_lock_date}`);
    await c.query(`update account_move set date = $2 where id = $1`, [id, today()]); m = await get(c, 'account.move', id);
  }
  const journal = await get(c, 'account.journal', m.journal_id);
  if (m.move_type !== 'entry') {
    const invDate = m.invoice_date ?? today();
    const days = m.invoice_payment_term_id ? Number((await one(c, `select days from account_payment_term where id = $1`, [m.invoice_payment_term_id]))?.days ?? 0) : 0;
    await c.query(`update account_move set invoice_date = $1, invoice_date_due = coalesce(invoice_date_due, $2::date), date = coalesce(date, $1::date), write_uid = $3 where id = $4`, [invDate, addDays(invDate, days), ctx.uid, id]);
    m = await get(c, 'account.move', id);
    await c.query(`delete from account_move_line where move_id = $1`, [id]);
    const out = OUT_TYPES.includes(m.move_type), refund = m.move_type.endsWith('refund');
    const sideCredit = out !== refund; // revenue on credit for invoices, debit for refunds; reversed for bills
    const rate = Number(m.currency_exchange_rate) || 1;
    const partner = (await one(c, `select * from res_partner where id = $1`, [m.partner_id]))!;
    const lines: any[] = [];
    const invLines = await all(c, `select l.*, p.property_account_income_id pin, p.property_account_expense_id pex, pc.property_account_income_categ_id cin, pc.property_account_expense_categ_id cex
      from account_invoice_line l left join product_product p on p.id = l.product_id left join product_category pc on pc.id = p.categ_id where l.move_id = $1 order by l.sequence, l.id`, [id]);
    if (!invLines.length) throw new UserError('Add at least one invoice line');
    for (const l of invLines) {
      const account = l.account_id ?? (out ? l.pin ?? l.cin : l.pex ?? l.cex) ?? journal.default_account_id;
      if (!account) throw new UserError(`No income/expense account for line "${l.name}" — set it on the line, product or journal`);
      if (!l.account_id) await c.query(`update account_invoice_line set account_id = $1 where id = $2`, [account, l.id]);
      const t = await lineTaxes(c, l);
      const amt = round2(t.subtotal * rate);
      lines.push({ account_id: account, name: l.name, [sideCredit ? 'credit' : 'debit']: amt, amount_currency: sideCredit ? -t.subtotal : t.subtotal, product_id: l.product_id, quantity: l.quantity, nvocc_service_job_id: l.nvocc_service_job_id });
      for (const tx of t.taxes) {
        if (!tx.amount) continue;
        const tacc = (refund ? tx.tax.refund_account_id : null) ?? tx.tax.account_id;
        if (!tacc) throw new UserError(`Tax "${tx.tax.name}" has no tax account`);
        lines.push({ account_id: tacc, name: tx.tax.name, [sideCredit ? 'credit' : 'debit']: round2(tx.amount * rate), amount_currency: sideCredit ? -tx.amount : tx.amount, tax_line_id: tx.tax.id });
      }
    }
    const partnerAcc = out ? partner.property_account_receivable_id ?? co.default_receivable_account_id : partner.property_account_payable_id ?? co.default_payable_account_id;
    if (!partnerAcc) throw new UserError(`No ${out ? 'receivable' : 'payable'} account on the partner or company settings`);
    const total = round2(lines.reduce((s, l) => s + (l.debit ?? 0) - (l.credit ?? 0), 0));
    lines.push({ account_id: partnerAcc, name: m.ref || m.payment_reference || '', debit: total < 0 ? -total : 0, credit: total > 0 ? total : 0, partnerLine: true, amount_currency: -total / rate });
    for (const l of lines) await insertLine(c, m, l);
  } else {
    const s = (await one(c, `select count(*)::int n, coalesce(sum(debit),0) d, coalesce(sum(credit),0) cr from account_move_line where move_id = $1`, [id]))!;
    if (!s.n) throw new UserError('Add journal items first');
    if (Math.abs(s.d - s.cr) > 0.009) throw new UserError(`Entry is not balanced: debit ${s.d.toFixed(2)} vs credit ${s.cr.toFixed(2)}`);
    await c.query(`update account_move_line l set amount_residual = case when a.account_type in ${PARTNER_TYPES} or a.reconcile then coalesce(l.debit,0) - coalesce(l.credit,0) end,
      reconciled = false, partner_id = coalesce(l.partner_id, $2) from account_account a where a.id = l.account_id and l.move_id = $1`, [id, m.partner_id]);
  }
  if (!m.name || m.name === '/') {
    const prefix = m.move_type.endsWith('refund') ? `R${journal.code}/{YYYY}/` : `${journal.code}/{YYYY}/`;
    await c.query(`update account_move set name = $1 where id = $2`, [await nextSeq(c, `move.${journal.code}${m.move_type.endsWith('refund') ? '.refund' : ''}`, prefix, 5, '', m.date), id]);
  }
  await c.query(`update account_move set state = 'posted', write_date = now(), write_uid = $1 where id = $2`, [ctx.uid, id]);
  await recomputeMove(c, id);
  if (m.reversed_entry_id) await reconcileMoves(c, id, m.reversed_entry_id);
  await recomputeChargesOfMove(c, id);
  if (m.move_type === 'out_invoice' && m.nvocc_service_job_id) {
    await c.query(`update nvocc_service_job set state = 'invoice_generated' where id = $1 and state in ('bl_generated','arrival_notice')`, [m.nvocc_service_job_id]);
  }
  await log(c, 'account.move', id, 'Posted', ctx);
}

/** Reconcile open receivable/payable lines of two moves against each other (oldest first). */
export async function reconcileMoves(c: Db, aMove: number, bMove: number) {
  const open = (mid: number) => all(c, `select l.id, l.amount_residual r from account_move_line l join account_account a on a.id = l.account_id
    where l.move_id = $1 and a.account_type in ${PARTNER_TYPES} and abs(coalesce(l.amount_residual,0)) > 0.005 order by l.date_maturity nulls last, l.id`, [mid]);
  for (const a of await open(aMove)) for (const b of await open(bMove)) await reconcileLines(c, a.id, b.id);
}

export async function reconcileLines(c: Db, aId: number, bId: number) {
  const [a, b] = await Promise.all([one(c, `select * from account_move_line where id = $1`, [aId]), one(c, `select * from account_move_line where id = $1`, [bId])]);
  if (!a || !b) return;
  if (a.account_id !== b.account_id) throw new UserError('Lines must be on the same account to reconcile');
  const [d, cr] = Number(a.amount_residual) > 0 ? [a, b] : [b, a];
  const amt = round2(Math.min(Number(d.amount_residual), -Number(cr.amount_residual)));
  if (!(amt > 0)) return;
  await c.query(`insert into account_partial_reconcile (debit_move_line_id, credit_move_line_id, amount) values ($1, $2, $3)`, [d.id, cr.id, amt]);
  await c.query(`update account_move_line set amount_residual = round((amount_residual - $2)::numeric, 2), reconciled = abs(amount_residual - $2) < 0.005 where id = $1`, [d.id, amt]);
  await c.query(`update account_move_line set amount_residual = round((amount_residual + $2)::numeric, 2), reconciled = abs(amount_residual + $2) < 0.005 where id = $1`, [cr.id, amt]);
  await recomputeMove(c, d.move_id); await recomputeMove(c, cr.move_id);
}

export async function unreconcileMove(c: Db, moveId: number) {
  const parts = await all(c, `select p.*, d.move_id dm, cr.move_id cm from account_partial_reconcile p join account_move_line d on d.id = p.debit_move_line_id
    join account_move_line cr on cr.id = p.credit_move_line_id where d.move_id = $1 or cr.move_id = $1`, [moveId]);
  for (const p of parts) {
    await c.query(`update account_move_line set amount_residual = amount_residual + $2, reconciled = false where id = $1`, [p.debit_move_line_id, p.amount]);
    await c.query(`update account_move_line set amount_residual = amount_residual - $2, reconciled = false where id = $1`, [p.credit_move_line_id, p.amount]);
    await c.query(`delete from account_partial_reconcile where id = $1`, [p.id]);
  }
  for (const mid of new Set(parts.flatMap((p) => [p.dm, p.cm]))) if (mid !== moveId) await recomputeMove(c, mid);
}

// ---------------- payments ----------------
export async function postPayment(c: Db, id: number, ctx: Ctx) {
  const p = await get(c, 'account.payment', id); requireState(p, ['draft']);
  if (!(Number(p.amount) > 0)) throw new UserError('Amount must be positive');
  const journal = await get(c, 'account.journal', p.journal_id);
  if (!['bank', 'cash'].includes(journal.type)) throw new UserError('Payment journal must be Bank or Cash');
  if (!journal.default_account_id) throw new UserError(`Journal ${journal.name} has no default account`);
  const co = (await one(c, `select * from res_company where id = $1`, [p.company_id ?? ctx.company_id]))!;
  let counter: number | null;
  if (p.is_internal_transfer) {
    if (!p.destination_journal_id) throw new UserError('Destination journal is required');
    counter = (await get(c, 'account.journal', p.destination_journal_id)).default_account_id;
  } else {
    const partner = p.partner_id ? await one(c, `select * from res_partner where id = $1`, [p.partner_id]) : null;
    counter = p.partner_type === 'customer' ? partner?.property_account_receivable_id ?? co.default_receivable_account_id : partner?.property_account_payable_id ?? co.default_payable_account_id;
  }
  if (!counter) throw new UserError('No receivable/payable account configured');
  // ponytail: no realized FX gain/loss line — payment uses its own rate (defaults to the invoice rate); add an exchange-difference entry if rates diverge in practice
  const rate = Number(p.currency_rate) || await rateOf(c, p.currency_id, p.company_id ?? ctx.company_id, p.date);
  const amt = round2(Number(p.amount) * rate);
  let wht = 0, whtAcc: number | null = null;
  if (p.withholding_tax_id) {
    const t = await get(c, 'account.tax', p.withholding_tax_id);
    wht = round2(t.amount_type === 'percent' ? amt * Number(t.amount) / 100 : Number(t.amount));
    whtAcc = t.account_id;
    if (!whtAcc) throw new UserError(`Withholding tax ${t.name} has no account`);
  }
  const inbound = p.payment_type === 'inbound';
  const memo = p.ref || 'Payment';
  const lines = inbound
    ? [{ account_id: journal.default_account_id, name: memo, debit: amt - wht, credit: 0 }, ...(wht ? [{ account_id: whtAcc, name: 'Withholding tax', debit: wht, credit: 0 }] : []), { account_id: counter, name: memo, debit: 0, credit: amt }]
    : [{ account_id: counter, name: memo, debit: amt, credit: 0 }, { account_id: journal.default_account_id, name: memo, debit: 0, credit: amt - wht }, ...(wht ? [{ account_id: whtAcc, name: 'Withholding tax', debit: 0, credit: wht }] : [])];
  const moveId = await write(c, 'account.move', null, {
    move_type: 'entry', journal_id: p.journal_id, partner_id: p.partner_id, date: p.date, ref: memo, currency_id: p.currency_id, currency_exchange_rate: rate,
    cheque_number: p.cheque_no, cheque_date: p.cheque_date, deposit_move_id: p.security_deposit_id,
    line_ids: lines.map((l) => ({ ...l, partner_id: p.partner_id })),
  }, ctx);
  await postMove(c, moveId, ctx);
  const name = (await one(c, `select name from account_move where id = $1`, [moveId]))!.name;
  await c.query(`update account_payment set state = 'posted', move_id = $1, name = $2, withholding_amount = $3 where id = $4`, [moveId, name, wht, id]);
  for (const inv of await all(c, `select b from rel_account_payment_invoice_ids where a = $1`, [id])) {
    await reconcileMoves(c, moveId, inv.b);
    const m = await get(c, 'account.move', inv.b);
    if (m.nvocc_service_job_id && m.move_type === 'out_invoice') {
      const due = Number((await one(c, `select coalesce(sum(amount_residual),0) d from account_move where nvocc_service_job_id = $1 and state = 'posted' and move_type = 'out_invoice'`, [m.nvocc_service_job_id]))!.d);
      if (due < 0.01) await c.query(`update nvocc_service_job set state = 'payment_received' where id = $1 and state in ('invoice_generated','arrival_notice','bl_generated')`, [m.nvocc_service_job_id]);
    }
  }
  if (p.cheque_no) await c.query(`update account_cheque_line set is_cheque_used = true, payment_id = $1, amount = $2, voucher_date = $3 where cheque_number = $4 and not coalesce(void, false)`, [id, p.amount, p.date, p.cheque_no]);
  await log(c, 'account.payment', id, `Posted ${name}`, ctx);
  return moveId;
}

hook('account.payment', {
  async defaults(c, v, ctx) {
    if (!v.journal_id) v.journal_id = (await one(c, `select id from account_journal where type in ('bank','cash') and active is not false and (company_id = $1 or company_id is null) order by type, sequence, id limit 1`, [ctx.company_id]))?.id;
  },
  async beforeWrite(c, v, id) { if (id && (await get(c, 'account.payment', id)).state === 'posted' && ('amount' in v || 'partner_id' in v || 'journal_id' in v)) throw new UserError('Reset the payment to draft before editing it'); },
  actions: {
    action_post: async (c, id, ctx) => { await postPayment(c, id, ctx); },
    async action_draft(c, id, ctx) {
      const p = await get(c, 'account.payment', id); requireState(p, ['posted', 'cancel']);
      if (p.move_id) { await unreconcileMove(c, p.move_id); await c.query(`delete from account_move where id = $1`, [p.move_id]); }
      await c.query(`update account_payment set move_id = null where id = $1`, [id]);
      await c.query(`update account_cheque_line set is_cheque_used = false, payment_id = null where payment_id = $1`, [id]);
      await setState(c, 'account.payment', id, 'draft', ctx);
    },
    async action_cancel(c, id, ctx) { requireState(await get(c, 'account.payment', id), ['draft']); await setState(c, 'account.payment', id, 'cancel', ctx); },
  },
});

// ---------------- bank statements ----------------
hook('account.bank.statement', {
  actions: {
    /** params: { csv: string, mapping_id?: number } — columns date, label, amount, partner, ref unless a mapping says otherwise */
    async action_import(c, id, ctx, p) {
      const csv = String(p?.csv ?? '');
      if (!csv.trim()) throw new UserError('Paste or upload CSV content');
      const map = p?.mapping_id ? await get(c, 'account.statement.import.sheet.mapping', Number(p.mapping_id)) : null;
      const sep = map?.delimiter === 'semicolon' ? ';' : map?.delimiter === 'tab' ? '\t' : ',';
      const rows = csv.split(/\r?\n/).filter((r) => r.trim()).map((r) => r.split(sep).map((x) => x.replace(/^"|"$/g, '').trim()));
      const header = map?.no_header ? null : rows.shift()!.map((h) => h.toLowerCase());
      const col = (name: string | null | undefined, fallback: number) => (header && name ? header.indexOf(name.toLowerCase()) : -1) >= 0 ? header!.indexOf(name!.toLowerCase()) : fallback;
      const iDate = col(map?.timestamp_column ?? 'date', 0), iLabel = col(map?.description_column ?? 'label', 1), iAmt = col(map?.amount_column ?? 'amount', 2);
      const iPartner = col(map?.partner_name_column ?? 'partner', 3), iRef = col(map?.reference_column ?? 'ref', 4);
      const dec = (s: string) => Number(map?.float_decimal_sep === 'comma' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''));
      let n = 0;
      for (const r of rows) {
        const amount = dec(r[iAmt] ?? '');
        if (!r[iDate] || Number.isNaN(amount)) continue;
        const partner = r[iPartner] ? (await one(c, `select id from res_partner where name ilike $1 limit 1`, [r[iPartner]]))?.id ?? null : null;
        await write(c, 'account.bank.statement.line', null, { statement_id: id, date: r[iDate], payment_ref: r[iLabel] || '/', amount, partner_id: partner, ref: r[iRef] ?? null }, ctx);
        n++;
      }
      return { imported: n };
    },
  },
});
hook('account.bank.statement.line', {
  actions: {
    /** Book the line as a payment and reconcile with given invoices: params { invoice_ids?: number[], partner_type?: 'customer'|'supplier' } */
    async action_reconcile(c, id, ctx, p) {
      const l = await get(c, 'account.bank.statement.line', id);
      if (l.is_reconciled) throw new UserError('Already reconciled');
      const st = await get(c, 'account.bank.statement', l.statement_id);
      const payId = await write(c, 'account.payment', null, {
        payment_type: l.amount >= 0 ? 'inbound' : 'outbound', partner_type: p?.partner_type ?? (l.amount >= 0 ? 'customer' : 'supplier'), partner_id: l.partner_id,
        amount: Math.abs(Number(l.amount)), date: l.date, journal_id: st.journal_id, ref: l.payment_ref, invoice_ids: (p?.invoice_ids ?? []).map(Number),
      }, ctx);
      await postPayment(c, payId, ctx);
      await c.query(`update account_bank_statement_line set is_reconciled = true, payment_id = $1 where id = $2`, [payId, id]);
      return { payment_id: payId };
    },
  },
});

// ---------------- PDC ----------------
hook('pdc.payment', {
  actions: {
    async action_deposit(c, id, ctx) { requireState(await get(c, 'pdc.payment', id), ['registered']); await setState(c, 'pdc.payment', id, 'deposited', ctx); },
    async action_return(c, id, ctx) { requireState(await get(c, 'pdc.payment', id), ['registered']); await setState(c, 'pdc.payment', id, 'returned', ctx); },
    async action_bounce(c, id, ctx) { requireState(await get(c, 'pdc.payment', id), ['deposited']); await setState(c, 'pdc.payment', id, 'bounced', ctx); },
    // ponytail: PDC books straight to bank on clearing; add interim PDC receivable/payable entries (company pdc_*_account_id) if auditors need them
    async action_done(c, id, ctx) {
      const d = await get(c, 'pdc.payment', id); requireState(d, ['deposited']);
      const invoices = (await all(c, `select b from rel_pdc_payment_move_ids where a = $1`, [id])).map((r) => r.b);
      const payId = await write(c, 'account.payment', null, {
        payment_type: d.payment_type, partner_type: d.payment_type === 'inbound' ? 'customer' : 'supplier', partner_id: d.partner_id, amount: d.amount,
        currency_id: d.currency_id, date: d.clearing_date ?? today(), journal_id: d.journal_id, ref: `PDC ${d.name}`, cheque_no: d.name, cheque_date: d.date,
        invoice_ids: invoices, pdc_payment_id: id,
      }, ctx);
      await postPayment(c, payId, ctx);
      await c.query(`update pdc_payment set payment_id = $1, clearing_date = coalesce(clearing_date, current_date) where id = $2`, [payId, id]);
      await setState(c, 'pdc.payment', id, 'done', ctx);
    },
  },
});

hook('account.cheque.book', {
  actions: {
    async action_confirm(c, id, ctx) {
      const b = await get(c, 'account.cheque.book', id); requireState(b, ['draft']);
      const s = Number(b.start_number), e = Number(b.end_number);
      if (!Number.isInteger(s) || !Number.isInteger(e) || e < s) throw new UserError('Start/End numbers must be integers with End ≥ Start');
      if (e - s > 5000) throw new UserError('At most 5000 cheques per book');
      for (let n = s; n <= e; n++) await c.query(`insert into account_cheque_line (cheque_book_id, cheque_number, create_uid, write_uid) values ($1, $2, $3, $3)`, [id, `${b.prefix ?? ''}${String(n).padStart(b.max_length ?? 6, '0')}`, ctx.uid]);
      await setState(c, 'account.cheque.book', id, 'confirm', ctx);
    },
  },
});

// ---------------- security deposit ----------------
async function sdTotals(c: Db, id: number) {
  await c.query(`update security_deposit set refundable_amount = coalesce(posted_amount,0) - coalesce(adjusted_amount,0) - coalesce(refunded_amount,0) where id = $1`, [id]);
  const job = (await one(c, `select service_job_id j from security_deposit where id = $1`, [id]))?.j;
  if (job) await c.query(`update nvocc_service_job j set deposit_received = coalesce((select sum(posted_amount) from security_deposit where service_job_id = j.id and deposit_type = 'receive' and state <> 'draft'), 0) where j.id = $1`, [job]);
}
async function sdEntry(c: Db, d: any, ctx: Ctx, amount: number, inflow: boolean, ref: string, otherAccount?: number, partnerSide = false) {
  const co = (await one(c, `select * from res_company where id = $1`, [d.company_id ?? ctx.company_id]))!;
  const sdAcc = d.deposit_type === 'receive' ? co.security_deposit_account_id : co.security_deposit_in_hand_account_id;
  if (!sdAcc) throw new UserError('Configure the Security Deposit accounts in Settings');
  const bank = otherAccount ?? (await get(c, 'account.journal', d.journal_id)).default_account_id;
  if (!bank) throw new UserError('Deposit journal has no default account');
  const amt = round2(amount);
  const lines = inflow ? [{ account_id: bank, debit: amt, credit: 0 }, { account_id: sdAcc, debit: 0, credit: amt }] : [{ account_id: sdAcc, debit: amt, credit: 0 }, { account_id: bank, debit: 0, credit: amt }];
  const moveId = await write(c, 'account.move', null, {
    move_type: 'entry', journal_id: d.journal_id, partner_id: d.partner_id, ref, deposit_move_id: d.id, currency_id: d.currency_id, nvocc_service_job_id: d.service_job_id,
    line_ids: lines.map((l) => ({ ...l, name: ref, partner_id: d.partner_id })),
  }, ctx);
  await postMove(c, moveId, ctx);
  void partnerSide;
  return moveId;
}
hook('security.deposit', {
  async defaults(c, v) { v.name ??= await nextSeq(c, 'security.deposit', 'SD/{YYYY}/'); },
  actions: {
    async action_confirm(c, id, ctx) { requireState(await get(c, 'security.deposit', id), ['draft']); await setState(c, 'security.deposit', id, 'confirmed', ctx); },
    async action_post(c, id, ctx) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['confirmed']);
      await sdEntry(c, d, ctx, Number(d.deposit_amount), d.deposit_type === 'receive', `${d.name} deposit`);
      await c.query(`update security_deposit set posted_amount = deposit_amount, posted_date = current_date where id = $1`, [id]);
      await setState(c, 'security.deposit', id, 'posted', ctx); await sdTotals(c, id);
    },
    async action_refund(c, id, ctx, p) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['posted', 'adjusted']);
      const amt = Number(p?.amount) || Number(d.refundable_amount);
      if (!(amt > 0) || amt > Number(d.refundable_amount) + 0.005) throw new UserError(`Refund must be between 0 and ${d.refundable_amount}`);
      await sdEntry(c, d, ctx, amt, d.deposit_type !== 'receive', `${d.name} refund`);
      await c.query(`update security_deposit set refunded_amount = coalesce(refunded_amount,0) + $1, refund_date = current_date where id = $2`, [amt, id]);
      await sdTotals(c, id);
      if (Number((await get(c, 'security.deposit', id)).refundable_amount) < 0.005) await setState(c, 'security.deposit', id, 'refunded', ctx);
    },
    /** params { invoice_id, amount? } — apply deposit to a customer invoice */
    async action_adjust(c, id, ctx, p) {
      const d = await get(c, 'security.deposit', id); requireState(d, ['posted', 'adjusted']);
      if (d.deposit_type !== 'receive') throw new UserError('Only received deposits can be adjusted against invoices');
      const inv = await get(c, 'account.move', Number(p?.invoice_id));
      if (inv.state !== 'posted' || inv.partner_id !== d.partner_id) throw new UserError('Pick a posted invoice of the same customer');
      const amt = round2(Math.min(Number(p?.amount) || Infinity, Number(d.refundable_amount), Number(inv.amount_residual)));
      if (!(amt > 0)) throw new UserError('Nothing to adjust');
      const recv = (await one(c, `select l.account_id from account_move_line l join account_account a on a.id = l.account_id where l.move_id = $1 and a.account_type = 'asset_receivable' limit 1`, [inv.id]))!.account_id;
      const co = (await one(c, `select security_deposit_account_id a from res_company where id = $1`, [d.company_id ?? ctx.company_id]))!;
      const moveId = await write(c, 'account.move', null, {
        move_type: 'entry', journal_id: d.journal_id, partner_id: d.partner_id, ref: `${d.name} adjusted with ${inv.name}`, deposit_move_id: id,
        line_ids: [{ account_id: co.a, debit: amt, credit: 0, partner_id: d.partner_id, name: inv.name }, { account_id: recv, debit: 0, credit: amt, partner_id: d.partner_id, name: inv.name }],
      }, ctx);
      await postMove(c, moveId, ctx);
      await reconcileMoves(c, moveId, inv.id);
      await c.query(`update security_deposit set adjusted_amount = coalesce(adjusted_amount,0) + $1 where id = $2`, [amt, id]);
      await setState(c, 'security.deposit', id, 'adjusted', ctx); await sdTotals(c, id);
    },
  },
});
hook('security.deposit.refund.requisition', {
  async defaults(c, v) { v.name ??= await nextSeq(c, 'sd.requisition', 'SDR/{YYYY}/'); },
  actions: { async action_approve(c, id, ctx) { await setState(c, 'security.deposit.refund.requisition', id, 'approve', ctx); } },
});

// ---------------- assets / deferrals ----------------
hook('account.asset', {
  async afterWrite(c, id) {
    await c.query(`update account_asset a set book_value = coalesce(original_value,0) - coalesce((select sum(m.amount_total) from account_move m where m.depreciation_id = a.id and m.state = 'posted'), 0),
      residual_amount = coalesce(original_value,0) - coalesce(non_depreciable_value,0) - coalesce((select sum(m.amount_total) from account_move m where m.depreciation_id = a.id and m.state = 'posted'), 0) where id = $1`, [id]);
  },
  actions: {
    async action_compute_board(c, id, ctx) {
      const a = await get(c, 'account.asset', id); requireState(a, ['draft']);
      await c.query(`delete from account_move where depreciation_id = $1 and state = 'draft'`, [id]);
      const n = Number(a.recognition_interval) || 1, base = Number(a.original_value ?? 0) - Number(a.non_depreciable_value ?? 0);
      const start = a.first_recognition_date ?? a.acquisition_date ?? today();
      let remaining = base;
      for (let i = 0; i < n; i++) {
        const amt = round2(a.method === 'degressive' && i < n - 1 ? remaining * Number(a.declining_factor || 0.3) : i === n - 1 ? remaining : base / n);
        remaining = round2(remaining - amt);
        const d = new Date(start + 'T00:00:00Z');
        if (a.interval_period === 'years') d.setUTCFullYear(d.getUTCFullYear() + i); else d.setUTCMonth(d.getUTCMonth() + i);
        const [dr, cr] = a.asset_type === 'sale' ? [a.account_depreciation_id, a.account_depreciation_expense_id] : [a.account_depreciation_expense_id, a.account_depreciation_id];
        await write(c, 'account.move', null, { move_type: 'entry', journal_id: a.journal_id, date: d.toISOString().slice(0, 10), ref: `${a.name} (${i + 1}/${n})`, depreciation_id: id,
          line_ids: [{ account_id: dr, debit: amt, credit: 0, name: a.name }, { account_id: cr, debit: 0, credit: amt, name: a.name }] }, ctx);
      }
      return { entries: n };
    },
    async action_confirm(c, id, ctx) {
      const a = await get(c, 'account.asset', id); requireState(a, ['draft']);
      if (!(await one(c, `select 1 from account_move where depreciation_id = $1`, [id]))) throw new UserError('Compute the depreciation board first');
      for (const m of await all(c, `select id from account_move where depreciation_id = $1 and state = 'draft' and date <= current_date order by date`, [id])) await postMove(c, m.id, ctx);
      await setState(c, 'account.asset', id, 'running', ctx);
    },
    async action_close(c, id, ctx) { await setState(c, 'account.asset', id, 'close', ctx); },
  },
});

// ---------------- automatic transfers ----------------
hook('account.transfer.config', {
  actions: {
    async action_activate(c, id, ctx) {
      const pct = Number((await one(c, `select coalesce(sum(percentage),0) p from account_transfer_config_line where transfer_id = $1`, [id]))!.p);
      if (Math.abs(pct - 100) > 0.001) throw new UserError(`Destination percentages must total 100% (now ${pct}%)`);
      await setState(c, 'account.transfer.config', id, 'active', ctx);
    },
    async action_disable(c, id, ctx) { await setState(c, 'account.transfer.config', id, 'disabled', ctx); },
    async action_run(c, id, ctx) {
      const t = await get(c, 'account.transfer.config', id); requireState(t, ['active']);
      const last = (await one(c, `select max(date) d from account_move where transfer_id = $1`, [id]))?.d;
      const from = last ? addDays(last, 1) : t.date_from, to = today();
      const src = (await all(c, `select b from rel_account_transfer_config_account_ids where a = $1`, [id])).map((r) => r.b);
      const bal = await all(c, `select account_id, sum(balance) b from account_move_line where account_id = any($1) and parent_state = 'posted' and date between $2 and $3 group by 1 having abs(sum(balance)) > 0.005`, [src, from, to]);
      if (!bal.length) throw new UserError('Nothing to transfer for the period');
      const dest = await all(c, `select * from account_transfer_config_line where transfer_id = $1`, [id]);
      const lines: any[] = [];
      for (const b of bal) {
        lines.push({ account_id: b.account_id, debit: b.b < 0 ? -b.b : 0, credit: b.b > 0 ? b.b : 0, name: t.name });
        let left = round2(Number(b.b));
        dest.forEach((d, i) => { const amt = i === dest.length - 1 ? left : round2(Number(b.b) * d.percentage / 100); left = round2(left - amt); lines.push({ account_id: d.account_id, debit: amt > 0 ? amt : 0, credit: amt < 0 ? -amt : 0, name: t.name }); });
      }
      const moveId = await write(c, 'account.move', null, { move_type: 'entry', journal_id: t.journal_id, date: to, ref: `${t.name} ${from} → ${to}`, transfer_id: id, line_ids: lines }, ctx);
      await postMove(c, moveId, ctx);
      return { move_id: moveId };
    },
  },
});

// ---------------- principal SOA ----------------
hook('account.principal.soa.summary', {
  async defaults(c, v) { v.name ??= await nextSeq(c, 'principal.soa', 'PSOA/{YYYY}/'); },
  actions: {
    async action_generate(c, id, ctx) {
      const s = await get(c, 'account.principal.soa.summary', id); requireState(s, ['draft']);
      await c.query(`delete from account_principal_soa_summary_line where principal_soa_id = $1`, [id]);
      const dateCol = s.based_on === 'arrival_sailing' ? `coalesce(j.ata_time, j.eta_time, j.etd_time)::date` : `j.shipment_date`;
      const rows = await all(c, `
        with jobs as (select j.id, j.direction from nvocc_service_job j where ($1::int is null or j.principal_id = $1) and ($2::int is null or j.vessel_id = $2)
          and ($3::int is null or j.voyage_id = $3) and ($4::date is null or ${dateCol} >= $4) and ($5::date is null or ${dateCol} <= $5)
          and ($6 = 'all' or j.direction = $6))
        select coalesce(jobs.direction, 'other') type,
          coalesce(sum(case when m.move_type in ('out_invoice','out_receipt') then m.amount_total_signed when m.move_type = 'out_refund' then m.amount_total_signed end), 0) receivable,
          coalesce(-sum(case when m.move_type in ('in_invoice','in_receipt','in_refund') then m.amount_total_signed end), 0) payable
        from jobs left join account_move m on m.nvocc_service_job_id = jobs.id and m.state = 'posted' group by 1`, [s.principal_id, s.vessel_id, s.voyage_id, s.date_from, s.date_to, s.shipment_type ?? 'all']);
      for (const r of rows) {
        const comm = Number((await one(c, `select coalesce(sum(x.commission_amount),0) v from nvocc_revenue_charge x join nvocc_service_job j on j.id = x.nvocc_service_job_id
          where ($1::int is null or j.principal_id = $1) and j.direction is not distinct from $2`, [s.principal_id, r.type === 'other' ? null : r.type]))!.v);
        const det = Number((await one(c, `select coalesce(sum(x.commission_amount),0) v from nvocc_detention_charge x join nvocc_service_job j on j.id = x.nvocc_service_job_id
          where ($1::int is null or j.principal_id = $1) and j.direction is not distinct from $2`, [s.principal_id, r.type === 'other' ? null : r.type]))!.v);
        const margin = round2(Number(r.receivable) - Number(r.payable));
        await c.query(`insert into account_principal_soa_summary_line (principal_soa_id, type, receivable, payable, commission, detention_commission, margin, net_pay_receive, net_balance, create_uid, write_uid)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$9)`, [id, r.type, r.receivable, r.payable, comm, det, margin, round2(margin - comm - det), ctx.uid]);
      }
      await setState(c, 'account.principal.soa.summary', id, 'generated', ctx);
    },
    async action_draft(c, id, ctx) { await setState(c, 'account.principal.soa.summary', id, 'draft', ctx); },
  },
});

// ---------------- accounting parity: draft resets, partner ranks, account internal group ----------------
hook('account.asset', {
  actions: {
    async action_set_to_draft(c, id, ctx) {
      const a = await get(c, 'account.asset', id); requireState(a, ['running']);
      if (await one(c, `select 1 from account_move where depreciation_id = $1 and state = 'posted'`, [id])) throw new UserError('You cannot reset to draft an asset with posted depreciation entries');
      await setState(c, 'account.asset', id, 'draft', ctx);
    },
  },
});
hook('account.cheque.book', {
  actions: {
    async action_reset_to_draft(c, id, ctx) {
      const b = await get(c, 'account.cheque.book', id); requireState(b, ['confirm']);
      if (await one(c, `select 1 from account_cheque_line where cheque_book_id = $1 and (is_cheque_used or payment_id is not null or move_id is not null)`, [id])) throw new UserError('Some cheques of this book are already used');
      await c.query(`delete from account_cheque_line where cheque_book_id = $1`, [id]);
      await setState(c, 'account.cheque.book', id, 'draft', ctx);
    },
  },
});
const INTERNAL_GROUP = `case when account_type = 'off_balance' then 'off_balance' else split_part(account_type, '_', 1) end`;
hook('account.account', { async afterWrite(c, id) { await c.query(`update account_account set internal_group = ${INTERNAL_GROUP} where id = $1`, [id]); } });
// Like the source, a partner becomes a customer / vendor once an invoice / bill of theirs is posted; ranks never go down.
const RANKS = `update res_partner p set customer_rank = greatest(coalesce(p.customer_rank, 0), x.c), supplier_rank = greatest(coalesce(p.supplier_rank, 0), x.s)
  from (select partner_id, count(*) filter (where move_type like 'out\_%') c, count(*) filter (where move_type like 'in\_%') s
        from account_move where state = 'posted' and partner_id is not null %WHERE% group by partner_id) x
  where x.partner_id = p.id and (coalesce(p.customer_rank, 0) < x.c or coalesce(p.supplier_rank, 0) < x.s)`;
hook('account.move', { async afterWrite(c, id) { await c.query(RANKS.replace('%WHERE%', 'and partner_id = (select partner_id from account_move where id = $1)'), [id]); } });
export async function ensureAccountingParity(c: Db) {
  await ensureVoucherJournals(c);
  await ensureSignedAmounts(c);
  await c.query(`update account_account set internal_group = ${INTERNAL_GROUP} where internal_group is distinct from ${INTERNAL_GROUP}`);
  await c.query(RANKS.replace('%WHERE%', ''));
}

// ---------------- Accounting Dashboard: one card per journal, like the source's journal kanban ----------------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekLabel = (a: string, b: string) => {
  const [, ma, da] = a.split('-').map(Number), [, mb, db] = b.split('-').map(Number);
  return ma === mb ? `${da}-${db} ${MON[mb - 1]}` : `${da} ${MON[ma - 1]}-${db} ${MON[mb - 1]}`;
};
const dayLabel = (d: string) => { const [, m, dd] = d.split('-').map(Number); return `${dd} ${MON[m - 1]}`; };
export async function journalDashboard(c: Db, company_id: number) {
  const t = today(), monday = addDays(t, -new Date(t + 'T00:00:00Z').getUTCDay()); // weeks start on Sunday, as in the source (en_US)
  // Due | last week | This Week | next week | week after | Not Due, by due date of the open amount
  const s = [-1, 0, 1, 2, 3].map((i) => addDays(monday, i * 7));
  const labels = ['Due', weekLabel(s[0], addDays(s[0], 6)), 'This Week', weekLabel(s[2], addDays(s[2], 6)), weekLabel(s[3], addDays(s[3], 6)), 'Not Due'];
  const journals = await all(c, `select id, name, type, code, color, default_account_id, is_in_hand_journal from account_journal
    where active is not false and company_id = $1 order by sequence, type, code`, [company_id]);
  const cards = [];
  for (const j of journals) {
    const card: any = { id: j.id, name: j.name, type: j.type, color: j.color ?? 0 };
    if (j.type === 'sale' || j.type === 'purchase') {
      const k = j.type === 'sale' ? 'out' : 'in';
      const signed = `case when move_type = '${k}_refund' then -amount_residual else amount_residual end`;
      const st = await one(c, `select count(*) filter (where state = 'draft')::int draft_n, coalesce(sum(amount_total) filter (where state = 'draft'), 0) draft_amt,
          count(*) filter (where state = 'posted' and payment_state in ('not_paid', 'partial'))::int unpaid_n, coalesce(sum(${signed}) filter (where state = 'posted' and payment_state in ('not_paid', 'partial')), 0) unpaid_amt,
          count(*) filter (where state = 'posted' and payment_state in ('not_paid', 'partial') and invoice_date_due < $2)::int late_n,
          coalesce(sum(${signed}) filter (where state = 'posted' and payment_state in ('not_paid', 'partial') and invoice_date_due < $2), 0) late_amt,
          ${[0, 1, 2, 3, 4, 5].map((i) => `coalesce(sum(${signed}) filter (where state = 'posted' and payment_state in ('not_paid', 'partial') and ${i === 0 ? `invoice_date_due < '${s[0]}'` : i === 5 ? `invoice_date_due >= '${s[4]}'` : `invoice_date_due >= '${s[i - 1]}' and invoice_date_due < '${s[i]}'`}), 0) b${i}`).join(', ')}
        from account_move where journal_id = $1 and move_type in ('${k}_invoice', '${k}_refund')`, [j.id, t]);
      Object.assign(card, { draft: [st.draft_n, Number(st.draft_amt)], unpaid: [st.unpaid_n, Number(st.unpaid_amt)], late: [st.late_n, Number(st.late_amt)],
        graph: labels.map((label, i) => ({ label, value: Number(st[`b${i}`]), past: i < 2 })) });
    } else if (j.type === 'bank' || j.type === 'cash') {
      const bal = async (upto: string) => Number((await one(c, `select coalesce(sum(l.balance), 0) b from account_move_line l join account_move m on m.id = l.move_id
        where l.account_id = $1 and m.state = 'posted' and l.date <= $2`, [j.default_account_id, upto]))?.b ?? 0);
      card.balance = await bal(t);
      const last = await one(c, `select balance_end_real from account_bank_statement where journal_id = $1 order by date desc, id desc limit 1`, [j.id]);
      card.last_statement = last && !j.is_in_hand_journal ? Number(last.balance_end_real ?? 0) : null;
      card.to_reconcile = (await one(c, `select count(*)::int n from account_bank_statement_line l join account_bank_statement s on s.id = l.statement_id
        where s.journal_id = $1 and not coalesce(l.is_reconciled, false)`, [j.id]))!.n;
      // balance over the last 30 days (the source's "Bank: Balance" line graph)
      card.line = [];
      for (const d of [-30, -25, -20, -15, -10, -5, 0].map((n) => addDays(t, n))) card.line.push({ x: dayLabel(d), y: await bal(d) });
    }
    cards.push(card);
  }
  return cards;
}

/** Dashboard › Connect: "Create a Bank Account" — a bank account number, linked to a bank journal (a new one when none is chosen). */
export async function createBankAccount(c: Db, p: { acc_number?: string; bank_id?: number; bank_bic?: string; journal_id?: number }, ctx: Ctx) {
  if (!p.acc_number?.trim()) throw new UserError('Account Number is required');
  if (p.bank_id && p.bank_bic) await write(c, 'res.bank', p.bank_id, { bic: p.bank_bic }, ctx);
  // account holder: the company's own contact (created when missing)
  const coName = (await one(c, `select name from res_company where id = $1`, [ctx.company_id]))?.name;
  const partner = (await one(c, `select id from res_partner where name = $1 order by id limit 1`, [coName]))?.id ?? await write(c, 'res.partner', null, { name: coName, is_company: true }, ctx);
  const bankAcc = await write(c, 'res.partner.bank', null, { acc_number: p.acc_number.trim(), bank_id: p.bank_id ?? null, partner_id: partner }, ctx);
  let jid = p.journal_id ?? null;
  if (!jid) {
    const code = String(Number((await one(c, `select max(code::bigint) m from account_account where account_type = 'asset_cash' and code ~ '^[0-9]+$'`))?.m ?? 1009) + 1);
    const acc = await write(c, 'account.account', null, { code, name: p.acc_number.trim(), account_type: 'asset_cash' }, ctx);
    const n = (await one(c, `select count(*)::int n from account_journal where type = 'bank'`))!.n + 1;
    jid = await write(c, 'account.journal', null, { name: p.acc_number.trim(), code: `BNK${n}`, type: 'bank', default_account_id: acc }, ctx);
  }
  await write(c, 'account.journal', jid, { bank_account_id: bankAcc }, ctx);
  return { journal_id: jid, bank_account_id: bankAcc };
}

// ---------------- bank reconciliation (dashboard › Reconcile N Items) ----------------
export async function bankRecLines(c: Db, journalId: number) {
  const journal = await one(c, `select j.id, j.name, a.code account_code from account_journal j left join account_account a on a.id = j.default_account_id where j.id = $1`, [journalId]);
  if (!journal) throw new UserError('Journal not found');
  const lines = await all(c, `select l.id, l.date::text, l.payment_ref, l.amount::float, l.partner_id, p.name partner_name, s.name statement
    from account_bank_statement_line l join account_bank_statement s on s.id = l.statement_id left join res_partner p on p.id = l.partner_id
    where s.journal_id = $1 and not coalesce(l.is_reconciled, false) order by l.date, l.id`, [journalId]);
  return { journal, lines };
}
/** Book a statement line against open items (fully, last one partially), manual lines and, for what is left, the partner's receivable/payable. */
export async function bankRecValidate(c: Db, p: { line_id: number; partner_id?: number | null; counterparts?: number[]; manual?: { account_id: number; name?: string; balance: number }[] }, ctx: Ctx) {
  const st = await one(c, `select l.*, s.journal_id from account_bank_statement_line l join account_bank_statement s on s.id = l.statement_id where l.id = $1`, [p.line_id]);
  if (!st || st.is_reconciled) throw new UserError('This statement line is already reconciled');
  const j = await get(c, 'account.journal', st.journal_id);
  const amount = Number(st.amount), partner = p.partner_id ?? st.partner_id ?? null;
  const lines: any[] = [{ account_id: j.default_account_id, partner_id: partner, name: st.payment_ref, debit: Math.max(amount, 0), credit: Math.max(-amount, 0) }];
  let need = -amount; // what the counterpart lines must add up to (balance = debit - credit)
  const pairs: [number, number][] = [];
  for (const id of p.counterparts ?? []) {
    const l = await one(c, `select id, account_id, partner_id, name, amount_residual::float r from account_move_line where id = $1`, [id]);
    if (!l || Math.abs(l.r) < 0.005) continue;
    let bal = -l.r;
    if (Math.sign(bal) === Math.sign(need) && Math.abs(bal) > Math.abs(need)) bal = need;
    lines.push({ account_id: l.account_id, partner_id: l.partner_id, name: l.name, debit: Math.max(bal, 0), credit: Math.max(-bal, 0) });
    pairs.push([lines.length - 1, l.id]);
    need = round2(need - bal);
  }
  for (const m of p.manual ?? []) { lines.push({ account_id: m.account_id, partner_id: partner, name: m.name ?? st.payment_ref, debit: Math.max(m.balance, 0), credit: Math.max(-m.balance, 0) }); need = round2(need - m.balance); }
  if (Math.abs(need) > 0.005) {
    const type = amount > 0 ? 'asset_receivable' : 'liability_payable';
    const acc = partner ? (await one(c, `select ${amount > 0 ? 'property_account_receivable_id' : 'property_account_payable_id'} a from res_partner where id = $1`, [partner]))?.a
      ?? (await one(c, `select id a from account_account where account_type = $1 order by code limit 1`, [type]))?.a : j.suspense_account_id;
    if (!acc) throw new UserError('Choose a partner or add a manual line for the open balance');
    lines.push({ account_id: acc, partner_id: partner, name: st.payment_ref, debit: Math.max(need, 0), credit: Math.max(-need, 0) });
  }
  const moveId = await write(c, 'account.move', null, { move_type: 'entry', journal_id: j.id, date: st.date, ref: st.payment_ref, line_ids: lines }, ctx);
  await postMove(c, moveId, ctx);
  const created = await all(c, `select id from account_move_line where move_id = $1 order by id`, [moveId]);
  for (const [i, other] of pairs) await reconcileLines(c, created[i].id, other);
  await c.query(`update account_bank_statement_line set is_reconciled = true, move_id = $2, partner_id = coalesce(partner_id, $3) where id = $1`, [p.line_id, moveId, partner]);
  return { move_id: moveId };
}

// ---------------- journal-entry fields per journal; standard voucher journals ----------------
hook('account.move', {
  async defaultGet(c, ctx, given = {}) {
    const type = String(given.move_type ?? 'entry');
    const jid = given.journal_id ?? (await one(c, `select id from account_journal where type = $1 and active is not false and (company_id = $2 or company_id is null) order by sequence, type, code limit 1`,
      [OUT_TYPES.includes(type) ? 'sale' : type === 'entry' ? 'general' : 'purchase', ctx.company_id]))?.id;
    return { journal_id: jid ?? null, is_expenses_journal: !!(jid && (await one(c, `select is_expenses_journal from account_journal where id = $1`, [jid]))?.is_expenses_journal) };
  },
  async afterWrite(c, id) { await c.query(`update account_move m set is_expenses_journal = coalesce(j.is_expenses_journal, false) from account_journal j where j.id = m.journal_id and m.id = $1`, [id]); },
});
// [code, name, type, color, expenses journal, sequence, on dashboard]
const VOUCHERS: [string, string, string, number, boolean, number, boolean][] = [
  ['BPV', 'BPV', 'general', 11, true, 10, true], ['BRV', 'BRV', 'general', 1, true, 10, true], ['BTB', 'Bank to Bank', 'general', 2, true, 10, true],
  ['CPV', 'CPV', 'general', 3, true, 10, true], ['CRV', 'CRV', 'general', 4, true, 10, true], ['JEXP', 'Journal Entry', 'general', 5, true, 10, true],
  ['MCV', 'MONTHLY CLOSING VOUCHER', 'general', 0, false, 10, true], ['ORCV', 'Old Outs Settlement', 'general', 7, false, 10, true],
  ['EXCH', 'Exchange Difference', 'general', 0, false, 9, false], ['CSI', 'Customer Invoices - Import', 'sale', 6, false, 10, true],
];
export async function ensureVoucherJournals(c: Db) {
  const co = (await one(c, `select id from res_company order by id limit 1`))?.id;
  if (!co) return;
  for (const [code, name, type, color, exp, seq, dash] of VOUCHERS) {
    if (await one(c, `select 1 from account_journal where code = $1`, [code])) continue;
    const acc = type === 'sale' ? (await one(c, `select default_account_id a from account_journal where type = 'sale' order by sequence, id limit 1`))?.a ?? null : null;
    await c.query(`insert into account_journal (name, code, type, color, is_expenses_journal, sequence, show_on_dashboard, default_account_id, company_id, active) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)`,
      [name, code, type, color, exp, seq, dash, acc, co]);
  }
  // the standard journals keep their place and colour on the dashboard
  for (const [code, color, seq, exp] of [['INV', 4, 5, false], ['BILL', 11, 6, false], ['MISC', 2, 7, true], ['CSH1', 10, 10, false], ['BNK1', 1, 10, false]] as const)
    await c.query(`update account_journal set color = $2, sequence = $3, is_expenses_journal = $4 where code = $1 and coalesce(color, 0) = 0`, [code, color, seq, exp]);
  await c.query(`update account_journal set show_on_dashboard = true where show_on_dashboard is null`);
  await c.query(`update account_journal set name = 'Customer Invoices - Export' where code = 'INV' and name = 'Customer Invoices'`); // pairs with '- Import'
  await c.query(`update account_move m set is_expenses_journal = true from account_journal j where j.id = m.journal_id and j.is_expenses_journal and not coalesce(m.is_expenses_journal, false)`);
}

// signed amounts in company currency (refunds and bills negative), company currency and Tag for the invoice lists
const SIGNED = `update account_move m set company_currency_id = co.currency_id,
    amount_untaxed_signed = round((coalesce(m.amount_untaxed, 0) * coalesce(m.currency_exchange_rate, 1))::numeric * (case when m.move_type in ('in_invoice', 'out_refund', 'in_receipt') then -1 else 1 end), 2),
    amount_tax_signed = round((coalesce(m.amount_tax, 0) * coalesce(m.currency_exchange_rate, 1))::numeric * (case when m.move_type in ('in_invoice', 'out_refund', 'in_receipt') then -1 else 1 end), 2),
    hbl_number = (select string_agg(distinct j.hbl_number, ', ') from nvocc_service_job j where j.id = m.nvocc_service_job_id
      or j.id in (select r.b from rel_account_move_charge_service_job_ids r where r.a = m.id)),
    amount_total_in_currency_signed = coalesce(m.amount_total, 0) * (case when m.move_type in ('in_invoice', 'out_refund', 'in_receipt') then -1 else 1 end),
    source_from = coalesce(m.source_from, case when concat_ws(' ', m.ref, m.auto_remarks, (select string_agg(name, ' ') from account_invoice_line where move_id = m.id)) ilike '%security deposit%' then 'security_deposit' when concat_ws(' ', m.ref, m.auto_remarks, (select string_agg(name, ' ') from account_invoice_line where move_id = m.id)) ilike '%advance%' then 'advance'
      when concat_ws(' ', m.ref, m.auto_remarks, (select string_agg(name, ' ') from account_invoice_line where move_id = m.id)) ilike '%detention%' then 'detention' end)
  from res_company co where co.id = m.company_id`;
hook('account.move', { async afterWrite(c, id) { await c.query(SIGNED + ' and m.id = $1', [id]); } });
export async function ensureSignedAmounts(c: Db) { await c.query(SIGNED + ' and (m.amount_untaxed_signed is null or (m.hbl_number is null and (m.nvocc_service_job_id is not null or exists (select 1 from rel_account_move_charge_service_job_ids r where r.a = m.id))))'); }
