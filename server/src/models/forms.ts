/**
 * Form layouts aligned with the source app's form views (see original-forms.txt).
 * Two-column sections list fields row by row: [left1, right1, left2, right2, ...].
 */
import { m, extend, models, type Button } from '../meta.ts';

const set = (name: string, v: Partial<(typeof models)[string]>) => Object.assign(models[name], v);
const label = (model: string, labels: Record<string, string>) => { for (const [k, v] of Object.entries(labels)) if (models[model].fields[k]) models[model].fields[k].label = v; };
/** column-major groups → row-major grid order */
const cols = (...groups: string[][]) => { const out: string[] = []; const n = Math.max(...groups.map((g) => g.length)); for (let i = 0; i < n; i++) for (const g of groups) if (g[i]) out.push(g[i]); return out; };

// ---------------- Pre Booking ----------------
{
  const f = models['nvocc.pre.booking'].form!;
  f.sections[0].fields = cols(['client_id', 'client_address_id', 'approving_user_id', 'shipment_job_type_id', 'empty_depot_id'], ['date', 'booking_expiry_date', 'team_id', 'user_id', 'company_id']);
  label('nvocc.pre.booking', { user_id: 'Salesperson', approving_user_id: 'Booking Approver' });
  const add = f.sections.find((s) => s.title === 'Additional Info')!;
  add.fields = ['product_ids', 'egm_number', 'egm_date', 'is_dangerous_good', 'haz_class_id', 'haz_sub_class_id', 'haz_un_number'];
  (models['nvocc.pre.booking'].fields.chargeable as any).unit = 'chargeable_uom_id';
}

// ---------------- Service Job ----------------
{
  const f = models['nvocc.service.job'].form!;
  f.sections.find((s) => s.title === 'General Details')!.fields.push('doc_number');
  f.sections.find((s) => s.title === 'Vessel Detail')!.fields.push('vir_date');
  label('nvocc.service.job', { doc_number: 'Doc Number', vir_date: 'VIR Date', deposit_received: 'Deposit Received', deposit_adjusted_amount: 'Deposit Adjusted',
    deposit_refunded_amount: 'Deposit Refunded', deposit_amount: 'Deposit Balance', total_detention_received: 'Detention Received', detention_adjusted: 'Detention Adjusted',
    detention_refunded: 'Detention Refunded', detention_balance: 'Detention Balance' });
}

// ---------------- Container Activity ----------------
models['container.activity'].fields.date.label = 'Activity Date';
set('container.activity', {
  form: {
    sections: [
      { fields: cols(['manifest_id', 'container_id'], ['nvocc_service_job_id', 'remark']) },
      { title: 'Location & Activity', fields: cols(['location_type_id', 'location_id', 'activity_id'], ['nvocc_container_last_activity_id', 'date', 'activity_mode']) },
      { title: 'Container Info', fields: cols(['container_status', 'principal_id'], ['container_type_id']) },
      { title: 'Reference', fields: ['pre_booking_id', 'vessel_id', 'voyage_id', 'depot_id', 'transporter_id', 'shipment_type_id'] },
    ],
  },
});

// ---------------- Contacts ----------------
extend('res.partner', {
  company_type: 'sel:person=Individual,company=Company@company|Company Type', company_name: 'char|Company Name', lang: 'm2o:res.lang|Language',
  invoice_warn: 'sel:no-message=No Message,warning=Warning,block=Blocking Message@no-message|Invoice', invoice_warn_msg: 'text|Message for Invoice',
});
models['res.partner'].fields.company_type.widget = 'radio';
{
  const f = models['res.partner'].form!;
  f.sections[0].fields = ['company_type', 'name', 'parent_id', 'company_name', 'type', 'customer_code', 'contact_person', 'mark_as_default'];
  const notes = f.tabs!.find((t) => t.title === 'Internal Notes')!;
  notes.fields = ['comment', 'invoice_warn', 'invoice_warn_msg'];
  f.tabs!.find((t) => t.title === 'Sales & Purchase')!.fields.push('lang');
}

