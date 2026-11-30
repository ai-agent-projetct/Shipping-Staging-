import { all, one, UserError, type Db } from './db.ts';
import type { Ctx } from './orm.ts';

type Col = { key: string; label: string; type?: 'money' | 'date' | 'int' | 'text' };
type Filter = { name: string; label: string; type: 'date' | 'm2o' | 'sel'; relation?: string; options?: [string, string][]; required?: boolean; domain?: unknown[] };
type Row = Record<string, unknown> & { _style?: 'group' | 'total' };
interface Report { title: string; filters: Filter[]; columns: Col[]; run(c: Db, p: Params, ctx: Ctx): Promise<Row[]> }
type Params = Record<string, string | undefined>;

const yearStart = () => `${new Date().getFullYear()}-01-01`;
const todayS = () => new Date().toLocaleDateString('sv');
const range: Filter[] = [{ name: 'date_from', label: 'From', type: 'date' }, { name: 'date_to', label: 'To', type: 'date' }];
const from = (p: Params) => p.date_from || yearStart();
const to = (p: Params) => p.date_to || todayS();
const id = (v?: string) => (v ? Number(v) : null);
const m = (key: string, label: string): Col => ({ key, label, type: 'money' });
const t = (key: string, label: string): Col => ({ key, label });
const d = (key: string, label: string): Col => ({ key, label, type: 'date' });
const n = (key: string, label: string): Col => ({ key, label, type: 'int' });
const partnerF = (label = 'Partner'): Filter => ({ name: 'partner_id', label, type: 'm2o', relation: 'res.partner' });
const POSTED = `l.parent_state = 'posted'`;
const MARGIN_STATE: Record<string, string> = { paid: `m.state = 'posted' and m.payment_state in ('paid', 'in_payment')`, open_paid: `m.state = 'posted'`, draft_open_paid: `m.state in ('draft', 'posted')` };

function withTotals(rows: Row[], keys: string[], label = 'Total', labelKey?: string): Row[] {
  const tot: Row = { _style: 'total' };
  for (const k of keys) tot[k] = Math.round(rows.filter((r) => !r._style).reduce((s, r) => s + Number(r[k] ?? 0), 0) * 100) / 100;
  if (labelKey) tot[labelKey] = label;
  return [...rows, tot];
}

async function ledger(c: Db, p: Params, accountFilter: string, params: unknown[], groupBy: 'account' | 'partner'): Promise<Row[]> {
  const key = groupBy === 'account' ? 'l.account_id' : 'l.partner_id';
  const label = groupBy === 'account' ? `(select full_name from account_account where id = g.k)` : `coalesce((select name from res_partner where id = g.k), 'No partner')`;
  const base = params.length;
  const groups = await all(c, `select g.k, ${label} label, g.opening from (select ${key} k, sum(case when l.date < $${base + 1} then l.balance else 0 end) opening
    from account_move_line l join account_account a on a.id = l.account_id where ${POSTED} and l.date <= $${base + 2} ${accountFilter}
    group by 1 having sum(case when l.date <= $${base + 2} then abs(l.balance) else 0 end) > 0) g order by 2`, [...params, from(p), to(p)]);
  const out: Row[] = [];
  for (const g of groups) {
    out.push({ _style: 'group', date: '', move: g.label, balance: g.opening, name: 'Opening balance' });
    let run = Number(g.opening);
    const lines = await all(c, `select l.date, mv.name move, mv.ref, l.name, p.name partner, a.code account, j.name job, l.debit, l.credit, l.balance
      from account_move_line l join account_move mv on mv.id = l.move_id join account_account a on a.id = l.account_id left join res_partner p on p.id = l.partner_id
      left join nvocc_service_job j on j.id = l.nvocc_service_job_id
      where ${POSTED} and ${key} is not distinct from $${base + 3} and l.date between $${base + 1} and $${base + 2} ${accountFilter} order by l.date, l.id`, [...params, from(p), to(p), g.k]);
    let dr = 0, cr = 0;
    for (const l of lines) { run += Number(l.balance); dr += Number(l.debit); cr += Number(l.credit); out.push({ ...l, balance: Math.round(run * 100) / 100 }); }
    out.push({ _style: 'total', move: `Total ${g.label}`, debit: dr, credit: cr, balance: Math.round(run * 100) / 100 });
  }
  return out;
}
const ledgerCols = [d('date', 'Date'), t('move', 'Entry'), t('ref', 'Reference'), t('account', 'Account'), t('partner', 'Partner'), t('job', 'Job'), t('name', 'Label'), m('debit', 'Debit'), m('credit', 'Credit'), m('balance', 'Balance')];

