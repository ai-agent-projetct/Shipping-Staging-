/**
 * Accounting parity: search panels (Filters / Group By), header and smart buttons, captured read-only
 * from the source app's Accounting views (load_views on each Accounting menu action).
 */
import { extend, models, type Button, type SearchFilter } from '../meta.ts';

type Dom = [string, string, unknown][];
const F = (label: string, domain: Dom): SearchFilter => ({ label, domain });
const D = (label: string, date: string): SearchFilter => ({ label, date });
const G = (label: string, field: string) => ({ label, field });
const B = (name: string, label: string, extra: Partial<Button> = {}): Button => ({ name, label, ...extra });
const set = (name: string, v: Partial<(typeof models)[string]>) => Object.assign(models[name], v);

extend('account.account', { internal_group: '~sel:asset=Asset,liability=Liability,equity=Equity,income=Income,expense=Expense,off_balance=Off Balance|Internal Group' });
extend('res.partner', { customer_rank: 'int|Customer Rank@0', supplier_rank: 'int|Supplier Rank@0' });

set('account.journal', {
  filters: [F('Sales', [['type', '=', 'sale']]), F('Purchases', [['type', '=', 'purchase']]), F('Liquidity', [['type', 'in', ['cash', 'bank']]]),
    F('Miscellaneous', [['type', 'not in', ['sale', 'purchase', 'cash', 'bank']]])],
  smart: [{ label: 'Journal Entries', model: 'account.move', field: 'journal_id' }],
});

// account.move: the source's "Paid" also counts In Payment. ponytail: its "Ex. Rate" group-by is skipped (numeric field, not groupable here).
const mv = models['account.move'];
mv.filters = mv.filters!.map((f) => (f.label === 'Paid' ? F('Paid', [['state', '=', 'posted'], ['payment_state', 'in', ['in_payment', 'paid']]]) : f));

models['account.payment'].groupbys = models['account.payment'].groupbys!.map((g) => (g.field === 'payment_method_line_id' ? G('Payment Method Line', g.field) : g));

set('product.product', {
  filters: [F('Services', [['detailed_type', '=', 'service']]), F('Products', [['detailed_type', 'in', ['consu', 'product']]]),
    F('Can be Sold', [['sale_ok', '=', true]]), F('Can be Purchased', [['purchase_ok', '=', true]])],
  groupbys: [G('Product Type', 'detailed_type'), G('Product Category', 'categ_id')],
});
set('product.category', { smart: [{ label: 'Products', model: 'product.product', field: 'categ_id' }] });

const pf = models['res.partner'].filters!;
pf.splice(pf.findIndex((f) => f.label === 'Individuals') + 1, 0, F('Customer Invoices', [['customer_rank', '>', 0]]), F('Vendor Bills', [['supplier_rank', '>', 0]]));

set('account.move.line', {
  filters: [F('Unposted', [['parent_state', '=', 'draft']]), F('Posted', [['parent_state', '=', 'posted']]), F('To Check', [['move_id.to_check', '=', true]]),
    F('Unreconciled', [['reconciled', '=', false], ['balance', '!=', 0], ['account_id.reconcile', '=', true]]),
    F('Sales', [['journal_id.type', '=', 'sale']]), F('Purchases', [['journal_id.type', '=', 'purchase']]), F('Bank', [['journal_id.type', '=', 'bank']]),
    F('Cash', [['journal_id.type', '=', 'cash']]), F('Miscellaneous', [['journal_id.type', '=', 'general']]),
    F('Payable', [['account_id.account_type', '=', 'liability_payable']]), F('Receivable', [['account_id.account_type', '=', 'asset_receivable']]), D('Date', 'date')],
  groupbys: [G('Journal Entry', 'move_id'), G('Account', 'account_id'), G('Partner', 'partner_id'), G('Journal', 'journal_id'), G('Date', 'date:month')],
});

const grp = (g: string) => [['internal_group', '=', g]] as Dom;
set('account.account', {
  filters: [F('Receivable Accounts', [['account_type', '=', 'asset_receivable']]), F('Payable Accounts', [['account_type', '=', 'liability_payable']]),
    F('Equity', grp('equity')), F('Assets', grp('asset')), F('Liability', grp('liability')), F('Income', grp('income')), F('Expenses', grp('expense')),
    F('Active Account', [['deprecated', '=', false]])],
  groupbys: [G('Account Group', 'internal_group'), G('Account Type', 'account_type')],
});

