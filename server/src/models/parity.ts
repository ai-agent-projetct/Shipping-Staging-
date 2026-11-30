/**
 * Parity layer: fields, buttons, smart buttons, prints and search panels aligned with the source app's
 * views (button visibility rules, Filters / Group By menus, print menu) — captured read-only from its metadata.
 */
import { m, extend, models, type Button, type SearchFilter } from '../meta.ts';

const active = { active: 'bool|Active@true' };
const F = (label: string, domain: [string, string, unknown][]): SearchFilter => ({ label, domain });
const D = (label: string, date: string): SearchFilter => ({ label, date });
const G = (label: string, field: string) => ({ label, field });
const set = (name: string, v: Partial<(typeof models)[string]>) => Object.assign(models[name], v);

// ---------------- chatter / productivity ----------------
m('mail.activity.type', 'Activity Type', { name: 'char!', summary: 'char|Default Summary', delay_count: 'int|Schedule After (days)@0', icon: 'char', sequence: 'int@10', ...active });
m('mail.activity', 'Activity', {
  res_model: 'char!|Related Model', res_id: 'int!|Related Record', res_name: 'char|Document', activity_type_id: 'm2o:mail.activity.type|Activity Type',
  summary: 'char', note: 'text', date_deadline: 'date!|Due Date@today', user_id: 'm2o:res.users!|Assigned to', done: 'bool',
}, { rec: 'summary', order: 'date_deadline, id', list: ['res_name', 'activity_type_id', 'summary', 'date_deadline', 'user_id', 'done'],
  filters: [F('My Activities', [['user_id', '=', '$uid'], ['done', '=', false]]), F('Late', [['date_deadline', '<', '$today'], ['done', '=', false]]), F('Today', [['date_deadline', '=', '$today']])],
  groupbys: [G('Assigned to', 'user_id'), G('Activity Type', 'activity_type_id'), G('Due Date', 'date_deadline')] });
m('ir.attachment', 'Attachment', {
  name: 'char!', res_model: 'char|Related Model', res_id: 'int|Related Record', datas: 'bin|File', mimetype: 'char', file_size: 'int', description: 'text',
}, { list: ['name', 'res_model', 'res_id', 'mimetype', 'file_size'] });
m('ir.filters', 'Favorite', {
  name: 'char!', model: 'char!', user_id: 'm2o:res.users|User', domain: 'json', groupby: 'char', is_default: 'bool|Default Filter', ...active,
}, { list: ['name', 'model', 'user_id', 'is_default'] });

// ---------------- user form (Odoo 15 layout: Access Rights / Preferences / Account Security) ----------------
extend('res.users', {
  image_1920: 'bin|Image', phone: 'char', mobile: 'char', company_ids: 'm2m:res.company|Allowed Companies',
  lang: 'sel:en_US=English (US)@en_US|Language', tz: 'char|Timezone@Asia/Karachi',
  notification_type: 'sel:email=Handle by Emails,inbox=Handle in System@email|Notification',
  login_date: '~dt|Latest authentication', state: '~sel:new=Never Connected,active=Confirmed@new|Status',
});
models['res.users'].fields.groups_id.widget = 'groups_by_app';
models['res.users'].fields.groups_id.label = 'Access Rights';
models['res.users'].fields.password.widget = 'password';
models['res.users'].fields.password.label = 'New Password';
models['res.users'].fields.image_1920.widget = 'image';
set('res.users', {
  list: ['name', 'login', 'lang', 'login_date', 'company_id', 'state'],
  form: {
    sections: [{ fields: ['login', 'image_1920', 'phone', 'mobile'] }],
    tabs: [
      { title: 'Access Rights', fields: ['company_ids', 'company_id', 'user_role_id', 'approver_id', 'is_approval_authority', 'team_ids', 'is_admin', 'groups_id'] },
      { title: 'Preferences', fields: ['lang', 'tz', 'notification_type', 'signature'] },
      { title: 'Account Security', fields: ['password', 'active'] },
    ],
  },
});
models['res.users'].fields.login.label = 'Email Address';