// ---------------- Invoices / bills ----------------
{
  const f = models['account.move'].form!;
  f.sections[0].fields.push('add_charges_from', 'add_from', 'invoice_vendor_bill_id', 'adjusted_move_id');
  const tabs = f.tabs!;
  const idx = tabs.findIndex((t) => t.title === 'Other Info');
  tabs.splice(idx, 0,
    { title: 'Detention Adjustment', fields: ['detention_adjustment_line_ids', 'total_remaining_balance', 'total_adjusted_amount'] },
    { title: 'Security Deposit Adjustment', fields: ['security_deposit_adjustment_ids', 'total_sd_adjusted_amount'] });
  tabs.find((t) => t.title === 'Other Info')!.fields.push('invoice_cash_rounding_id', 'invoice_source_email', 'auto_post', 'to_check', 'deposit_adjusted_move_ids');
  tabs.find((t) => t.title === 'Terms & Conditions')!.fields.push('notes');
}

// ---------------- Payments ----------------
{
  const f = models['account.payment'].form!;
  f.sections[0].fields.push('deposit_amount', 'total_remaining_amount', 'outstanding_balance');
  f.sections[1].fields.splice(1, 0, 'payment_method_line_id', 'partner_bank_id');
  f.sections[1].fields.push('narration');
}

// ---------------- SD Refund Requisition ----------------
extend('security.deposit.refund.requisition', {
  security_deposit_received: '~money|Security Deposit Received', invoice_balance_amount: '~money|Invoice Balance Amount',
  adjusted_sd_deposit_amount: '~money|Adjusted SD Amount', refund_amount: '~money|Refund Amount',
});
set('security.deposit.refund.requisition', {
  form: {
    sections: [
      { title: 'Job Details', fields: cols(['client_id', 'importer_id', 'hbl_number', 'index', 'voyage'], ['date', 'nvocc_service_job_id', 'mbl_number', 'vessel_id']) },
      { title: 'Payment Details', fields: cols(['security_deposit_received', 'invoice_balance_amount', 'adjusted_sd_deposit_amount'], ['refund_amount', 'pay_to', 'payer']) },
      { title: 'Other Details', fields: cols(['arrival_date', 'free_days', 'clearing_agent_id'], ['cheque_collection_date', 'remarks']) },
    ],
  },
});

// ---------------- Sailing schedule ----------------
models['freight.schedule'].form!.sections[0].fields.unshift('source');

// ---------------- Repair jobs ----------------
extend('maintenance.repair.request.job', { product_id: 'm2o:product.product|Product' });

// ---------------- Calendar ----------------
m('calendar.event.type', 'Meeting Tag', { name: 'char!', color: 'int' }, { order: 'name' });
m('calendar.alarm', 'Reminder', { name: 'char!', alarm_type: 'sel:notification,email@notification|Type', duration: 'int@15', interval: 'sel:minutes,hours,days@minutes|Unit' }, { order: 'name' });
extend('calendar.event', { categ_ids: 'm2m:calendar.event.type|Tags', alarm_ids: 'm2m:calendar.alarm|Reminders', videocall_location: 'char|Meeting URL' });
set('calendar.event', {
  form: {
    sections: [{ fields: ['name', 'partner_ids'] }],
    tabs: [
      { title: 'Meeting Details', fields: cols(['start', 'stop', 'duration', 'allday'], ['user_id', 'alarm_ids', 'location', 'videocall_location', 'categ_ids']).concat('description') },
      { title: 'Options', fields: ['privacy', 'show_as'] },
    ],
  },
});

// ---------------- Products (charges) ----------------
extend('product.product', { barcode: 'char', uom_po_id: 'm2o:uom.uom|Purchase UoM', weight: 'float', volume: 'float' });
{
  const g = models['product.product'].form!.tabs!.find((t) => t.title === 'General Information')!;
  g.fields.splice(g.fields.indexOf('uom_id') + 1, 0, 'uom_po_id');
  g.fields.splice(g.fields.indexOf('default_code') + 1, 0, 'barcode');
  models['product.product'].form!.tabs!.splice(2, 0, { title: 'Inventory', fields: ['weight', 'volume'] });
}