set('account.tax', {
  filters: [F('Sale', [['type_tax_use', '=', 'sale']]), F('Purchase', [['type_tax_use', '=', 'purchase']]), F('Services', [['tax_scope', '=', 'service']]),
    F('Goods', [['tax_scope', '=', 'consu']]), F('Active', [['active', '=', true]]), F('Inactive', [['active', '=', false]])],
  groupbys: [G('Company', 'company_id'), G('Tax Type', 'type_tax_use'), G('Tax Scope', 'tax_scope')],
});
set('res.currency', { filters: [F('Active', [['active', '=', true]]), F('Inactive', [['active', '=', false]])] });
set('account.reconcile.model', { filters: [F('Auto Reconcile', [['auto_reconcile', '=', true]])] });
set('account.type.sequence', { groupbys: [G('Account Type', 'account_type_id'), G('Company', 'company_id')] });
set('payment.acquirer', { groupbys: [G('Provider', 'provider'), G('State', 'state'), G('Company', 'company_id')] });
set('account.analytic.line', {
  filters: [D('Date', 'date')],
  groupbys: [G('Analytic Account', 'account_id'), G('Date', 'date:month'), G('Financial Account', 'general_account_id'), G('Product', 'product_id'), G('Partner', 'partner_id')],
});
set('account.analytic.account', { groupbys: [G('Associated Partner', 'partner_id')] });
set('account.analytic.default', { groupbys: [G('User', 'user_id'), G('Partner', 'partner_id'), G('Product', 'product_id'), G('Analytic Account', 'analytic_id'), G('Company', 'company_id')] });

// ---------------- header / smart buttons ----------------
set('account.asset', {
  buttons: [B('action_confirm', 'Confirm', { states: ['draft'], primary: true }), B('action_compute_board', 'Compute', { states: ['draft'], primary: true }),
    B('action_set_to_draft', 'Set to Draft', { states: ['running'], primary: true })],
  smart: [{ label: 'Posted Entries', model: 'account.move', field: 'depreciation_id', domain: [['state', '=', 'posted']] }],
});
const tc = models['account.transfer.config'], tcb = (n: string) => tc.buttons!.find((b) => b.name === n)!;
tc.buttons = [tcb('action_activate'), { ...tcb('action_run'), label: 'Compute Transfer' }, tcb('action_disable')];
set('account.cheque.book', { buttons: [B('action_reset_to_draft', 'Reset to Draft', { states: ['confirm'] }), B('action_confirm', 'Confirm', { states: ['draft'] })] });
const soa = models['account.principal.soa.summary'], soab = (n: string) => soa.buttons!.find((b) => b.name === n)!;
soa.buttons = [B('download_excel', 'Download Excel', { states: ['generated'], primary: true, print: 'principal_soa' }), soab('action_generate'), soab('action_draft')];
soa.prints = soa.prints!.filter((p) => p.name !== 'principal_soa');

// ---------------- filter groups (separators in the source's search views): OR inside a group, AND across groups ----------------
const grouped = (model: string, groups: string[][]) => {
  for (const f of models[model].filters ?? []) { const g = groups.findIndex((labels) => labels.includes(f.label)); if (g >= 0) f.group = String(g); }
};
grouped('account.move', [['My Invoices'], ['Draft', 'Posted', 'Cancelled'], ['To Check'], ['Unpaid', 'Paid', 'Overdue']]);
grouped('account.payment', [['Customer Payments', 'Vendor Payments', 'Transfers'], ['Draft', 'Posted'], ['Sent']]);
grouped('res.partner', [['Companies', 'Individuals'], ['Customer Invoices', 'Vendor Bills'], ['Principals']]);
grouped('account.move.line', [['Unposted', 'Posted'], ['To Check'], ['Unreconciled'], ['Sales', 'Purchases', 'Bank', 'Cash', 'Miscellaneous'], ['Payable', 'Receivable']]);
grouped('product.product', [['Services', 'Products'], ['Can be Sold', 'Can be Purchased']]);
grouped('account.account', [['Receivable Accounts', 'Payable Accounts'], ['Equity', 'Assets', 'Liability', 'Income', 'Expenses'], ['Active Account']]);
grouped('account.tax', [['Sale', 'Purchase'], ['Services', 'Goods'], ['Active', 'Inactive']]);

