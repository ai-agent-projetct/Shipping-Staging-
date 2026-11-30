import { m } from '../meta.ts';

const active = { active: 'bool|Active@true' };
const co = { company_id: 'm2o:res.company' };
export const ACCOUNT_TYPES = 'asset_receivable=Receivable,asset_cash=Bank and Cash,asset_current=Current Assets,asset_non_current=Non-current Assets,asset_prepayments=Prepayments,asset_fixed=Fixed Assets,liability_payable=Payable,liability_credit_card=Credit Card,liability_current=Current Liabilities,liability_non_current=Non-current Liabilities,equity=Equity,equity_unaffected=Current Year Earnings,income=Income,income_other=Other Income,expense=Expenses,expense_depreciation=Depreciation,expense_direct_cost=Cost of Revenue,off_balance=Off-Balance Sheet';
const MOVE_TYPES = 'entry=Journal Entry,out_invoice=Customer Invoice,out_refund=Customer Credit Note,in_invoice=Vendor Bill,in_refund=Vendor Credit Note,out_receipt=Sales Receipt,in_receipt=Purchase Receipt';

m('account.group', 'Account Group', { name: 'char!', code_prefix_start: 'char', code_prefix_end: 'char', parent_id: 'm2o:account.group', ...co }, { order: 'code_prefix_start' });
m('account.account', 'Account', {
  code: 'char!', name: 'char!|Account Name', full_name: '~char|Account', account_type: `sel:${ACCOUNT_TYPES}!|Type`,
  reconcile: 'bool|Allow Reconciliation', currency_id: 'm2o:res.currency|Account Currency', group_id: 'm2o:account.group', tax_ids: 'm2m:account.tax|Default Taxes',
  deprecated: 'bool', is_security_deposit: 'bool|Security Deposit Account', non_trade_payable: 'bool|Non Trade', exclude_from_aged_reports: 'bool',
  opening_debit: 'money', opening_credit: 'money', note: 'text|Internal Notes', ...co,
}, { rec: 'full_name', order: 'code', search: ['code', 'name'], list: ['code', 'name', 'account_type', 'reconcile', 'currency_id', 'group_id'] });
m('account.type.sequence', 'Chart Of Account Sequence', { account_type: `sel:${ACCOUNT_TYPES}!|Account Type`, code: 'char!|Prefix', next_no: 'int@1', ...co }, { rec: 'code', list: ['account_type', 'code', 'next_no'] });