// ---------------- company settings shown on the Settings page ----------------
extend('res.company', {
  doc_file_size: 'int|File Size Upto@50', max_document_history: 'int|Max Document History@5', show_contact_prefix: 'bool|Show Contact Prefix',
  pickup_product_id: 'm2o:product.product|Pickup Type', on_carriage_product_id: 'm2o:product.product|On Carriage Type',
  pre_carriage_product_id: 'm2o:product.product|Pre Carriage Type', delivery_product_id: 'm2o:product.product|Delivery Type',
  allow_reference_number: 'bool|Custom Reference Number', enable_auto_fetch_currency_rate: 'bool|Auto Fetch Currency Rate',
  enable_adjust_payment_multi_currency: 'bool|Adjust Payment With Multi Currency', account_bank_reconciliation_start: 'date|Bank Reconciliation Threshold',
  fiscalyear_last_month: 'sel:1=January,2=February,3=March,4=April,5=May,6=June,7=July,8=August,9=September,10=October,11=November,12=December@12|Fiscal Year Last Month',
  fiscalyear_last_day: 'int|Last Day@31', sale_tax_id: 'm2o:account.tax|Default Sales Tax', purchase_tax_id: 'm2o:account.tax|Default Purchase Tax',
  incoterm_id: 'm2o:account.incoterms|Default Incoterm', use_invoice_terms: 'bool|Default Terms & Conditions', invoice_terms: 'html|Default Terms',
  // feature switches (the original's module toggles); off hides the related menus
  feature_expense_entry: 'bool|Indirect Cost for Jobs and Shipments', feature_sailing_api: 'bool|Sailing Schedule API',
  feature_deferred: 'bool|Deferred Revenue/Expenses@true', feature_assets: 'bool|Fixed Assets Management@true', feature_lumpsum_discount: 'bool|Lumpsum Discount',
  feature_sale_receipts: 'bool|Sale Receipt@true', feature_purchase_receipts: 'bool|Purchase Receipt@true', feature_pdc: 'bool|PDC Payments@true',
  feature_security_deposit: 'bool|Security Deposit@true', feature_analytic: 'bool|Analytic Accounting@true', feature_analytic_tags: 'bool|Analytic Tags@true',
  feature_margin_analysis: 'bool|Margin Analysis@true', feature_audit_log: 'bool|Audit Log & Tracking@true',
});
for (const k of ['volumetric_divider_value']) models['res.company'].fields[k].label = 'Volumetric Divided Value';

extend('res.groups', { full_name: '~char|Group Name' });
set('res.groups', { rec: 'full_name', list: ['full_name', 'category'], search: ['full_name', 'name'] });