// ---------------- Journals ----------------
extend('account.journal', {
  bank_statements_source: 'sel:undefined=Undefined Yet,file_import=Import@undefined|Bank Feeds',
  inbound_payment_method_line_ids: 'o2m:account.payment.method.line/journal_id|Incoming Payments',
  outbound_payment_method_line_ids: 'o2m:account.payment.method.line/journal_id|Outgoing Payments',
  account_control_ids: 'm2m:account.account|Allowed accounts', restrict_mode_hash_table: 'bool|Lock Posted Entries with Hash',
  invoice_reference_type: 'sel:none=Open,partner=Based on Customer,invoice=Based on Invoice@invoice|Communication Type',
  invoice_reference_model: 'sel:odoo=Odoo,euro=European@odoo|Communication Standard',
  default_sheet_mapping_id: 'm2o:account.statement.import.sheet.mapping|Statement Import Map',
});
models['account.journal'].fields.inbound_payment_method_line_ids.filter = { payment_type: 'inbound' };
models['account.journal'].fields.outbound_payment_method_line_ids.filter = { payment_type: 'outbound' };
set('account.journal', {
  form: {
    sections: [{ fields: ['name', 'type', 'company_id'] }],
    tabs: [
      { title: 'Journal Entries', fields: cols(['default_account_id', 'suspense_account_id', 'profit_account_id', 'loss_account_id', 'refund_sequence'],
        ['code', 'is_in_hand_journal', 'currency_id', 'is_expenses_journal', 'report_label']).concat('bank_account_id', 'bank_statements_source') },
      { title: 'Incoming Payments', fields: ['inbound_payment_method_line_ids'] },
      { title: 'Outgoing Payments', fields: ['outbound_payment_method_line_ids'] },
      { title: 'Advanced Settings', fields: ['account_control_ids', 'restrict_mode_hash_table', 'invoice_reference_type', 'invoice_reference_model', 'default_sheet_mapping_id'] },
    ],
  },
});

// ---------------- Chart of accounts ----------------
extend('account.account', {
  allowed_journal_ids: 'm2m:account.journal|Allowed Journals',
  create_asset: 'sel:no=No,draft=Create in draft,validate=Create and validate@no|Automation',
});
set('account.account', {
  form: {
    sections: [{ fields: ['code', 'name'] }],
    tabs: [
      { title: 'Accounting', fields: cols(['account_type', 'is_security_deposit', 'non_trade_payable', 'tax_ids', 'allowed_journal_ids'], ['currency_id', 'deprecated', 'group_id', 'company_id', 'reconcile']) },
      { title: 'Automation', fields: ['create_asset'] },
      { title: 'Notes', fields: ['note'] },
    ],
  },
});
label('account.account', { account_type: 'Type' });

void ([] as Button[]);

// ---------------- Administration › Allow For Access › Menu Items ----------------
{
  const { menuPaths } = await import('../menu.ts');
  m('menu.access.config', 'Menu Access', {
    menu: `sel:${menuPaths().map((p) => p.replace(/[,=]/g, ' ')).join(',')}!|Menu`, group_ids: 'm2m:res.groups|Groups', active: 'bool@true',
  }, { rec: 'menu', order: 'menu', list: ['menu', 'group_ids'] });
  // option keys are the paths themselves; show them as-is
  models['menu.access.config'].fields.menu.options = menuPaths().map((p) => [p.replace(/[,=]/g, ' '), p.replace(/[,=]/g, ' ')]);
}

// ======================= screens 21–40: schedules, contacts, contact configuration =======================
// ports show their UN/LOCODE, vessels "[CODE] NAME", like the source dropdowns
models['freight.port'].display = '{code}';
models['freight.vessel'].display = '[{code}] {name}';