m('account.tax', 'Tax', {
  name: 'char!|Tax Name', type_tax_use: 'sel:sale,purchase,none!@sale|Tax Type', amount_type: 'sel:percent=Percentage of Price,fixed=Fixed!@percent|Tax Computation',
  amount: 'float!@0', price_include: 'bool|Included in Price', account_id: 'm2o:account.account|Tax Account', refund_account_id: 'm2o:account.account|Tax Account on Credit Notes',
  tax_on_payment: 'bool|Withholding Tax (on payment)', description: 'char|Label on Invoices', sequence: 'int@10', ...active, ...co,
}, { list: ['name', 'type_tax_use', 'amount_type', 'amount', 'price_include', 'account_id'] });
m('account.journal', 'Journal', {
  name: 'char!|Journal Name', code: 'char!|Short Code', type: 'sel:sale=Sales,purchase=Purchase,cash,bank,general=Miscellaneous!', default_account_id: 'm2o:account.account|Default Account',
  suspense_account_id: 'm2o:account.account', profit_account_id: 'm2o:account.account', loss_account_id: 'm2o:account.account', currency_id: 'm2o:res.currency',
  bank_account_id: 'm2o:res.partner.bank', refund_sequence: 'bool|Dedicated Credit Note Sequence', is_expenses_journal: 'bool', is_in_hand_journal: 'bool|In Hand Journal',
  report_label: 'char', sequence: 'int@10', ...active, ...co,
}, { search: ['name', 'code'], list: ['name', 'code', 'type', 'default_account_id', 'currency_id'] });
m('account.journal.group', 'Journal Group', { name: 'char!', excluded_journal_ids: 'm2m:account.journal|Excluded Journals', sequence: 'int@10', ...co });
m('account.payment.term', 'Payment Terms', { name: 'char!', days: 'int|Due After (days)@0', note: 'text|Description on Invoice', sequence: 'int@10', ...active, ...co });
m('account.incoterms', 'Incoterm', { name: 'char!', code: 'char!', ...active }, { order: 'code', search: ['code', 'name'], list: ['code', 'name'] });
m('account.fiscal.position', 'Fiscal Position', {
  name: 'char!', country_id: 'm2o:res.country', auto_apply: 'bool|Detect Automatically', note: 'text', sequence: 'int@10',
  tax_ids: 'o2m:account.fiscal.position.tax/position_id|Tax Mapping', ...active, ...co,
});
m('account.fiscal.position.tax', 'Tax Mapping', { position_id: 'm2o:account.fiscal.position!', tax_src_id: 'm2o:account.tax!|Tax on Product', tax_dest_id: 'm2o:account.tax|Tax to Apply' }, { rec: 'tax_src_id', order: 'id' });
m('account.fiscal.year', 'Fiscal Year', { name: 'char!', date_from: 'date!|Start Date', date_to: 'date!|End Date', ...co }, { order: 'date_from desc' });
m('account.cash.rounding', 'Cash Rounding', {
  name: 'char!', rounding: 'float!|Rounding Precision@0.01', strategy: 'sel:biggest_tax=Modify tax amount,add_invoice_line=Add a rounding line@add_invoice_line',
  rounding_method: 'sel:UP,DOWN,HALF-UP@HALF-UP', profit_account_id: 'm2o:account.account', loss_account_id: 'm2o:account.account',
});
m('account.reconcile.model', 'Reconciliation Model', {
  name: 'char!', rule_type: 'sel:writeoff_button=Button to generate counterpart entry,invoice_matching=Rule to match invoices@writeoff_button|Type',
  match_label: 'char|Label Contains', account_id: 'm2o:account.account|Counterpart Account', label: 'char|Journal Item Label', amount: 'float|Amount (%)@100', sequence: 'int@10', ...co,
});
m('payment.acquirer', 'Payment Acquirer', {
  name: 'char!', provider: 'sel:manual,transfer=Wire Transfer,stripe,paypal@manual', state: 'sel:disabled,enabled,test=Test Mode@disabled', journal_id: 'm2o:account.journal|Payment Journal', ...co,
});
m('invoice.terms.template', 'Invoice Terms & Condition', { name: 'char!', body_html: 'html!|Content' });
m('account.financial.report', 'Account Finance Report', {
  name: 'char!|Report Line', sequence: 'int@10', parent_id: 'm2o:account.financial.report|Parent', report: 'sel:balance_sheet=Balance Sheet,profit_loss=Profit & Loss!',
  account_types: 'char|Account Types (comma separated)', account_ids: 'm2m:account.account|Accounts', sign: 'sel:1=Normal,-1=Reverse@1|Sign',
}, { list: ['report', 'name', 'parent_id', 'account_types', 'sign', 'sequence'] });