// ---------------- payment plumbing ----------------
m('account.payment.method.line', 'Payment Method', {
  name: 'char!', journal_id: 'm2o:account.journal', payment_type: 'sel:inbound,outbound', allow_cheque_pay_no: 'bool|Allow Cheque/Pay Order Number',
}, { list: ['name', 'journal_id', 'payment_type', 'allow_cheque_pay_no'] });
m('received.payment.details', 'Received Payment Detail', {
  security_deposit_id: 'm2o:security.deposit', payment_id: 'm2o:account.payment', received_journal_id: 'm2o:account.journal|Journal', amount: 'float',
  payment_status: 'sel:received,transferred,refunded@received', transferred_move_id: 'm2o:account.move', is_set: 'bool',
}, { rec: 'payment_id', order: 'id', list: ['received_journal_id', 'amount', 'payment_status', 'transferred_move_id'] });
m('refunded.payment.details', 'Refunded Payment Detail', {
  security_deposit_id: 'm2o:security.deposit', refunded_journal_id: 'm2o:account.journal|Journal', amount: 'float', pay_to: 'char', memo: 'char',
  cheque_book_id: 'm2o:account.cheque.book', refunded_cheque_number: 'char', refunded_cheque_date: 'date', refund_move_id: 'm2o:account.move|Refunded Move',
}, { rec: 'pay_to', order: 'id', list: ['refunded_journal_id', 'amount', 'pay_to', 'refunded_cheque_number', 'refunded_cheque_date', 'refund_move_id'] });
m('security.deposit.adjustment', 'Deposit Adjustment Line', {
  move_id: 'm2o:account.move', security_deposit_id: 'm2o:security.deposit', adjusted_move_id: 'm2o:account.move|Adjustment Entry', adjustment_amount: 'float',
}, { rec: 'security_deposit_id', order: 'id', list: ['security_deposit_id', 'adjustment_amount', 'adjusted_move_id'] });
m('detention.adjustment.line', 'Detention Adjustment Line', {
  move_id: 'm2o:account.move', container_registry_id: 'm2o:container.registry|Container #', detention_amount: 'float', advance_amount: 'float',
  adjusted_amount: 'float!', remaining_balance: 'float',
}, { rec: 'container_registry_id', order: 'id', list: ['container_registry_id', 'detention_amount', 'advance_amount', 'adjusted_amount', 'remaining_balance'] });
m('account.internal.transfer', 'Transfer to Bank', {
  security_deposit_id: 'm2o:security.deposit', journal_id: 'm2o:account.journal!|Origin Journal', destination_journal_id: 'm2o:account.journal!|Journal',
  deposit_date: 'date@today', remarks: 'text', company_id: 'm2o:res.company',
}, { rec: 'destination_journal_id', list: ['security_deposit_id', 'journal_id', 'destination_journal_id', 'deposit_date'] });