// ---------------- Sailing Schedule ----------------
{
  const sc = models['freight.schedule'];
  label('freight.schedule', { shipment_type_ids: 'Shipment Type', carrier_id: 'Carrier', voyage_number: 'Voyage Number', vessel_id: 'Vessel', scac_number: 'SCAC Number',
    last_port_call_id: 'Last Port of Call', next_port_call_id: 'Next Port of Call', exchange_rate: 'Exchange Rate', origin_port_id: 'Origin Port', destination_port_id: 'Destination Port',
    imo_number: 'IMO Number', service_name: 'Service Name', transit_time: 'TT(In days)', si_cutoff: 'SI Cut Off', sailing_date: 'Sailing Date', last_port_date: 'Last Port Of Call Date',
    next_port_date: 'Next Port Of Call Date', estimated_departure_date: 'ETD', actual_departure_date: 'ATD', estimated_arrival_date: 'ETA', actual_arrival_date: 'ATA',
    vessel_cut_off: 'Vessel Cut Off', vgm_cut_off: 'Vgm Cut Off', source: 'Source' });
  for (const f of ['shipment_type_ids', 'vessel_id', 'voyage_number', 'exchange_rate']) sc.fields[f].required = true;
  sc.fields.imo_number.readonly = true; // follows the vessel
  sc.fields.exchange_rate.default = 1;
  sc.fields.source.options = [['manual', 'Manual'], ['api', 'API']];
  sc.badge = 'source';
  sc.form = {
    sections: [
      { title: 'Carrier & Route', fields: cols(['shipment_type_ids', 'carrier_id', 'voyage_number', 'vessel_id', 'scac_number', 'last_port_call_id', 'next_port_call_id', 'exchange_rate'],
        ['origin_port_id', 'destination_port_id', 'imo_number', 'service_name', 'transit_time', 'si_cutoff', 'sailing_date', 'last_port_date', 'next_port_date']) },
      { title: 'Departure', half: true, cols: 1, fields: ['estimated_departure_date', 'actual_departure_date'] },
      { title: 'Arrival', half: true, cols: 1, fields: ['estimated_arrival_date', 'actual_arrival_date'] },
      { title: 'Cut-Off', half: true, cols: 1, fields: ['vessel_cut_off', 'vgm_cut_off'] },
    ],
    tabs: [{ title: 'Legs Details', fields: ['leg_ids'] }],
  };
}