async function aged(c: Db, p: Params, type: 'asset_receivable' | 'liability_payable'): Promise<Row[]> {
  const asOf = p.date_to || todayS(), sign = type === 'asset_receivable' ? 1 : -1;
  const rows = await all(c, `select coalesce(p.name, 'No partner') partner,
      sum(l.amount_residual) filter (where coalesce(l.date_maturity, l.date) >= $1) not_due,
      sum(l.amount_residual) filter (where $1 - coalesce(l.date_maturity, l.date) between 1 and 30) d30,
      sum(l.amount_residual) filter (where $1 - coalesce(l.date_maturity, l.date) between 31 and 60) d60,
      sum(l.amount_residual) filter (where $1 - coalesce(l.date_maturity, l.date) between 61 and 90) d90,
      sum(l.amount_residual) filter (where $1 - coalesce(l.date_maturity, l.date) between 91 and 120) d120,
      sum(l.amount_residual) filter (where $1 - coalesce(l.date_maturity, l.date) > 120) older,
      sum(l.amount_residual) total
    from account_move_line l join account_account a on a.id = l.account_id left join res_partner p on p.id = l.partner_id
    where ${POSTED} and a.account_type = $2 and not coalesce(a.exclude_from_aged_reports, false) and l.date <= $1 and abs(coalesce(l.amount_residual, 0)) > 0.005
      and ($3::int is null or l.partner_id = $3)
    group by 1 order by 1`, [asOf, type, id(p.partner_id)]);
  const keys = ['not_due', 'd30', 'd60', 'd90', 'd120', 'older', 'total'];
  return withTotals(rows.map((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, Number(r[k] ?? 0) * sign])) })), keys, 'Total', 'partner');
}
const agedCols = [t('partner', 'Partner'), m('not_due', 'Not Due'), m('d30', '1-30'), m('d60', '31-60'), m('d90', '61-90'), m('d120', '91-120'), m('older', 'Older'), m('total', 'Total')];

const BS_GROUPS: [string, string[], number][] = [
  ['Current Assets', ['asset_receivable', 'asset_cash', 'asset_current', 'asset_prepayments'], 1], ['Non-current Assets', ['asset_non_current', 'asset_fixed'], 1],
  ['Current Liabilities', ['liability_payable', 'liability_credit_card', 'liability_current'], -1], ['Non-current Liabilities', ['liability_non_current'], -1], ['Equity', ['equity'], -1],
];
const PL_GROUPS: [string, string[], number][] = [['Revenue', ['income'], -1], ['Other Income', ['income_other'], -1], ['Cost of Revenue', ['expense_direct_cost'], 1], ['Expenses', ['expense'], 1], ['Depreciation', ['expense_depreciation'], 1]];

async function statement(c: Db, groups: [string, string[], number][], dateFrom: string | null, dateTo: string): Promise<Row[]> {
  const out: Row[] = [];
  for (const [label, types, sign] of groups) {
    const rows = await all(c, `select a.code, a.name, sum(l.balance) b from account_move_line l join account_account a on a.id = l.account_id
      where ${POSTED} and a.account_type = any($1) and l.date <= $2 and ($3::date is null or l.date >= $3) group by 1, 2 having abs(sum(l.balance)) > 0.005 order by 1`, [types, dateTo, dateFrom]);
    const total = rows.reduce((s, r) => s + Number(r.b) * sign, 0);
    out.push({ _style: 'group', name: label, amount: Math.round(total * 100) / 100 });
    for (const r of rows) out.push({ code: r.code, name: r.name, amount: Math.round(Number(r.b) * sign * 100) / 100 });
  }
  return out;
}

const DIRECTION: Filter = { name: 'direction', label: 'Direction', type: 'sel', options: [['export', 'Export'], ['import', 'Import']] };