// ---------------- journals on the dashboard; journal-entry fields shown per journal ----------------
extend('account.journal', { color: 'int|Color Index@0', show_on_dashboard: 'bool|Show journal on dashboard@true' });
models['account.journal'].order = 'sequence, type, code';
models['account.journal'].filters = [F('Favorites', [['show_on_dashboard', '=', true]]), ...models['account.journal'].filters!];
extend('account.move', { is_expenses_journal: '~bool|Expenses Journal' });
extend('account.bank.statement.line', { move_id: '~m2o:account.move|Journal Entry' });
{
  const f = models['account.move'].fields, exp = ['is_expenses_journal', '!=', true];
  f.source_number.invisible = [exp];
  Object.assign(f.transaction_type, { invisible: [exp], widget: 'radio', default: 'bank', label: 'Transaction Type' });
  for (const [k, label] of [['cheque_number', 'Cheque number'], ['cheque_date', 'Cheque Date']]) Object.assign(f[k], { invisible: ['|', exp, ['transaction_type', '!=', 'bank']], label });
}

// ---------------- invoice / bill lists (the source's account.move tree): per-type columns, badges, signed amounts ----------------
extend('account.move', {
  company_currency_id: '~m2o:res.currency|Company Currency', amount_untaxed_signed: '~money|Tax Excluded', amount_tax_signed: '~money|Tax',
  amount_total_in_currency_signed: '~money|Total in Currency', source_from: '~sel:advance=Advance Rent,detention=Detention,security_deposit=Security Deposit|Tag',
});
{
  const mo = models['account.move'], f = mo.fields;
  f.invoice_date_due.widget = 'remaining_days';
  Object.assign(f.payment_state, { widget: 'badge', decorations: { not_paid: 'danger', partial: 'warning', in_payment: 'warning', paid: 'success', reversed: 'success' } });
  Object.assign(f.state, { decorations: { posted: 'success', draft: 'info' } });
  f.source_from.widget = 'badge';
  f.amount_total_signed.label = 'Total';
  mo.rowDecoration = { field: 'state', values: { draft: 'info', cancel: 'muted' } };
  mo.activity = true; mo.activityAfter = 'invoice_date_due'; mo.upload = true;
  const amounts = ['company_currency_id', 'amount_untaxed_signed', 'amount_total_signed', 'currency_id', 'amount_total_in_currency_signed', 'source_from', 'payment_state', 'state'];
  const inv = { cols: ['partner_id', 'charge_service_job_ids', 'invoice_date', 'invoice_date_due', ...amounts], labels: { partner_id: 'Customer', invoice_date: 'Invoice Date', charge_service_job_ids: 'Service Job' } };
  const bill = { cols: inv.cols, labels: { partner_id: 'Vendor', invoice_date: 'Bill Date', charge_service_job_ids: 'Service Job' } };
  mo.listCtx = { key: 'move_type', lists: { out_invoice: inv, out_refund: inv, out_receipt: inv, in_invoice: bill, in_refund: bill, in_receipt: bill } };
}