// ---------------- Contacts ----------------
{
  const p = models['res.partner'];
  label('res.partner', { mark_as_default: 'Mark As Default', street: 'Address', vat: 'VAT', category_ids: 'Party Types', freight_carrier_id: 'Freight Carrier',
    container_ownership_ntn: 'Ownership NTN', function: 'Job Position', category_id: 'Tags', contact_person: 'Contact Person', title: 'Title', user_id: 'Salesperson', company_id: 'Company' });
  p.fields.category_ids.required = true;
  p.fields.name.placeholder = 'e.g. Brandom Freeman';
  p.fields.website.placeholder = 'e.g. https://www.odoo.com';
  p.fields.street.widget = 'address';
  p.fields.mark_as_default.widget = 'boolean_toggle';
  p.fields.mark_as_default.default = true;
  p.fields.image_1920.widget = 'image';
  p.fields.child_ids.widget = 'o2m_cards';
  p.fields.function.invisible = ['company_type', '=', 'company'];
  p.fields.title.invisible = ['company_type', '=', 'company'];
  p.title = ['name'];
  p.list = ['name', 'phone', 'email', 'user_id', 'city', 'country_id', 'company_id'];
  p.activity = true;
  p.kanban = { fields: ['category_ids', 'country_id'], image: 'image_1920', imageKind: 'is_company', tags: 'category_ids', plain: true };
  p.form = {
    sections: [{ fields: cols(['mark_as_default', 'street', 'vat', 'category_ids', 'freight_carrier_id', 'container_ownership_ntn'],
      ['function', 'phone', 'mobile', 'fax', 'email', 'website', 'title', 'category_id', 'contact_person']) }],
    tabs: [
      { title: 'Addresses', fields: ['child_ids'] },
      { title: 'Sales & Purchase', fields: ['user_id', 'property_payment_term_id', 'property_supplier_payment_term_id', 'property_account_position_id', 'ref', 'company_id', 'industry_id', 'lang'] },
      { title: 'Invoicing', fields: ['bank_ids', 'property_account_receivable_id', 'property_account_payable_id', 'amount_credit_limit'] },
      { title: 'Internal Notes', fields: ['comment', 'invoice_warn', 'invoice_warn_msg'] },
    ],
  };
  p.smart = [
    { label: 'Meetings', model: 'calendar.event', field: 'partner_ids', icon: 'calendar' },
    { label: 'Invoiced', model: 'account.move', field: 'partner_id', domain: [['move_type', 'in', ['out_invoice', 'out_refund']], ['state', '=', 'posted']], sum: 'amount_total_signed', money: true, icon: 'invoice' },
    { label: 'Despoist', model: 'security.deposit', field: 'partner_id', domain: [['state', '!=', 'draft']], sum: 'deposit_amount', icon: 'money' },
    { label: 'Billed', model: 'account.move', field: 'partner_id', domain: [['move_type', 'in', ['in_invoice', 'in_refund']], ['state', '=', 'posted']], sum: 'amount_total', money: true, icon: 'invoice' },
  ];
  p.actionMenu = [
    { name: 'action_send_sms', label: 'Send SMS Text Message', confirm: 'text:Message' },
    { name: 'action_grant_portal', label: 'Grant portal access', confirm: "yes:Create a portal user (login = this contact's email) for this contact?" },
  ];
}

// ---------------- Contact configuration ----------------
label('res.partner.category', { name: 'Tag Name', parent_id: 'Parent Category' });
models['res.partner.category'].fields.name.placeholder = 'e.g. "Consulting Services"';
models['res.partner.category'].fields.color.widget = 'color_picker';
models['res.partner.category'].fields.active.widget = 'boolean_toggle';
models['res.partner.category'].fields.active.default = true;
models['res.partner.category'].form = { sections: [{ fields: cols(['name', 'parent_id'], ['color', 'active']) }] };
models['res.partner.type'].fields.color.widget = 'color_picker';
label('res.partner.title', { name: 'Title', shortcut: 'Abbreviation' });
label('res.partner.industry', { name: 'Name', full_name: 'Full Name' });
for (const n of ['res.partner.title', 'res.partner.industry', 'uom.category', 'res.country.group', 'change.reason', 'shipment.change.reason', 'charge.type.tag']) models[n].editable = true;

Object.assign(models['res.partner'], { titleTop: 'company_type', titleSub: 'customer_code', titleImage: 'image_1920' });
models['res.partner'].fields.website.label = 'Website';
models['freight.schedule'].fields.name.label = 'Name';
models['freight.schedule'].fields.name.default = 'New Schedule';
models['res.partner'].listDisplay = true; // the source's Name column shows "CODE: NAME"

// ======================= screens 41–60: countries, states, country groups, banks, bank accounts =======================
extend('res.country', {
  code3: 'char|Country Code (3-letter)', numeric_code: 'char|Country Code (numeric)', enforce_cities: 'bool|Enforce Cities@true', vat_label: 'char|Vat Label',
  zip_required: 'bool|Zip Required@true', state_required: 'bool|State Required',
});
label('res.country', { name: 'Country Name', code: 'Country Code', currency_id: 'Currency', phone_code: 'Country Calling Code', vat_report_label: 'Vat Report Label', state_ids: 'States' });
models['res.country'].fields.vat_report_label.default = 'VAT';
models['res.country'].list = ['name', 'code', 'code3', 'numeric_code'];
models['res.country'].order = 'name';
models['res.country'].title = [];
models['res.country'].flag = 'code';
models['res.country'].smart = [{ label: 'Cities', model: 'res.city', field: 'country_id', icon: 'globe' }];
models['res.country'].form = { sections: [
  { fields: cols(['name', 'currency_id', 'code', 'code3', 'numeric_code'], ['phone_code', 'enforce_cities', 'vat_label', 'vat_report_label', 'zip_required', 'state_required']) },
  { title: 'States', fields: ['state_ids'] },
] };
label('res.country.state', { name: 'State Name', code: 'State Code', country_id: 'Country' });
models['res.country.state'].display = '{name} ({country_id.code})';
models['res.country.state'].title = [];
models['res.country.state'].form = { sections: [{ cols: 1, fields: ['name', 'code', 'country_id'] }] };