// ---------------- Journal entries / invoices ----------------
m('account.move', 'Journal Entry', {
  name: '~char|Number', move_type: `sel:${MOVE_TYPES}!@entry|Type`, state: 'sel:draft,posted,cancel=Cancelled@draft|Status',
  partner_id: 'm2o:res.partner', ref: 'char|Reference', payment_reference: 'char', invoice_date: 'date', date: 'date!|Accounting Date@today',
  invoice_date_due: 'date|Due Date', invoice_payment_term_id: 'm2o:account.payment.term|Payment Terms', journal_id: 'm2o:account.journal!',
  currency_id: 'm2o:res.currency!', currency_exchange_rate: 'float|Ex.Rate@1', invoice_user_id: 'm2o:res.users|Salesperson', team_id: 'm2o:sale.team|Sales Team',
  invoice_origin: 'char|Source Document', source_number: 'char|Source No.', label: 'char', invoice_incoterm_id: 'm2o:account.incoterms|Incoterm',
  fiscal_position_id: 'm2o:account.fiscal.position', partner_bank_id: 'm2o:res.partner.bank|Recipient Bank',
  nvocc_service_job_id: 'm2o:nvocc.service.job|Job', charge_service_job_ids: 'm2m:nvocc.service.job|Jobs (HBL)', vessel_id: 'm2o:freight.vessel', voyage_id: 'm2o:freight.voyage',
  principal_id: 'm2o:res.partner|Principal', shipment_type_ids: 'm2m:shipment.type', is_terminal_bill: 'bool|Terminal Bill', is_import_invoice: 'bool',
  transaction_type: 'sel:bank,cash', cheque_book_id: 'm2o:account.cheque.book', cheque_number: 'char|Cheque No.', cheque_date: 'date',
  deposit_move_id: 'm2o:security.deposit|Security Deposit', depreciation_id: 'm2o:account.asset|Asset', transfer_id: 'm2o:account.transfer.config',
  principal_soa_id: 'm2o:account.principal.soa.summary', reversed_entry_id: '~m2o:account.move|Reversal Of', auto_remarks: 'text|Remarks',
  invoice_line_ids: 'o2m:account.invoice.line/move_id|Invoice Lines', line_ids: 'o2m:account.move.line/move_id|Journal Items',
  amount_untaxed: '~money|Untaxed Amount', amount_tax: '~money|Tax', amount_total: '~money|Total', amount_total_signed: '~money|Total (Company Currency)',
  amount_residual: '~money|Amount Due', payment_state: '~sel:not_paid=Not Paid,partial=Partially Paid,paid,reversed@not_paid|Payment Status',
  invoice_terms_template_id: 'm2o:invoice.terms.template|Terms Template', narration: 'html|Terms and Conditions', ...co,
}, {
  search: ['name', 'ref', 'partner_id', 'payment_reference'],
  list: ['name', 'partner_id', 'invoice_date', 'date', 'invoice_date_due', 'ref', 'nvocc_service_job_id', 'amount_untaxed', 'amount_total', 'amount_residual', 'payment_state', 'state'],
  statusbar: ['draft', 'posted'],
  buttons: [
    { name: 'action_post', label: 'Post', states: ['draft'], primary: true },
    { name: 'action_register_payment', label: 'Register Payment', states: ['posted'], confirm: 'payment', primary: true },
    { name: 'action_reverse', label: 'Add Credit Note / Reverse', states: ['posted'] },
    { name: 'action_draft', label: 'Reset to Draft', states: ['posted', 'cancel'] },
    { name: 'action_cancel', label: 'Cancel', states: ['draft'] },
  ],
  smart: [{ label: 'Payments', model: 'account.payment', field: 'invoice_ids' }, { label: 'Reversals', model: 'account.move', field: 'reversed_entry_id' }],
  prints: [{ name: 'invoice', label: 'Invoice / Bill' }, { name: 'voucher', label: 'Voucher' }],
  form: {
    sections: [
      { fields: ['move_type', 'partner_id', 'ref', 'payment_reference', 'partner_bank_id', 'source_number', 'is_terminal_bill', 'shipment_type_ids', 'vessel_id', 'voyage_id', 'nvocc_service_job_id', 'charge_service_job_ids', 'principal_id'] },
      { fields: ['invoice_date', 'date', 'invoice_date_due', 'invoice_payment_term_id', 'journal_id', 'currency_id', 'currency_exchange_rate', 'label', 'transaction_type', 'cheque_number', 'cheque_date'] },
      { title: 'Totals', fields: ['amount_untaxed', 'amount_tax', 'amount_total', 'amount_total_signed', 'amount_residual', 'payment_state'] },
    ],
    tabs: [
      { title: 'Invoice Lines', fields: ['invoice_line_ids'] },
      { title: 'Journal Items', fields: ['line_ids'] },
      { title: 'Other Info', fields: ['invoice_user_id', 'team_id', 'invoice_origin', 'invoice_incoterm_id', 'fiscal_position_id', 'deposit_move_id', 'reversed_entry_id', 'company_id', 'auto_remarks'] },
      { title: 'Terms & Conditions', fields: ['invoice_terms_template_id', 'narration'] },
    ],
  },
});
m('account.invoice.line', 'Invoice Line', {
  move_id: 'm2o:account.move!', sequence: 'int@10', product_id: 'm2o:product.product|Product / Charge', name: 'char!|Label', account_id: 'm2o:account.account|Account',
  quantity: 'float@1', price_unit: 'float|Price', discount: 'float|Disc.%', tax_ids: 'm2m:account.tax|Taxes', price_subtotal: '~money|Subtotal', price_total: '~money|Total',
  container_registry_id: 'm2o:container.registry|Container #', container_ids: 'm2m:container.registry|Containers', analytic_account_id: 'm2o:account.analytic.account|Analytic',
  nvocc_service_job_id: 'm2o:nvocc.service.job|Job', nvocc_revenue_charge_id: 'm2o:nvocc.revenue.charge', nvocc_cost_charge_id: 'm2o:nvocc.cost.charge',
  nvocc_principal_charge_id: 'm2o:nvocc.principal.charge', nvocc_detention_charge_id: 'm2o:nvocc.detention.charge',
}, { rec: 'name', list: ['product_id', 'name', 'nvocc_service_job_id', 'account_id', 'quantity', 'price_unit', 'discount', 'tax_ids', 'price_subtotal'] });
m('account.move.line', 'Journal Item', {
  move_id: 'm2o:account.move!', account_id: 'm2o:account.account!', partner_id: 'm2o:res.partner', name: 'char|Label',
  debit: 'money@0', credit: 'money@0', balance: '~money', amount_currency: 'money|Amount in Currency', currency_id: 'm2o:res.currency',
  date: '~date', journal_id: '~m2o:account.journal', parent_state: '~sel:draft,posted,cancel', date_maturity: 'date|Due Date',
  amount_residual: '~money|Residual', reconciled: '~bool', tax_line_id: 'm2o:account.tax|Originator Tax', analytic_account_id: 'm2o:account.analytic.account|Analytic',
  nvocc_service_job_id: 'm2o:nvocc.service.job|Job', product_id: 'm2o:product.product', quantity: 'float',
}, {
  rec: 'name', order: 'date desc, id',
  list: ['date', 'move_id', 'account_id', 'partner_id', 'name', 'nvocc_service_job_id', 'debit', 'credit', 'amount_residual', 'reconciled'],
});