// ---------------- missing visible fields ----------------
extend('nvocc.pre.booking', {
  allow_approval: 'bool@true', chargeable: '~float', auto_update_weight_volume: 'bool|Auto Update Weight & Volume@true',
  signed_by: 'char', signed_on: 'dt', image_1920: 'bin|Signature',
});
extend('nvocc.service.job', {
  doc_number: '~int|Doc. No', voyage_number: '~char|Voyage No', due_revenue: '~money', due_cost: '~money', payment_terms_mismatch: '~text',
  deposit_amount: '~money', deposit_adjusted_amount: '~money|Deposit Adjusted', deposit_refunded_amount: '~money|Deposit Refunded', is_refund_requisition: '~bool|SD Refund Requisition',
  total_detention_received: '~money', detention_adjusted: '~money', detention_refunded: '~money', detention_balance: '~money',
});
extend('nvocc.manifest', { voyage_number: '~char|Voyage #' });
extend('container.activity', {
  hbl_number: '~char|House BL No', status: '~sel:full,empty', shipper_id: '~m2o:res.partner|Shipper', voyage_number: '~char|Voyage No',
  activity_mode: '~sel:import,export', state: 'sel:unlock,lock@unlock', container_ids: 'm2m:container.registry|Containers',
});
for (const c of ['nvocc.revenue.charge', 'nvocc.cost.charge', 'nvocc.principal.charge', 'nvocc.detention.charge']) {
  extend(c, {
    partner_address_id: 'm2o:res.partner|Partner Address', currency_id: 'm2o:res.currency|Local Currency', margin: 'float|Margin per Unit', actual_amount_rate: 'money|Actual Rate per Unit',
    amount_currency_residual: '~money|Due Amount (Currency)', total_credit_note_amount: '~money|Total Credit Note Amt.', total_credit_note_qty: '~int|Total Credit Note QTY.',
  });
}
extend('account.move', {
  to_check: 'bool|To Check', auto_post: 'bool|Post Automatically', is_move_sent: 'bool|Sent', invoice_vendor_bill_id: 'm2o:account.move|Vendor Bill',
  invoice_cash_rounding_id: 'm2o:account.cash.rounding|Cash Rounding Method', invoice_source_email: 'char|Source Email', notes: 'html|Terms and conditions',
  add_charges_from: 'sel:job', add_from: 'sel:job,container_wise|Charges Added From', adjusted_move_id: 'm2o:account.move|Detention Adjusted Move',
  partner_credit_limit: '~money|Credit Limit', partner_credit: '~money|Total Receivable',
  invoice_total: '~money', credit_total: '~money', bill_total: '~money', debit_total: '~money',
  detention_adjustment_line_ids: 'o2m:detention.adjustment.line/move_id|Detention Adjustment', total_adjusted_amount: '~money|Total Adjusted', total_remaining_balance: '~money',
  security_deposit_adjustment_ids: 'o2m:security.deposit.adjustment/move_id|Deposit Adjustment Lines', total_sd_adjusted_amount: '~money|Total SD Adjusted Amount',
  deposit_adjusted_move_ids: 'm2m:account.move|Security Deposit Adjusted Moves',
});
extend('account.move.line', {
  ref: '~char|Reference', tax_ids: 'm2m:account.tax|Taxes', analytic_tag_ids: 'm2m:account.analytic.tag|Analytic Tags', matching_number: '~char|Matching #',
  blocked: 'bool|No Follow-up', statement_id: 'm2o:account.bank.statement|Statement', company_id: 'm2o:res.company',
});
extend('account.payment', {
  payment_method_line_id: 'm2o:account.payment.method.line|Payment Method', partner_bank_id: 'm2o:res.partner.bank|Recipient Bank Account', narration: 'text|Terms and Conditions',
  invoice_bill_number: '~char|Invoice/Bill Number', outstanding_balance: '~money', total_remaining_amount: '~money|Balance', deposit_amount: '~money', is_move_sent: 'bool|Sent',
});
extend('res.partner', {
  company_type: 'sel:person=Individual,company=Company@company', company_name: 'char', image_1920: 'bin|Image', lang: 'sel:en_US=English (US)@en_US|Language',
  property_account_position_id: 'm2o:account.fiscal.position|Fiscal Position', invoice_warn: 'sel:no-message=No Message,warning,block=Blocking Message@no-message|Invoice',
  invoice_warn_msg: 'text|Message for Invoice', credit: '~money|Total Receivable', total_invoiced: '~money', total_billed: '~money', deposit_amount: '~money',
});
extend('security.deposit', {
  is_transferred: '~bool', is_refunded_posted: '~bool', payment_method_line_id: 'm2o:account.payment.method.line|Payment Method', job_bl_number: '~char|House BL No',
  received_payment_line: 'o2m:received.payment.details/security_deposit_id|Received Payment Details',
  refunded_payment_line: 'o2m:refunded.payment.details/security_deposit_id|Refunded Payment Details',
  refunded_move_ids: 'm2m:account.move|Refunded Account Move',
});