export const REPORTS: Record<string, Report> = {
  dashboard: {
    title: 'Accounting Dashboard', filters: [], columns: [t('kpi', 'Indicator'), m('value', 'Amount')],
    async run(c) {
      const q = async (sql: string) => Number((await one(c, sql))?.v ?? 0);
      return [
        { kpi: 'Receivables outstanding', value: await q(`select sum(l.amount_residual) v from account_move_line l join account_account a on a.id = l.account_id where ${POSTED} and a.account_type = 'asset_receivable'`) },
        { kpi: 'Payables outstanding', value: -await q(`select sum(l.amount_residual) v from account_move_line l join account_account a on a.id = l.account_id where ${POSTED} and a.account_type = 'liability_payable'`) },
        { kpi: 'Bank & cash balance', value: await q(`select sum(l.balance) v from account_move_line l join account_account a on a.id = l.account_id where ${POSTED} and a.account_type = 'asset_cash'`) },
        { kpi: 'Overdue customer invoices', value: await q(`select sum(amount_residual) v from account_move where state = 'posted' and move_type = 'out_invoice' and invoice_date_due < current_date`) },
        { kpi: 'Revenue this month', value: -await q(`select sum(l.balance) v from account_move_line l join account_account a on a.id = l.account_id where ${POSTED} and a.account_type in ('income','income_other') and date_trunc('month', l.date) = date_trunc('month', current_date)`) },
        { kpi: 'Draft invoices / bills', value: await q(`select count(*) v from account_move where state = 'draft' and move_type <> 'entry'`) },
        { kpi: 'Security deposits held', value: await q(`select sum(refundable_amount) v from security_deposit where deposit_type = 'receive' and state in ('posted','adjusted')`) },
      ];
    },
  },
  cro: {
    title: 'CRO Report', filters: [...range, partnerF('Customer')],
    columns: [t('cro_no', 'CRO #'), t('name', 'Booking'), d('date', 'Date'), t('customer', 'Customer'), t('pol', 'POL'), t('pod', 'POD'), t('carrier', 'Shipping Line'), t('containers', 'Containers'), n('teu', 'TEU'), t('state', 'Status')],
    run: (c, p) => all(c, `select b.cro_no, b.name, b.date, cl.name customer, pol.name pol, pod.name pod, cr.name carrier,
      (select string_agg(cl2.count || 'x' || ct.code, ', ') from nvocc_pre_booking_container_lines cl2 join freight_container_type ct on ct.id = cl2.container_type_id where cl2.pre_booking_id = b.id) containers,
      (select sum(teu) from nvocc_pre_booking_container_lines where pre_booking_id = b.id) teu, b.state
      from nvocc_pre_booking b left join res_partner cl on cl.id = b.client_id left join freight_port pol on pol.id = b.port_of_loading_id left join freight_port pod on pod.id = b.port_of_discharge_id
      left join freight_carrier cr on cr.id = b.carrier_id where b.cro_no is not null and b.date between $1 and $2 and ($3::int is null or b.client_id = $3) order by b.date desc, b.id desc`, [from(p), to(p), id(p.partner_id)]),
  },
  freight_manifest: {
    title: 'Freight Manifest Report', filters: [{ name: 'manifest_id', label: 'Manifest', type: 'm2o', relation: 'nvocc.manifest' }, { name: 'vessel_id', label: 'Vessel', type: 'm2o', relation: 'freight.vessel' }, { name: 'voyage_id', label: 'Voyage', type: 'm2o', relation: 'freight.voyage' }],
    columns: [t('idx', 'Index'), t('job', 'Job'), t('hbl', 'HBL'), t('mbl', 'MBL'), t('customer', 'Customer'), t('pol', 'POL'), t('pod', 'POD'), t('containers', 'Containers'), n('packs', 'Packages'), m('weight', 'Gross Wt'), m('volume', 'Volume'), t('goods', 'Description')],
    run: (c, p) => all(c, `select j.index_number idx, j.name job, j.hbl_number hbl, j.mbl_number mbl, cu.name customer, pol.name pol, pod.name pod,
      (select string_agg(coalesce(sc.container_number, '?') || '/' || coalesce(ct.code, ''), ', ') from nvocc_shipment_container sc left join freight_container_type ct on ct.id = sc.container_type_id where sc.nvocc_service_job_id = j.id) containers,
      j.pack_unit packs, j.gross_weight_unit weight, j.volume_unit volume, left(j.description, 80) goods
      from nvocc_service_job j left join res_partner cu on cu.id = j.customer_id left join freight_port pol on pol.id = j.origin_port_un_location_id left join freight_port pod on pod.id = j.destination_port_un_location_id
      where ($1::int is null or j.job_manifest_id = $1) and ($2::int is null or j.vessel_id = $2) and ($3::int is null or j.voyage_id = $3) and ($1::int is not null or $2::int is not null or $3::int is not null)
      order by j.index_number nulls last, j.id`, [id(p.manifest_id), id(p.vessel_id), id(p.voyage_id)]),
  },
  operation: {
    title: 'Operation Report', filters: [...range, DIRECTION, partnerF('Customer'), { name: 'vessel_id', label: 'Vessel', type: 'm2o', relation: 'freight.vessel' }],
    columns: [t('job', 'Job'), d('date', 'Date'), t('direction', 'Dir'), t('customer', 'Customer'), t('hbl', 'HBL'), t('vessel', 'Vessel'), t('voyage', 'Voyage'), n('teu', 'TEU'), m('revenue', 'Revenue'), m('cost', 'Cost'), m('profit', 'Profit'), t('state', 'Status')],
    run: async (c, p) => withTotals(await all(c, `select j.name job, j.shipment_date date, j.direction, cu.name customer, j.hbl_number hbl, v.name vessel, vo.name voyage, j.teu_total teu,
      j.estimated_revenue revenue, j.estimated_cost cost, j.estimated_profit profit, j.state from nvocc_service_job j left join res_partner cu on cu.id = j.customer_id
      left join freight_vessel v on v.id = j.vessel_id left join freight_voyage vo on vo.id = j.voyage_id
      where j.shipment_date between $1 and $2 and ($3::text is null or j.direction = $3) and ($4::int is null or j.customer_id = $4) and ($5::int is null or j.vessel_id = $5) order by j.shipment_date, j.id`,
      [from(p), to(p), p.direction || null, id(p.partner_id), id(p.vessel_id)]), ['teu', 'revenue', 'cost', 'profit'], 'Total', 'job'),
  },
  principal_soa_ops: {
    title: 'Principal SOA Report', filters: [...range, { name: 'principal_id', label: 'Principal', type: 'm2o', relation: 'res.partner', domain: [['is_principal', '=', true]] }, { name: 'vessel_id', label: 'Vessel', type: 'm2o', relation: 'freight.vessel' }, { name: 'voyage_id', label: 'Voyage', type: 'm2o', relation: 'freight.voyage' }],
    columns: [t('job', 'Job'), t('hbl', 'HBL'), t('direction', 'Dir'), t('principal', 'Principal'), m('receivable', 'Receivable'), m('payable', 'Payable'), m('commission', 'Commission'), m('net', 'Net')],
    run: async (c, p) => withTotals(await all(c, `select j.name job, j.hbl_number hbl, j.direction, pr.name principal,
      coalesce((select sum(amount_total_signed) from account_move where nvocc_service_job_id = j.id and state = 'posted' and move_type in ('out_invoice','out_refund')), 0) receivable,
      coalesce(-(select sum(amount_total_signed) from account_move where nvocc_service_job_id = j.id and state = 'posted' and move_type in ('in_invoice','in_refund')), 0) payable,
      coalesce((select sum(commission_amount) from nvocc_revenue_charge where nvocc_service_job_id = j.id), 0) commission
      from nvocc_service_job j left join res_partner pr on pr.id = j.principal_id
      where j.shipment_date between $1 and $2 and ($3::int is null or j.principal_id = $3) and ($4::int is null or j.vessel_id = $4) and ($5::int is null or j.voyage_id = $5)
        and ($6::text is null or $6 = 'all' or j.direction = $6) and ($7::int is null or j.user_id = $7) order by j.id`,
      [from(p), to(p), id(p.principal_id), id(p.vessel_id), id(p.voyage_id), p.shipment_type || null, id(p.sale_agent_id)]).then((rs) => rs.map((r) => ({ ...r, net: Number(r.receivable) - Number(r.payable) - Number(r.commission) }))), ['receivable', 'payable', 'commission', 'net'], 'Total', 'job'),
  },
  container_maintenance: {
    title: 'Container Maintenance Report', filters: [...range, { name: 'container_id', label: 'Container', type: 'm2o', relation: 'container.registry' }],
    columns: [t('container', 'Container'), t('type', 'Size/Type'), t('request', 'Request #'), d('date', 'Date'), t('subject', 'Subject'), n('damages', 'Damages'), t('repair', 'Repair #'), m('cost', 'Repair Cost'), t('state', 'Status')],
    run: (c, p) => all(c, `select cr.name container, ct.code type, r.request_number request, r.request_date date, r.name subject, r.damage_count damages,
      rr.repair_request_number repair, rr.total_cost cost, coalesce(rr.state, r.state) state from maintenance_request r join container_registry cr on cr.id = r.container_id
      left join freight_container_type ct on ct.id = cr.container_type_id left join maintenance_repair_request rr on rr.request_id = r.id
      where r.request_date between $1 and $2 and ($3::int is null or r.container_id = $3) order by r.request_date desc`, [from(p), to(p), id(p.container_id)]),
  },
  invoice_analysis: {
    title: 'Invoice Analysis', filters: range,
    columns: [t('month', 'Month'), t('type', 'Type'), n('count', '#'), m('untaxed', 'Untaxed'), m('tax', 'Tax'), m('total', 'Total'), m('residual', 'Due')],
    run: (c, p) => all(c, `select to_char(invoice_date, 'YYYY-MM') as month, move_type as type, count(*)::int count, sum(amount_untaxed) untaxed, sum(amount_tax) tax, sum(amount_total) total, sum(amount_residual) residual
      from account_move where state = 'posted' and move_type <> 'entry' and invoice_date between $1 and $2 group by 1, 2 order by 1, 2`, [from(p), to(p)]),
  },
  product_margins: {
    title: 'Product Margins', filters: range,
    columns: [t('product', 'Charge'), m('sale_qty', 'Sold Qty'), m('sales', 'Sales'), m('purchase_qty', 'Purchased Qty'), m('purchases', 'Purchases'), m('margin', 'Margin')],
    run: async (c, p) => withTotals((await all(c, `select pr.name product,
      sum(l.quantity) filter (where m.move_type = 'out_invoice') sale_qty, coalesce(sum(l.price_subtotal * m.currency_exchange_rate) filter (where m.move_type = 'out_invoice'), 0) - coalesce(sum(l.price_subtotal * m.currency_exchange_rate) filter (where m.move_type = 'out_refund'), 0) sales,
      sum(l.quantity) filter (where m.move_type = 'in_invoice') purchase_qty, coalesce(sum(l.price_subtotal * m.currency_exchange_rate) filter (where m.move_type = 'in_invoice'), 0) - coalesce(sum(l.price_subtotal * m.currency_exchange_rate) filter (where m.move_type = 'in_refund'), 0) purchases
      from account_invoice_line l join account_move m on m.id = l.move_id join product_product pr on pr.id = l.product_id
      where ${MARGIN_STATE[p.invoice_state ?? ''] ?? MARGIN_STATE.open_paid} and m.invoice_date between $1 and $2 group by 1 order by 1`, [from(p), to(p)])).map((r) => ({ ...r, margin: Number(r.sales) - Number(r.purchases) })), ['sales', 'purchases', 'margin'], 'Total', 'product'),
  },
  balance_sheet: {
    title: 'Balance Sheet', filters: [{ name: 'date_to', label: 'As of', type: 'date' }], columns: [t('code', 'Code'), t('name', 'Account'), m('amount', 'Balance')],
    async run(c, p) {
      const rows = await statement(c, BS_GROUPS, null, to(p));
      const earnings = Number((await one(c, `select -coalesce(sum(l.balance),0) v from account_move_line l join account_account a on a.id = l.account_id
        where ${POSTED} and a.account_type in ('income','income_other','expense','expense_direct_cost','expense_depreciation','equity_unaffected') and l.date <= $1`, [to(p)]))!.v);
      rows.push({ _style: 'group', name: 'Current Year Earnings', amount: Math.round(earnings * 100) / 100 });
      const g = (name: string) => Number(rows.find((r) => r._style === 'group' && r.name === name)?.amount ?? 0);
      rows.push({ _style: 'total', name: 'Total Assets', amount: g('Current Assets') + g('Non-current Assets') });
      rows.push({ _style: 'total', name: 'Total Liabilities + Equity', amount: Math.round((g('Current Liabilities') + g('Non-current Liabilities') + g('Equity') + earnings) * 100) / 100 });
      return rows;
    },
  },
  profit_loss: {
    title: 'Profit & Loss', filters: range, columns: [t('code', 'Code'), t('name', 'Account'), m('amount', 'Amount')],
    async run(c, p) {
      const rows = await statement(c, PL_GROUPS, from(p), to(p));
      const g = (name: string) => Number(rows.find((r) => r._style === 'group' && r.name === name)?.amount ?? 0);
      const gross = g('Revenue') - g('Cost of Revenue');
      rows.push({ _style: 'total', name: 'Gross Profit', amount: gross });
      rows.push({ _style: 'total', name: 'Net Profit', amount: Math.round((gross + g('Other Income') - g('Expenses') - g('Depreciation')) * 100) / 100 });
      return rows;
    },
  },
  customer_due: {
    title: 'Customer Due Report', filters: [{ name: 'date_to', label: 'As of', type: 'date' }, partnerF('Customer')],
    columns: [t('customer', 'Customer'), t('invoice', 'Invoice'), t('job', 'Job'), d('invoice_date', 'Date'), d('due', 'Due Date'), n('overdue', 'Days Overdue'), m('total', 'Total'), m('residual', 'Due')],
    run: async (c, p) => withTotals(await all(c, `select pa.name customer, m.name invoice, j.name job, m.invoice_date, m.invoice_date_due due, greatest(0, $1::date - m.invoice_date_due) overdue,
      m.amount_total total, m.amount_residual residual from account_move m join res_partner pa on pa.id = m.partner_id left join nvocc_service_job j on j.id = m.nvocc_service_job_id
      where m.state = 'posted' and m.move_type = 'out_invoice' and m.amount_residual > 0.005 and m.invoice_date <= $1 and ($2::int is null or m.partner_id = $2) order by pa.name, m.invoice_date_due`,
      [to(p), id(p.partner_id)]), ['total', 'residual'], 'Total', 'customer'),
  },
  invoices_vessel_voyage: {
    title: 'Invoices List: Vessel/Voyage wise', filters: [{ name: 'vessel_id', label: 'Vessel', type: 'm2o', relation: 'freight.vessel' }, { name: 'voyage_id', label: 'Voyage', type: 'm2o', relation: 'freight.voyage' }, ...range],
    columns: [t('vessel', 'Vessel'), t('voyage', 'Voyage'), t('invoice', 'Number'), t('type', 'Type'), d('date', 'Date'), t('partner', 'Partner'), t('job', 'Job'), m('total', 'Total'), m('residual', 'Due'), t('state', 'Payment')],
    run: async (c, p) => withTotals(await all(c, `select v.name vessel, vo.name voyage, m.name invoice, m.move_type type, m.invoice_date date, pa.name partner, j.name job, m.amount_total_signed total, m.amount_residual residual, m.payment_state state
      from account_move m left join freight_vessel v on v.id = m.vessel_id left join freight_voyage vo on vo.id = m.voyage_id left join res_partner pa on pa.id = m.partner_id left join nvocc_service_job j on j.id = m.nvocc_service_job_id
      where m.state = 'posted' and m.move_type <> 'entry' and ($1::int is null or m.vessel_id = $1) and ($2::int is null or m.voyage_id = $2) and m.invoice_date between $3 and $4 order by v.name, vo.name, m.invoice_date`,
      [id(p.vessel_id), id(p.voyage_id), from(p), to(p)]), ['total', 'residual'], 'Total', 'vessel'),
  },
  bank_ledger: {
    title: 'Bank Ledger Report: Detailed', filters: [...range, { name: 'journal_id', label: 'Bank/Cash Journal', type: 'm2o', relation: 'account.journal', domain: [['type', 'in', ['bank', 'cash']]] }],
    columns: ledgerCols,
    run: (c, p) => ledger(c, p, `and a.account_type = 'asset_cash' and ($1::int is null or l.account_id = (select default_account_id from account_journal where id = $1))`, [id(p.journal_id)], 'account'),
  },
  tax_report: {
    title: 'Tax Report', filters: range, columns: [t('tax', 'Tax'), t('type', 'Type'), m('base', 'Base'), m('amount', 'Tax Amount')],
    run: (c, p) => all(c, `select t.name tax, t.type_tax_use type,
      coalesce((select sum(il.price_subtotal * mv.currency_exchange_rate * case when mv.move_type like '%refund' then -1 else 1 end) from account_invoice_line il join rel_account_invoice_line_tax_ids r on r.a = il.id
        join account_move mv on mv.id = il.move_id where r.b = t.id and mv.state = 'posted' and mv.date between $1 and $2), 0) base,
      coalesce((select sum(abs(l.balance) * case when mv.move_type like '%refund' then -1 else 1 end) from account_move_line l join account_move mv on mv.id = l.move_id where l.tax_line_id = t.id and ${POSTED} and l.date between $1 and $2), 0) amount
      from account_tax t order by t.type_tax_use, t.name`, [from(p), to(p)]),
  },
  general_ledger: {
    title: 'General Ledger', filters: [...range, { name: 'account_id', label: 'Account', type: 'm2o', relation: 'account.account' }], columns: ledgerCols,
    run: (c, p) => ledger(c, p, `and ($1::int is null or l.account_id = $1)`, [id(p.account_id)], 'account'),
  },
  partner_ledger: {
    title: 'Partner Ledger', filters: [...range, partnerF(), { name: 'account_type', label: 'Accounts', type: 'sel', options: [['asset_receivable', 'Receivable'], ['liability_payable', 'Payable']] }], columns: ledgerCols,
    run: (c, p) => ledger(c, p, `and a.account_type = any($1) and ($2::int is null or l.partner_id = $2)`, [p.account_type ? [p.account_type] : ['asset_receivable', 'liability_payable'], id(p.partner_id)], 'partner'),
  },
  customer_soa: {
    title: 'Customer Statement Of Account', filters: [...range, { ...partnerF('Customer'), required: true }], columns: ledgerCols,
    run: (c, p) => { if (!p.partner_id) throw new UserError('Choose a customer'); return ledger(c, p, `and a.account_type = 'asset_receivable' and l.partner_id = $1`, [id(p.partner_id)], 'partner'); },
  },
  trial_balance: {
    title: 'Trial Balance', filters: range,
    columns: [t('code', 'Code'), t('name', 'Account'), m('opening', 'Opening'), m('debit', 'Debit'), m('credit', 'Credit'), m('closing', 'Closing')],
    run: async (c, p) => withTotals(await all(c, `select a.code, a.name, coalesce(sum(l.balance) filter (where l.date < $1), 0) opening,
      coalesce(sum(l.debit) filter (where l.date between $1 and $2), 0) debit, coalesce(sum(l.credit) filter (where l.date between $1 and $2), 0) credit, coalesce(sum(l.balance) filter (where l.date <= $2), 0) closing
      from account_account a join account_move_line l on l.account_id = a.id and ${POSTED} group by a.id, a.code, a.name having sum(abs(l.balance)) filter (where l.date <= $2) > 0 order by a.code`, [from(p), to(p)]),
      ['opening', 'debit', 'credit', 'closing'], 'Total', 'name'),
  },
  balance_confirmation: {
    title: 'Balance Confirmation Report', filters: [{ name: 'date_to', label: 'As of', type: 'date' }, partnerF()],
    columns: [t('partner', 'Partner'), t('code', 'Customer Code'), m('receivable', 'Receivable'), m('payable', 'Payable'), m('net', 'Net Balance')],
    run: async (c, p) => withTotals(await all(c, `select p.name partner, p.customer_code code, coalesce(sum(l.balance) filter (where a.account_type = 'asset_receivable'), 0) receivable,
      coalesce(-sum(l.balance) filter (where a.account_type = 'liability_payable'), 0) payable, coalesce(sum(l.balance), 0) net
      from account_move_line l join account_account a on a.id = l.account_id join res_partner p on p.id = l.partner_id
      where ${POSTED} and a.account_type in ('asset_receivable','liability_payable') and l.date <= $1 and ($2::int is null or l.partner_id = $2) group by p.id, p.name, p.customer_code having abs(sum(l.balance)) > 0.005 order by p.name`,
      [to(p), id(p.partner_id)]), ['receivable', 'payable', 'net'], 'Total', 'partner'),
  },
  aged_receivable: { title: 'Aged Receivable', filters: [{ name: 'date_to', label: 'As of', type: 'date' }, partnerF()], columns: agedCols, run: (c, p) => aged(c, p, 'asset_receivable') },
  aged_payable: { title: 'Aged Payable', filters: [{ name: 'date_to', label: 'As of', type: 'date' }, partnerF()], columns: agedCols, run: (c, p) => aged(c, p, 'liability_payable') },
  opening_balance: {
    title: 'Opening Balance of Chart of Account', filters: [], columns: [t('code', 'Code'), t('name', 'Account'), t('type', 'Type'), m('opening_debit', 'Opening Debit'), m('opening_credit', 'Opening Credit')],
    run: async (c) => withTotals(await all(c, `select code, name, account_type type, coalesce(opening_debit,0) opening_debit, coalesce(opening_credit,0) opening_credit from account_account order by code`), ['opening_debit', 'opening_credit'], 'Total', 'name'),
  },
};
REPORTS.principal_soa = { ...REPORTS.principal_soa_ops, title: 'Accounting: Principal SOA Report' };