m('account.payment', 'Payment', {
  name: '~char|Number', state: 'sel:draft,posted,cancel=Cancelled@draft|Status', payment_type: 'sel:inbound=Receive Money,outbound=Send Money!@inbound',
  partner_type: 'sel:customer,supplier=Vendor!@customer', is_internal_transfer: 'bool|Internal Transfer', partner_id: 'm2o:res.partner',
  amount: 'money!', currency_id: 'm2o:res.currency!', currency_rate: 'float|Ex.Rate', date: 'date!@today', ref: 'char|Memo', journal_id: 'm2o:account.journal!',
  destination_journal_id: 'm2o:account.journal|Destination Journal', invoice_ids: 'm2m:account.move|Invoices to Reconcile',
  withholding_tax_id: 'm2o:account.tax|Withholding Tax', withholding_amount: '~money', cheque_no: 'char|Cheque Number', cheque_date: 'date', cheque_ref: 'char|Cheque Reference',
  cheque_pay_order_no: 'char|Cheque/Pay Order number', payer_id: 'm2o:res.partner|Payer', place_of_collection: 'char',
  move_id: '~m2o:account.move|Journal Entry', pdc_payment_id: 'm2o:pdc.payment|PDC', security_deposit_id: 'm2o:security.deposit', is_security_deposit: 'bool|Security Deposit Payment',
  auto_remarks: 'text|Remarks', ...co,
}, {
  search: ['name', 'ref', 'partner_id', 'cheque_no'],
  list: ['date', 'name', 'journal_id', 'partner_id', 'cheque_pay_order_no', 'cheque_date', 'ref', 'amount', 'currency_id', 'state'],
  statusbar: ['draft', 'posted'],
  buttons: [{ name: 'action_post', label: 'Confirm', states: ['draft'], primary: true }, { name: 'action_draft', label: 'Reset To Draft', states: ['posted', 'cancel'] }, { name: 'action_cancel', label: 'Cancel', states: ['draft'] }],
  prints: [{ name: 'payment_receipt', label: 'Payment Receipt' }],
  form: {
    sections: [
      { fields: ['is_internal_transfer', 'payment_type', 'partner_type', 'partner_id', 'amount', 'currency_id', 'date', 'ref', 'invoice_ids', 'withholding_tax_id', 'withholding_amount'] },
      { fields: ['journal_id', 'destination_journal_id', 'cheque_no', 'cheque_date', 'cheque_ref', 'cheque_pay_order_no', 'payer_id', 'place_of_collection', 'move_id', 'pdc_payment_id', 'security_deposit_id', 'auto_remarks'] },
    ],
  },
});