// ---------------- workflows: exact button visibility ----------------
const B = (name: string, label: string, invisible?: unknown[], extra: Partial<Button> = {}): Button => ({ name, label, invisible, ...extra });
set('nvocc.pre.booking', {
  buttons: [
    B('action_change_status', 'Change Status', [['state', 'in', ['accept', 'cancel', 'expire', 'reject', 'to_approve']]], { confirm: 'state' }),
    B('action_send_approval', 'Send for Approval', ['|', ['state', 'not in', ['cro_generated', 'edit_approved_job']], ['allow_approval', '=', false]], { primary: true }),
    B('action_approve', 'Approve', [['state', 'not in', ['to_approve']]], { primary: true }),
    B('action_reject', 'Reject', [['state', 'not in', ['to_approve']]], { confirm: 'reason' }),
    B('action_convert_job', 'Convert To Export Job', ['|', ['state', '!=', 'accept'], ['export_shipment_job_id', '!=', false]], { primary: true }),
    B('action_edit_approved', 'Edit Approved Job', ['|', ['state', '!=', 'accept'], ['export_shipment_job_id', '!=', false]]),
  ],
  statusbar: ['draft', 'cro_generated', 'to_approve', 'accept', 'edit_approved_job'],
  prints: [{ name: 'cro', label: 'CRO' }, { name: 'gate_in_pass', label: 'Gate In Pass' }, { name: 'gate_pass', label: 'Gate Pass' }, { name: 'office_copy', label: 'Office Copy' }, { name: 'booking_confirmation', label: 'Booking Confirmation' }],
  filters: [F('My Bookings', [['user_id', '=', '$uid']]), F('Open Bookings', [['state', '!=', 'cancel']]), F('Draft', [['state', '=', 'draft']]), F('Approved', [['state', '=', 'accept']]),
    F('Rejected', [['state', '=', 'reject']]), F('Current Month', [['date', '>=', '$month_start'], ['date', '<', '$next_month_start']]), D('Booking Date', 'date')],
  groupbys: [G('State', 'state'), G('Customer', 'client_id'), G('Sales Agent', 'user_id'), G('Company', 'company_id')],
});
const isImport: unknown[] = [['direction', '=', 'import']];
set('nvocc.service.job', {
  buttons: [
    B('action_change_status', 'Change Status', undefined, { confirm: 'state' }),
    B('action_request_do', 'Request D/O Generate', ['|', ['direction', '!=', 'import'], ['state', 'not in', ['arrival_notice', 'invoice_generated', 'payment_received']]]),
    B('action_generate_do', 'D/O Generate', ['|', ['direction', '!=', 'import'], ['state', '!=', 'request_for_do']], { primary: true }),
    B('action_export_edi', 'Export EDI', isImport, { print: 'export_edi' }),
    B('print_freight_manifest', 'Freight Manifest', isImport, { print: 'job_freight_manifest' }),
    B('print_freight_summary', 'Freight Summary', isImport, { print: 'job_freight_summary' }),
    B('print_freight_recap', 'Freight Recapitulation', isImport, { print: 'job_freight_recap' }),
    B('action_create_invoices', 'Create Invoices'), B('action_create_bills', 'Create Vendor Bills'),
    B('action_compute_detention', 'Compute Detention', [['direction', '!=', 'import']]),
  ],
  smart: [
    { label: 'Revenue Charges', model: 'nvocc.revenue.charge', field: 'nvocc_service_job_id' }, { label: 'Cost Charges', model: 'nvocc.cost.charge', field: 'nvocc_service_job_id' },
    { label: 'Principal Charges', model: 'nvocc.principal.charge', field: 'nvocc_service_job_id' }, { label: 'Detention Charges', model: 'nvocc.detention.charge', field: 'nvocc_service_job_id' },
    { label: 'Invoices', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', '=', 'out_invoice']] },
    { label: 'Vendor Bills', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', '=', 'in_invoice']] },
    { label: 'CNTR Activity', model: 'container.activity', field: 'nvocc_service_job_id' }, { label: 'MNR', model: 'maintenance.request', field: 'job_id' },
    { label: 'Documents', model: 'nvocc.service.job.document', field: 'nvocc_service_job_id' }, { label: 'Deposit', model: 'security.deposit', field: 'service_job_id' },
    { label: 'SD Requisition', model: 'security.deposit.refund.requisition', field: 'nvocc_service_job_id' },
    { label: 'Credit Notes', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', '=', 'out_refund']] },
    { label: 'Debit Notes', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', '=', 'in_refund']] },
  ],
  prints: [{ name: 'hbl', label: 'Bill of Lading' }, { name: 'arrival_notice', label: 'Arrival Notice' }, { name: 'delivery_order', label: 'Delivery Order' },
    { name: 'endorsement_letter', label: 'Endorsement letter' }, { name: 'job_gate_pass', label: 'Gate Pass' }, { name: 'job_igm', label: 'IGM' }, { name: 'noc', label: 'NOC' },
    { name: 'sd_requisition', label: 'Security Deposit Refund Requisition' }, { name: 'job_profit', label: 'Job Profit Sheet' }],
  filters: [F('My Jobs', [['user_id', '=', '$uid']]), F('Export', [['direction', '=', 'export']]), F('Import', [['direction', '=', 'import']]),
    F('Not Cancelled', [['state', '!=', 'cancelled']]), D('Job Date', 'shipment_date'), D('ETA', 'eta_time')],
  groupbys: [G('State', 'state'), G('Customer', 'customer_id'), G('Vessel', 'vessel_id'), G('Voyage', 'voyage_id'), G('Manifest', 'job_manifest_id'), G('Shipping Line', 'shipping_line_id')],
});
set('nvocc.master.service.job', {
  buttons: [B('action_attach_jobs', 'Attach Jobs', undefined, { confirm: 'pick:nvocc.service.job:job_ids' }), B('action_detach_jobs', 'Detach Jobs', [['service_job_ids', '=', []]], { confirm: 'pick:nvocc.service.job:job_ids' }),
    B('action_cancel', 'Cancel', [['state', '!=', 'draft']])],
  smart: [{ label: 'Import Jobs', model: 'nvocc.service.job', field: 'parent_id' }],
});
const manImport: unknown[] = [['shipment_type_code', '=', 'IMP']];
extend('nvocc.manifest', { shipment_type_code: '~char' });
set('nvocc.manifest', {
  buttons: [B('action_export_edi', 'Export EDI', undefined, { print: 'manifest_edi' }), B('action_attach_jobs', 'Attach Jobs', undefined, { confirm: 'pick:nvocc.service.job:job_ids' }),
    B('action_detach_jobs', 'Detach Jobs', [['service_job_ids', '=', []]], { confirm: 'pick:nvocc.service.job:job_ids' }), B('action_update_index', 'Update Job Index'),
    B('action_generate_weboc', 'Generate Weboc'), B('print_fm', 'Freight Manifest', manImport, { print: 'freight_manifest' }),
    B('print_fs', 'Freight Summary', manImport, { print: 'freight_summary' }), B('print_fr', 'Freight Recapitulation', manImport, { print: 'freight_recap' }),
    B('print_weboc_csv', 'Generate Weboc CSV', undefined, { print: 'weboc_csv' })],
  prints: [{ name: 'manifest_arrival_notice', label: 'Arrival Notice' }, { name: 'manifest_bl', label: 'Bill of Lading' }, { name: 'cargo_book', label: 'Cargo Book' }, { name: 'manifest_igm', label: 'IGM' }],
});
set('container.activity', {
  filters: [F('Latest Activities', [['is_newest_activity', '=', true]]), F('Import', [['activity_mode', '=', 'import']]), F('Export', [['activity_mode', '=', 'export']]), D('Activity Date', 'date')],
  groupbys: [G('Container', 'container_id'), G('Manifest', 'manifest_id'), G('Service Job', 'nvocc_service_job_id'), G('Booking', 'pre_booking_id'), G('Vessel', 'vessel_id'), G('Voyage', 'voyage_id'),
    G('Transporter', 'transporter_id'), G('Container Type', 'container_type_id'), G('Activity Mode', 'activity_mode'), G('Location Type', 'location_type_id'), G('Location', 'location_id'), G('Status', 'status')],
});
set('charges.tariff', { buttons: [B('action_approve', 'Approve', [['state', '=', 'approved']], { primary: true }), B('action_unapprove', 'UnApprove', [['state', '=', 'unapproved']])] });
set('security.deposit', {
  buttons: [B('action_confirm', 'Confirm', [['state', 'not in', ['draft']]], { primary: true }),
    B('action_refund', 'Refund', ['|', ['state', 'not in', ['posted', 'adjusted']], ['is_refunded_posted', '=', true]]),
    B('action_transfer', 'Transfer to Bank', ['|', ['state', 'not in', ['posted', 'adjusted']], ['is_transferred', '=', true]], { confirm: 'pick1:account.journal:destination_journal_id' }),
    B('action_adjust', 'Adjust With Invoice', [['state', 'not in', ['posted', 'adjusted']]], { confirm: 'pick1:account.move:invoice_id' })],
  statusbar: ['draft', 'posted', 'adjusted', 'refunded'],
  smart: [{ label: 'Journal Entries', model: 'account.move', field: 'deposit_move_id' }],
  prints: [{ name: 'sd_refund', label: 'Security Deposit Refund' }, { name: 'sd_transfer', label: 'Security Deposit Transfer' }],
});
set('pdc.payment', {
  buttons: [B('action_deposit', 'Mark Deposited', [['state', 'not in', ['registered']]], { primary: true }), B('action_done', 'Mark Done', [['state', 'not in', ['deposited']]], { primary: true }),
    B('action_return', 'Mark Returned', [['state', 'not in', ['registered']]], { confirm: 'yes:Are you sure you want to mark this as returned?' }),
    B('action_bounce', 'Mark Bounced', [['state', 'not in', ['deposited']]], { confirm: 'yes:Are you sure you want to mark this as bounced?' })],
  smart: [{ label: 'Invoices/Bills', model: 'account.move', field: 'id', domain: [] }],
});
models['pdc.payment'].smart = [];
set('maintenance.repair.request', { prints: [{ name: 'repair_estimate', label: 'Repair Request' }] });
const invTypes = ['out_invoice', 'out_refund', 'in_invoice', 'in_refund', 'out_receipt', 'in_receipt'];
set('account.move', {
  buttons: [
    B('action_post', 'Post', ['|', ['state', '!=', 'draft'], ['move_type', '!=', 'entry']], { primary: true }),
    B('action_post', 'Confirm', ['|', ['state', '!=', 'draft'], ['move_type', '=', 'entry']], { primary: true }),
    B('action_send_print', 'Send & Print', ['|', ['state', '!=', 'posted'], ['move_type', 'not in', ['out_invoice', 'out_refund']]], { print: 'invoice', primary: true }),
    B('action_register_payment', 'Register Payment', ['|', '|', ['state', '!=', 'posted'], ['payment_state', 'not in', ['partial', 'not_paid']], ['move_type', 'not in', invTypes]], { confirm: 'payment', primary: true }),
    B('action_preview', 'Preview', [['move_type', 'not in', ['out_invoice', 'out_refund']]], { print: 'invoice' }),
    B('action_reverse', 'Reverse Entry', ['|', ['move_type', '!=', 'entry'], '|', ['state', '!=', 'posted'], ['payment_state', '=', 'reversed']]),
    B('action_reverse', 'Add Credit Note', ['|', ['move_type', 'not in', ['out_invoice', 'in_invoice']], ['state', '!=', 'posted']]),
    B('action_cancel', 'Cancel Entry', ['|', ['state', '!=', 'draft'], ['move_type', '!=', 'entry']]),
    B('action_cancel', 'Cancel', ['|', ['state', '!=', 'draft'], ['move_type', '=', 'entry']]),
    B('action_draft', 'Reset to Draft', [['state', 'not in', ['posted', 'cancel']]]),
    B('action_set_checked', 'Set as Checked', [['to_check', '=', false]]),
  ],
  smart: [{ label: 'Jobs', model: 'nvocc.service.job', field: 'id' }, { label: 'Payments', model: 'account.payment', field: 'invoice_ids' }, { label: 'Reversals', model: 'account.move', field: 'reversed_entry_id' }],
  prints: [{ name: 'invoice', label: 'Invoice' }, { name: 'invoice_usd', label: 'Invoice (in USD)' }, { name: 'invoice_no_payment', label: 'Invoices without Payment' }, { name: 'credit_note', label: 'Credit Note' },
    { name: 'detention_invoice', label: 'Detention Invoice' }, { name: 'advance_detention', label: 'Advance Detention' }, { name: 'voucher', label: 'Voucher' }, { name: 'receipt_voucher', label: 'Receipt Voucher' },
    { name: 'move_payment_receipt', label: 'Payment Receipt' }, { name: 'sd_adjustment_local', label: 'SD Adjustment Local' }, { name: 'sd_adjustment_detention', label: 'SD Adjustment Detention' }, { name: 'original_bills', label: 'Original Bills' }],
  filters: [F('My Invoices', [['invoice_user_id', '=', '$uid']]), F('Draft', [['state', '=', 'draft']]), F('Posted', [['state', '=', 'posted']]), F('Cancelled', [['state', '=', 'cancel']]),
    F('To Check', [['to_check', '=', true]]), F('Unpaid', [['state', '=', 'posted'], ['payment_state', 'in', ['not_paid', 'partial']]]), F('Paid', [['state', '=', 'posted'], ['payment_state', 'in', ['paid']]]),
    F('Overdue', [['invoice_date_due', '<', '$today'], ['state', '=', 'posted'], ['payment_state', 'in', ['not_paid', 'partial']]]),
    D('Invoice Date', 'invoice_date'), D('Accounting Date', 'date'), D('Due Date', 'invoice_date_due')],
  groupbys: [G('Salesperson', 'invoice_user_id'), G('Partner', 'partner_id'), G('Status', 'state'), G('Journal', 'journal_id'), G('Invoice Date', 'invoice_date:month'), G('Due Date', 'invoice_date_due:month'), G('Date', 'date:month'), G('Company', 'company_id')],
});
models['account.move'].smart = [{ label: 'Payments', model: 'account.payment', field: 'invoice_ids' }, { label: 'Reversals', model: 'account.move', field: 'reversed_entry_id' }];
set('account.payment', {
  buttons: [B('action_post', 'Confirm', [['state', '!=', 'draft']], { primary: true }), B('action_draft', 'Reset To Draft', [['state', 'not in', ['posted', 'cancel']]]),
    B('action_cancel', 'Cancel', [['state', '!=', 'draft']]), B('action_mark_sent', 'Mark as Sent', ['|', ['state', '!=', 'posted'], ['is_move_sent', '=', true]]),
    B('action_unmark_sent', 'Unmark as Sent', ['|', ['state', '!=', 'posted'], ['is_move_sent', '=', false]])],
  prints: [{ name: 'payment_receipt', label: 'Payment Receipt' }, { name: 'payment_voucher', label: 'Payment Voucher' }, { name: 'receipt_voucher', label: 'Receipt Voucher' }, { name: 'customer_payment', label: 'Customer Payment' }],
  filters: [F('Customer Payments', [['partner_type', '=', 'customer'], ['is_internal_transfer', '=', false]]), F('Vendor Payments', [['partner_type', '=', 'supplier'], ['is_internal_transfer', '=', false]]),
    F('Transfers', [['is_internal_transfer', '=', true]]), F('Draft', [['state', '=', 'draft']]), F('Posted', [['state', '=', 'posted']]), F('Sent', [['is_move_sent', '=', true]]), D('Payment Date', 'date')],
  groupbys: [G('Customer/Vendor', 'partner_id'), G('Journal', 'journal_id'), G('Payment Method', 'payment_method_line_id'), G('Status', 'state'), G('Payment Date', 'date:month'), G('Currency', 'currency_id'), G('Company', 'company_id')],
});
set('account.principal.soa.summary', { smart: [{ label: 'Journal Entries', model: 'account.move', field: 'principal_soa_id' }], prints: [{ name: 'principal_soa', label: 'Download Excel (CSV)' }, { name: 'principal_soa_pdf', label: 'Principal SOA PDF Report' }] });
set('security.deposit.refund.requisition', { prints: [{ name: 'sd_requisition_doc', label: 'Security Deposit Refund Requisition' }] });
set('res.partner', {
  filters: [F('Companies', [['is_company', '=', true]]), F('Individuals', [['is_company', '=', false]]), F('Principals', [['is_principal', '=', true]]), F('Archived', [['active', '=', false]])],
  groupbys: [G('Salesperson', 'user_id'), G('Company', 'parent_id'), G('Country', 'country_id')],
});