// ---------------- report wizards: same fields, labels and required marks as the source's wizards ----------------
const fromTo: Filter[] = [{ name: 'date_from', label: 'From Date', type: 'date', required: true }, { name: 'date_to', label: 'To Date', type: 'date', required: true }];
const m2o = (name: string, label: string, relation: string, required = false, domain?: unknown[]): Filter => ({ name, label, type: 'm2o', relation, required, domain });
const sel = (name: string, label: string, options: [string, string][], required = false): Filter => ({ name, label, type: 'sel', options, required });
const vesselVoyage = [m2o('vessel_id', 'Vessel', 'freight.vessel', true), m2o('voyage_id', 'Voyage', 'freight.voyage', true)];
REPORTS.product_margins.filters = [range[0], range[1], sel('invoice_state', 'Invoice State', [['paid', 'Paid'], ['open_paid', 'Open and Paid'], ['draft_open_paid', 'Draft, Open and Paid']], true)];
REPORTS.principal_soa.filters = [...fromTo, ...vesselVoyage, m2o('sale_agent_id', 'Sales Agent', 'res.users'), sel('shipment_type', 'Shipment Type', [['import', 'Import'], ['export', 'Export'], ['all', 'All']], true)];
REPORTS.customer_due = {
  ...REPORTS.customer_due,
  filters: [{ name: 'date_to', label: 'To Date', type: 'date', required: true }, sel('due_status', 'Status', [['overdue', 'Overdue'], ['non_overdue', 'Non Overdue']]),
    sel('invoice_date_for', 'Invoice/Due Dates', [['invoice_date', 'Invoice Date'], ['due_date', 'Due Date']]), m2o('company_id', 'Company', 'res.company', true),
    m2o('partner_id', 'Customer', 'res.partner'), m2o('user_id', 'Salesman', 'res.users')],
  run: async (c, p) => withTotals(await all(c, `select pa.name customer, m.name invoice, j.name job, m.invoice_date, m.invoice_date_due due, greatest(0, $1::date - m.invoice_date_due) overdue,
      m.amount_total total, m.amount_residual residual from account_move m join res_partner pa on pa.id = m.partner_id left join nvocc_service_job j on j.id = m.nvocc_service_job_id
      where m.state = 'posted' and m.move_type = 'out_invoice' and m.amount_residual > 0.005 and (case when $3 = 'due_date' then m.invoice_date_due else m.invoice_date end) <= $1
        and ($2::int is null or m.partner_id = $2) and ($4::text is null or ($4 = 'overdue') = (m.invoice_date_due < $1)) and ($5::int is null or m.company_id = $5) and ($6::int is null or m.invoice_user_id = $6)
      order by pa.name, m.invoice_date_due`,
    [to(p), id(p.partner_id), p.invoice_date_for || 'invoice_date', p.due_status || null, id(p.company_id), id(p.user_id)]), ['total', 'residual'], 'Total', 'customer'),
};
REPORTS.invoices_vessel_voyage = {
  ...REPORTS.invoices_vessel_voyage,
  filters: [...fromTo, ...vesselVoyage, m2o('partner_id', 'Party Name', 'res.partner'), sel('invoice_status', 'Invoice Status', [['all', 'All'], ['draft', 'Draft'], ['posted', 'Posted']]),
    m2o('sale_agent_id', 'Sales Agent', 'res.users')],
  run: async (c, p) => withTotals(await all(c, `select v.name vessel, vo.name voyage, m.name invoice, m.move_type type, m.invoice_date date, pa.name partner, j.name job, m.amount_total_signed total, m.amount_residual residual, m.payment_state state
      from account_move m left join freight_vessel v on v.id = m.vessel_id left join freight_voyage vo on vo.id = m.voyage_id left join res_partner pa on pa.id = m.partner_id left join nvocc_service_job j on j.id = m.nvocc_service_job_id
      where m.state = any($5::text[]) and m.move_type <> 'entry' and ($1::int is null or m.vessel_id = $1) and ($2::int is null or m.voyage_id = $2) and m.invoice_date between $3 and $4
        and ($6::int is null or m.partner_id = $6) and ($7::int is null or m.invoice_user_id = $7) order by v.name, vo.name, m.invoice_date`,
    [id(p.vessel_id), id(p.voyage_id), from(p), to(p), !p.invoice_status || p.invoice_status === 'all' ? ['draft', 'posted'] : [p.invoice_status], id(p.partner_id), id(p.sale_agent_id)]), ['total', 'residual'], 'Total', 'vessel'),
};
REPORTS.bank_ledger = {
  ...REPORTS.bank_ledger,
  filters: [...fromTo, m2o('account_id', 'Account', 'account.account', true, [['account_type', '=', 'asset_cash']])],
  run: (c, p) => ledger(c, p, `and a.account_type = 'asset_cash' and ($1::int is null or l.account_id = $1)`, [id(p.account_id)], 'account'),
};
// Reporting › Finance Reports › Accounting: Tax Report (the source's tax payment wizard: dates + partner)
REPORTS.tax_payment = {
  title: 'Accounting: Tax Report', filters: [...fromTo, m2o('partner_id', 'Partner', 'res.partner', true)],
  columns: [t('invoice', 'Number'), d('date', 'Date'), t('partner', 'Partner'), t('type', 'Type'), m('untaxed', 'Untaxed Amount'), m('tax', 'Tax'), m('total', 'Total')],
  run: async (c, p) => withTotals(await all(c, `select m.name invoice, m.invoice_date date, pa.name partner, m.move_type type, m.amount_untaxed untaxed, m.amount_tax tax, m.amount_total total
      from account_move m join res_partner pa on pa.id = m.partner_id where m.state = 'posted' and m.move_type <> 'entry' and m.invoice_date between $1 and $2 and ($3::int is null or m.partner_id = $3)
      order by m.invoice_date, m.name`, [from(p), to(p), id(p.partner_id)]), ['untaxed', 'tax', 'total'], 'Total', 'invoice'),
};
REPORTS.balance_confirmation.filters = [{ name: 'date_to', label: 'Date', type: 'date', required: true }, m2o('partner_id', 'Partner', 'res.partner', true)];


export async function runReport(c: Db, name: string, params: Params, ctx: Ctx) {
  const r = REPORTS[name];
  if (!r) throw new UserError(`Unknown report ${name}`);
  if (!ctx.admin && !(await one(c, `select 1 from model_access_config a join rel_res_users_groups_id ug on ug.b = a.group_id where ug.a = $1 and a.model = 'account.move' and a.perm_read`, [ctx.uid]))) {
    throw Object.assign(new UserError('Access denied: reports'), { status: 403 });
  }
  for (const f of r.filters) if (f.required && !params[f.name]) return { name, title: r.title, filters: r.filters, columns: r.columns, rows: [] };
  return { name, title: r.title, filters: r.filters, columns: r.columns, rows: await r.run(c, params, ctx) };
}