m('account.bank.statement', 'Bank Statement', {
  name: 'char!|Reference', journal_id: 'm2o:account.journal!', date: 'date!@today', balance_start: 'money|Starting Balance', balance_end_real: 'money|Ending Balance',
  state: 'sel:open=New,posted=Processing,confirm=Validated@open', line_ids: 'o2m:account.bank.statement.line/statement_id|Transactions', ...co,
}, { list: ['date', 'name', 'journal_id', 'balance_start', 'balance_end_real', 'state'], buttons: [{ name: 'action_import', label: 'Import CSV', confirm: 'csv', primary: true }] });
m('account.bank.statement.line', 'Statement Line', {
  statement_id: 'm2o:account.bank.statement!', date: 'date!', payment_ref: 'char!|Label', partner_id: 'm2o:res.partner', ref: 'char|Reference', amount: 'money!',
  is_reconciled: '~bool', payment_id: '~m2o:account.payment|Payment', unique_import_id: 'char|Import ID',
}, { rec: 'payment_ref', order: 'date, id', list: ['date', 'payment_ref', 'partner_id', 'ref', 'amount', 'is_reconciled'],
  buttons: [{ name: 'action_reconcile', label: 'Reconcile', confirm: 'pick:account.move:invoice_ids' }] });
m('account.statement.import.sheet.mapping', 'Statement Sheet Mapping', {
  name: 'char!', delimiter: 'sel:comma,semicolon,tab@comma', no_header: 'bool|File does not contain header line', timestamp_column: 'char!|Date Column',
  timestamp_format: 'char!|Date Format@%Y-%m-%d', amount_column: 'char', amount_debit_column: 'char|Debit Column', amount_credit_column: 'char|Credit Column',
  description_column: 'char', partner_name_column: 'char', reference_column: 'char', float_decimal_sep: 'sel:dot,comma@dot|Decimal Separator',
});

// ---------------- Analytic ----------------
m('account.analytic.group', 'Analytic Account Group', { name: 'char!', parent_id: 'm2o:account.analytic.group', description: 'text', ...co });
m('account.analytic.account', 'Analytic Account', { name: 'char!', code: 'char|Reference', partner_id: 'm2o:res.partner|Customer', group_id: 'm2o:account.analytic.group', ...active, ...co }, { search: ['name', 'code'] });
m('account.analytic.tag', 'Analytic Tag', { name: 'char!', ...active, ...co });
m('account.analytic.line', 'Analytic Item', {
  name: 'char!|Description', date: 'date!@today', account_id: 'm2o:account.analytic.account!|Analytic Account', amount: 'money!', partner_id: 'm2o:res.partner',
  move_line_id: 'm2o:account.move.line|Journal Item', ...co,
}, { order: 'date desc, id desc', list: ['date', 'name', 'account_id', 'partner_id', 'amount'] });
m('account.analytic.default', 'Analytic Default Rule', {
  analytic_id: 'm2o:account.analytic.account!|Analytic Account', product_id: 'm2o:product.product', partner_id: 'm2o:res.partner', account_id: 'm2o:account.account',
  date_start: 'date', date_stop: 'date', sequence: 'int@10', ...co,
}, { rec: 'analytic_id' });