// ---------------- account.move form: what invoices vs journal entries show (the source's attrs invisible) ----------------
extend('account.move', { hbl_number: '~char|HBL Number' });
{
  const mo = models['account.move'], f = mo.fields;
  const INV = ['out_invoice', 'out_refund', 'in_invoice', 'in_refund', 'out_receipt', 'in_receipt'], entry = ['move_type', '=', 'entry'];
  const inv: Record<string, unknown[]> = {
    move_type: [entry], partner_id: [entry], payment_reference: [entry], invoice_date: [entry], invoice_payment_term_id: [entry],
    currency_id: [entry], currency_exchange_rate: [entry], label: [entry], hbl_number: [entry],
    partner_bank_id: [['move_type', 'not in', ['in_invoice', 'in_refund', 'in_receipt']]],
    is_terminal_bill: ['|', ['state', '!=', 'draft'], ['move_type', '!=', 'in_invoice']],
    shipment_type_ids: [['is_terminal_bill', '=', false]], vessel_id: [['is_terminal_bill', '!=', true]], voyage_id: [['is_terminal_bill', '!=', true]],
    charge_service_job_ids: ['|', entry, ['add_charges_from', '=', false]],
    principal_id: [['add_from', '!=', 'container_wise']],
    add_charges_from: [['move_type', 'not in', ['out_invoice', 'in_invoice']]],
    add_from: ['|', '|', ['add_from', '!=', 'container_wise'], ['move_type', 'not in', ['in_invoice', 'out_invoice']], ['is_terminal_bill', '=', true]],
    invoice_vendor_bill_id: ['|', ['state', '!=', 'draft'], ['move_type', '!=', 'in_invoice']],
    adjusted_move_id: [['move_type', '!=', 'out_invoice']],
    date: [['move_type', 'in', ['out_invoice', 'out_refund', 'out_receipt']]],
    invoice_date_due: ['|', ['invoice_payment_term_id', '!=', false], entry],
  };
  for (const [k, d] of Object.entries(inv)) if (f[k]) f[k].invisible = d;
  f.date.label = 'Accounting Date';
  const form = mo.form!;
  form.sections = form.sections.map((s) => ({ ...s, fields: s.fields.filter((x) => x !== 'nvocc_service_job_id').flatMap((x) => (x === 'label' ? ['label', 'hbl_number'] : [x])) }));
  const tab = (t: string) => form.tabs!.find((x) => x.title === t);
  if (tab('Invoice Lines')) tab('Invoice Lines')!.invisible = [entry];
  for (const b of mo.buttons ?? []) if (b.name === 'action_cancel') b.invisible = ['|', '|', ['id', '=', false], ['state', '!=', 'draft'], ['move_type', b.label === 'Cancel Entry' ? '!=' : '=', 'entry']];
  void INV;
}
{
  const mo = models['account.move'], form = mo.form!, entry = ['move_type', '=', 'entry'];
  Object.assign(mo, { titleTop: 'move_type', titleTopLabel: true, titleDraft: 'Draft' });
  form.sections = form.sections.map((s) => ({ ...s, fields: s.fields.filter((x) => x !== 'move_type') }));
  const totals = form.sections.find((s) => s.title === 'Totals'); if (totals) totals.invisible = [entry];
  // Remarks sits under the header fields, as in the source
  const at = form.sections.findIndex((s) => s.title === 'Totals');
  form.sections.splice(at < 0 ? form.sections.length : at, 0, { fields: ['auto_remarks'], cols: 1 });
  for (const t of form.tabs!) t.fields = t.fields.filter((x) => x !== 'auto_remarks');
  const tab = (t: string) => form.tabs!.find((x) => x.title === t);
  if (tab('Detention Adjustment')) tab('Detention Adjustment')!.invisible = [['source_from', '!=', 'detention']];
  if (tab('Security Deposit Adjustment')) tab('Security Deposit Adjustment')!.invisible = ['|', ['move_type', '!=', 'out_invoice'], ['source_from', '=', 'security_deposit']];
  mo.fields.line_ids.cols = ['account_id', 'partner_id', 'name', 'analytic_tag_ids', 'currency_id', 'debit', 'credit', 'tax_ids'];
  mo.fields.auto_remarks.label = 'Remarks';
}
{
  const f = models['account.move'].fields, OUT = ['out_invoice', 'out_refund', 'out_receipt'], IN = ['in_invoice', 'in_refund', 'in_receipt'];
  const by = (o: string, i: string) => Object.fromEntries([...OUT.map((t) => [t, o]), ...IN.map((t) => [t, i])]);
  f.partner_id.labelBy = ['move_type', by('Customer', 'Vendor')];
  f.invoice_date.labelBy = ['move_type', by('Invoice Date', 'Bill Date')];
  f.ref.labelBy = ['move_type', by('Reference', 'Bill Reference')];
  f.ref.invisible = [['move_type', 'in', ['out_invoice', 'out_refund']]];
  f.adjusted_move_id.invisible = [['source_from', '!=', 'detention']];
  const sd = models['account.move'].form!.tabs!.find((t) => t.title === 'Security Deposit Adjustment');
  if (sd) sd.invisible = ['|', '|', ['move_type', '!=', 'out_invoice'], ['source_from', '=', 'security_deposit'], ['is_import_invoice', '=', false]];
  f.invoice_line_ids.cols = ['nvocc_service_job_id', 'product_id', 'name', 'account_id', 'container_registry_id', 'analytic_account_id', 'quantity', 'price_unit', 'tax_ids', 'price_subtotal'];
}
{
  const mo = models['account.move'], f = mo.fields;
  for (const k of ['amount_untaxed_signed', 'amount_tax_signed', 'amount_total_signed']) f[k].currencyField = 'company_currency_id';
  for (const v of Object.values(mo.listCtx!.lists)) v.labels = { ...v.labels, currency_id: 'Invoice Currency' };
  mo.order = 'date desc, name desc, id desc';
}
// smart button "Credit Note" with the credited amount (the source's action_open_credit_notes), next to Payments
models['account.move'].smart = [{ label: 'Payments', model: 'account.payment', field: 'invoice_ids' },
  { label: 'Credit Note', model: 'account.move', field: 'reversed_entry_id', sum: 'amount_total', money: true }];