m('product.pricelist', 'Pricelist', {
  name: 'char!|Pricelist Name', discount_policy: 'sel:with_discount=Discount included in the price,without_discount=Show public price & discount to the customer@with_discount|Discount Policy',
  currency_id: 'm2o:res.currency|Currency', company_id: 'm2o:res.company|Company', active: 'bool@true',
}, { order: 'name', list: ['name', 'discount_policy', 'currency_id', 'company_id'] });
extend('res.country.group', { pricelist_ids: 'm2m:product.pricelist|Pricelists' });
label('res.country.group', { name: 'Group Name', country_ids: 'Countries' });
models['res.country.group'].fields.pricelist_ids.widget = 'm2m_table';
models['res.country.group'].form = { sections: [{ fields: ['country_ids'] }, { fields: ['pricelist_ids'] }] };

extend('res.bank', { street2: 'char|Street 2', zip: 'char|ZIP', state_id: 'm2o:res.country.state|State', city_id: 'm2o:res.city|City' });
label('res.bank', { name: 'Name', iban_number: 'IBAN Number', bic: 'Swift/BIC Code', street: 'Bank Address', phone: 'Phone', email: 'Email', country_id: 'Country' });
models['res.bank'].fields.street.widget = 'address';
models['res.bank'].title = [];
models['res.bank'].form = { sections: [{ fields: cols(['name', 'iban_number'], ['bic']) }, { fields: cols(['street'], ['phone', 'email']) }] };

extend('res.partner.bank', { sequence: 'int|Sequence@10' });
label('res.partner.bank', { acc_number: 'Account Number', bank_id: 'Bank', company_id: 'Company', partner_id: 'Account Holder', currency_id: 'Currency', acc_holder_name: 'Account Holder Name' });
models['res.partner.bank'].display = '{acc_number} - {bank_id.name}';
models['res.partner.bank'].order = 'sequence, id';
models['res.partner.bank'].list = ['acc_number', 'bank_id', 'company_id', 'partner_id'];
models['res.partner.bank'].title = [];
models['res.partner.bank'].form = { sections: [{ fields: cols(['acc_number', 'company_id', 'partner_id'], ['bank_id', 'currency_id', 'acc_holder_name']) }] };
models['res.country.state'].order = 'code, id';
models['res.country.group'].order = 'id';

models['res.country'].form!.tabs = [];
// chatter where the source has one: forms listed in original-forms.txt carry message_ids or not; others keep the default rule
{
  const { readFileSync } = await import('node:fs');
  const txt = readFileSync(new URL('./original-forms.txt', import.meta.url), 'utf8');
  for (const block of txt.split(/^## /m).slice(1)) {
    const name = block.split('\n')[0].trim();
    if (models[name]) models[name].chatter = /\bmessage_ids\b/.test(block);
  }
  for (const n of ['res.country', 'res.country.state', 'res.country.group', 'res.bank', 'res.partner.bank', 'res.partner.title', 'res.partner.industry', 'res.partner.category']) models[n].chatter = false;
  for (const mo of Object.values(models)) mo.chatter ??= !!mo.state || ['res.partner', 'calendar.event'].includes(mo.name);
}
models['res.country.group'].editable = false;