// ---------------- Assets / deferred ----------------
m('account.asset', 'Asset / Deferral', {
  name: 'char!', asset_type: 'sel:asset=Asset,sale=Deferred Revenue,expense=Deferred Expense!@asset', state: 'sel:model,draft,running,close=Closed,cancelled@draft',
  original_value: 'money', acquisition_date: 'date@today', first_recognition_date: 'date', method: 'sel:linear,degressive=Declining@linear', declining_factor: 'float@0.3',
  recognition_interval: 'int!|Number of Recognitions@12', interval_period: 'sel:months,years!@months', non_depreciable_value: 'money|Salvage Value', prorata: 'bool',
  journal_id: 'm2o:account.journal!', account_asset_id: 'm2o:account.account|Asset / Deferral Account', account_depreciation_id: 'm2o:account.account!|Depreciation Account',
  account_depreciation_expense_id: 'm2o:account.account!|Expense / Revenue Account', model_id: 'm2o:account.asset|Model', currency_id: 'm2o:res.currency',
  book_value: '~money', residual_amount: '~money|Residual Amount to Recognize', depreciation_move_ids: 'o2m:account.move/depreciation_id|Depreciation Lines', ...co,
}, {
  list: ['name', 'asset_type', 'acquisition_date', 'original_value', 'book_value', 'state'],
  buttons: [{ name: 'action_compute_board', label: 'Compute Depreciation', states: ['draft'] }, { name: 'action_confirm', label: 'Confirm', states: ['draft'], primary: true }, { name: 'action_close', label: 'Close', states: ['running'] }],
});
m('account.transfer.config', 'Automatic Transfer', {
  name: 'char!', state: 'sel:disabled,active@disabled', journal_id: 'm2o:account.journal!', account_ids: 'm2m:account.account|Origin Accounts',
  frequency: 'sel:month,quarter,year!@month', date_from: 'date!|Start Date', date_to: 'date|End Date',
  line_ids: 'o2m:account.transfer.config.line/transfer_id|Destination Accounts', move_ids: 'o2m:account.move/transfer_id|Generated Entries', ...co,
}, { buttons: [{ name: 'action_activate', label: 'Activate', states: ['disabled'] }, { name: 'action_disable', label: 'Disable', states: ['active'] }, { name: 'action_run', label: 'Compute Transfer Now', states: ['active'], primary: true }] });
m('account.transfer.config.line', 'Transfer Line', { transfer_id: 'm2o:account.transfer.config!', account_id: 'm2o:account.account!|Destination Account', percentage: 'float!@100' }, { rec: 'account_id', order: 'id' });

// ---------------- Cheques / PDC / deposits ----------------
m('account.cheque.book', 'Cheque Book', {
  name: 'char!|Document Number', journal_id: 'm2o:account.journal!', document_date: 'date@today', prefix: 'char', start_number: 'char!', end_number: 'char!', max_length: 'int!@6',
  state: 'sel:draft,confirm=Confirmed@draft', cheque_ids: 'o2m:account.cheque.line/cheque_book_id|Generated Cheques', ...co,
}, { buttons: [{ name: 'action_confirm', label: 'Generate Cheques', states: ['draft'], primary: true }] });
m('account.cheque.line', 'Cheque', {
  cheque_book_id: 'm2o:account.cheque.book', cheque_number: 'char!', is_cheque_used: 'bool|Used', void: 'bool', amount: 'float', voucher_date: 'date|Date',
  payment_id: 'm2o:account.payment|Voucher', move_id: 'm2o:account.move|Journal Entry', narration: 'text',
}, { rec: 'cheque_number', order: 'cheque_number', list: ['cheque_number', 'is_cheque_used', 'void', 'amount', 'voucher_date', 'payment_id'] });

m('pdc.payment', 'PDC Payment', {
  name: 'char!|Cheque Number', payment_type: 'sel:inbound=Received,outbound=Issued!@inbound', partner_id: 'm2o:res.partner!', amount: 'money!|Payment Amount', currency_id: 'm2o:res.currency',
  journal_id: 'm2o:account.journal!|Payment Journal', payment_date: 'date!@today', date: 'date!|Cheque Date', clearing_date: 'date', cheque_ref: 'char',
  move_ids: 'm2m:account.move|Invoices', payment_id: '~m2o:account.payment', state: 'sel:registered,deposited,done,returned,bounced@registered|Status', ...co,
}, {
  list: ['payment_date', 'name', 'partner_id', 'journal_id', 'date', 'amount', 'state', 'clearing_date'],
  buttons: [
    { name: 'action_deposit', label: 'Mark Deposited', states: ['registered'], primary: true }, { name: 'action_done', label: 'Mark Done', states: ['deposited'], primary: true },
    { name: 'action_return', label: 'Mark Returned', states: ['registered'] }, { name: 'action_bounce', label: 'Mark Bounced', states: ['deposited'] },
  ],
});

m('security.deposit', 'Security Deposit', {
  name: '~char|Ref No#', deposit_type: 'sel:receive=Received,paid=Paid!@receive', state: 'sel:draft,confirmed,posted,adjusted,refunded@draft',
  partner_id: 'm2o:res.partner!', service_job_id: 'm2o:nvocc.service.job|Job', journal_id: 'm2o:account.journal!', currency_id: 'm2o:res.currency!',
  deposit_date: 'date!@today', deposit_amount: 'money!', ref: 'char|Memo', deposit_in_bank_date: 'date', refund_date: 'date|Refunded Date', remarks: 'text',
  posted_amount: '~money|Received Amount', posted_date: '~date|Received Date', adjusted_amount: '~money', refundable_amount: '~money', refunded_amount: '~money',
  move_ids: 'o2m:account.move/deposit_move_id|Journal Entries', ...co,
}, {
  search: ['name', 'partner_id', 'ref'],
  list: ['name', 'service_job_id', 'partner_id', 'journal_id', 'deposit_date', 'currency_id', 'deposit_amount', 'refundable_amount', 'deposit_type', 'state'],
  statusbar: ['draft', 'confirmed', 'posted', 'refunded'],
  buttons: [
    { name: 'action_confirm', label: 'Confirm', states: ['draft'], primary: true }, { name: 'action_post', label: 'Post Receipt', states: ['confirmed'], primary: true },
    { name: 'action_adjust', label: 'Adjust With Invoice', states: ['posted', 'adjusted'], confirm: 'pick1:account.move:invoice_id' }, { name: 'action_refund', label: 'Refund', states: ['posted', 'adjusted'] },
  ],
});
m('security.deposit.refund.requisition', 'SD Refund Requisition', {
  name: '~char|Requisition #', state: 'sel:draft,approve=Approved@draft', date: 'date@today', nvocc_service_job_id: 'm2o:nvocc.service.job|Job', hbl_number: 'char', mbl_number: 'char',
  client_id: 'm2o:res.partner', importer_id: 'm2o:res.partner', clearing_agent_id: 'm2o:res.partner', pay_to: 'sel:client,clearing_agent,other@client', payer: 'char|Payer Name',
  vessel_id: 'm2o:freight.vessel', voyage: 'char', arrival_date: 'dt|Arrival', free_days: 'char', index: 'char', cheque_collection_date: 'date', remarks: 'text',
}, { buttons: [{ name: 'action_approve', label: 'Approve', states: ['draft'], primary: true }] });

m('account.principal.soa.summary', 'Principal SOA Summary', {
  name: '~char|Ref No#', state: 'sel:draft,generated@draft', date: 'date@today', principal_id: 'm2o:res.partner', date_from: 'date|From Date', date_to: 'date|To Date',
  vessel_id: 'm2o:freight.vessel', voyage_id: 'm2o:freight.voyage', shipment_type: 'sel:all,import,export@all', based_on: 'sel:job_date=Job Date,arrival_sailing=Arrival/Sailing Date@job_date',
  principal_soa_line_ids: 'o2m:account.principal.soa.summary.line/principal_soa_id|Summary', move_ids: 'o2m:account.move/principal_soa_id|Journal Entries',
}, {
  list: ['name', 'date', 'principal_id', 'based_on', 'shipment_type', 'date_from', 'date_to', 'state'],
  buttons: [{ name: 'action_generate', label: 'Generate Summary', states: ['draft'], primary: true }, { name: 'action_draft', label: 'Set to Draft', states: ['generated'] }],
  prints: [{ name: 'principal_soa', label: 'Download Excel (CSV)' }],
});
m('account.principal.soa.summary.line', 'Principal SOA Line', {
  principal_soa_id: 'm2o:account.principal.soa.summary', type: 'sel:import,export,other', receivable: 'float', payable: 'float', commission: 'float',
  detention_commission: 'float', margin: 'float', net_pay_receive: 'float|Net Payable/Receivable', net_balance: 'float',
}, { rec: 'type', order: 'id', list: ['type', 'receivable', 'payable', 'commission', 'detention_commission', 'margin', 'net_pay_receive'] });
