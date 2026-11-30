import { m } from '../meta.ts';

const active = { active: 'bool|Active@true' };

m('res.currency', 'Currency', {
  name: 'char!|Currency', full_name: 'char|Name', symbol: 'char', position: 'sel:before,after@before',
  rounding: 'float@0.01', rate_ids: 'o2m:res.currency.rate/currency_id|Rates', ...active,
}, { order: 'name', search: ['name', 'full_name'], list: ['name', 'full_name', 'symbol'] });
m('res.currency.rate', 'Currency Rate', {
  currency_id: 'm2o:res.currency!', name: 'date!|Date@today', rate: 'float!|Rate (per company currency)@1', company_id: 'm2o:res.company',
}, { order: 'name desc', rec: 'name' });

m('res.country.group', 'Country Group', { name: 'char!', country_ids: 'm2m:res.country|Countries' }, { order: 'name' });
m('res.country', 'Country', {
  name: 'char!|Country Name', code: 'char!|Country Code', phone_code: 'int', currency_id: 'm2o:res.currency', vat_report_label: 'char',
  state_ids: 'o2m:res.country.state/country_id|States',
}, { order: 'name', search: ['name', 'code'], list: ['name', 'code', 'phone_code', 'currency_id'] });
m('res.country.state', 'Fed. State', { name: 'char!|State Name', code: 'char!|State Code', country_id: 'm2o:res.country!' }, { order: 'name', search: ['name', 'code'] });
m('res.city', 'City', { name: 'char!', code: 'char', country_id: 'm2o:res.country!', state_id: 'm2o:res.country.state', zipcode: 'char' }, { order: 'name' });

m('res.bank', 'Bank', { name: 'char!', bic: 'char|Swift/BIC Code', iban_number: 'char|IBAN', street: 'char', city: 'char', country_id: 'm2o:res.country', email: 'char', phone: 'char', ...active }, { order: 'name' });
m('res.partner.bank', 'Bank Account', {
  acc_number: 'char!|Account Number', partner_id: 'm2o:res.partner!|Account Holder', bank_id: 'm2o:res.bank', acc_holder_name: 'char|Holder Name',
  currency_id: 'm2o:res.currency', visible_on_report: 'bool', company_id: 'm2o:res.company', ...active,
}, { rec: 'acc_number' });

m('res.partner.title', 'Contact Title', { name: 'char!|Title', shortcut: 'char|Abbreviation' }, { order: 'name' });
m('res.partner.industry', 'Industry', { name: 'char!', full_name: 'char', ...active }, { order: 'name' });
m('res.partner.category', 'Contact Tag', { name: 'char!|Tag Name', color: 'int', parent_id: 'm2o:res.partner.category', ...active }, { order: 'name' });
m('res.partner.type', 'Party Type', {
  name: 'char!', code: 'char', color: 'int', is_vendor: 'bool', is_gl_account_user: 'bool|GL Account User',
}, { order: 'name', list: ['name', 'code', 'is_vendor', 'is_gl_account_user'] });

m('res.partner', 'Contact', {
  name: 'char!', is_company: 'bool|Is a Company@true', parent_id: 'm2o:res.partner|Related Company',
  type: 'sel:contact,invoice=Invoice Address,delivery=Delivery Address,other=Other Address,private=Private Address@contact|Address Type',
  customer_code: 'char', contact_person: 'char', mark_as_default: 'bool',
  street: 'char', street2: 'char', city: 'char', city_id: 'm2o:res.city|City', state_id: 'm2o:res.country.state|State', zip: 'char', country_id: 'm2o:res.country',
  vat: 'char|Tax ID / NTN', category_ids: 'm2m:res.partner.type|Party Types', category_id: 'm2m:res.partner.category|Tags',
  freight_carrier_id: 'm2o:freight.carrier|Shipping Line', container_ownership_ntn: 'char|Ownership NTN',
  function: 'char|Job Position', phone: 'char', mobile: 'char', fax: 'char', email: 'char', website: 'char', title: 'm2o:res.partner.title',
  is_principal: '~bool|Principal', user_id: 'm2o:res.users|Salesperson', ref: 'char|Reference', industry_id: 'm2o:res.partner.industry',
  property_payment_term_id: 'm2o:account.payment.term|Customer Payment Terms', property_supplier_payment_term_id: 'm2o:account.payment.term|Vendor Payment Terms',
  property_account_receivable_id: 'm2o:account.account|Account Receivable', property_account_payable_id: 'm2o:account.account|Account Payable',
  amount_credit_limit: 'money|Internal Credit Limit', comment: 'text|Internal Notes',
  child_ids: 'o2m:res.partner/parent_id|Addresses', bank_ids: 'o2m:res.partner.bank/partner_id|Bank Accounts',
  company_id: 'm2o:res.company', ...active,
}, {
  order: 'name', search: ['name', 'email', 'customer_code', 'vat'],
  list: ['name', 'customer_code', 'phone', 'email', 'city', 'country_id', 'category_ids'],
  form: {
    sections: [
      { fields: ['name', 'is_company', 'parent_id', 'type', 'customer_code', 'contact_person', 'mark_as_default'] },
      { title: 'Address', fields: ['street', 'street2', 'city_id', 'city', 'state_id', 'zip', 'country_id', 'vat', 'category_ids', 'freight_carrier_id', 'container_ownership_ntn'] },
      { title: 'Contact', fields: ['function', 'phone', 'mobile', 'fax', 'email', 'website', 'title', 'category_id'] },
    ],
    tabs: [
      { title: 'Addresses', fields: ['child_ids'] },
      { title: 'Sales & Purchase', fields: ['user_id', 'property_payment_term_id', 'property_supplier_payment_term_id', 'ref', 'company_id', 'industry_id'] },
      { title: 'Invoicing', fields: ['bank_ids', 'property_account_receivable_id', 'property_account_payable_id', 'amount_credit_limit'] },
      { title: 'Internal Notes', fields: ['comment'] },
    ],
  },
});

m('res.company', 'Company', {
  name: 'char!|Company Name', code: 'char', currency_id: 'm2o:res.currency!', logo: 'bin', report_header: 'html|Report Tagline',
  street: 'char', street2: 'char', city: 'char', state_id: 'm2o:res.country.state', zip: 'char', country_id: 'm2o:res.country',
  email: 'char', phone: 'char', website: 'char', vat: 'char|Tax ID / NTN', customs_reg_number: 'char|Customs Registration Number',
  agent_iata_code: 'char', agent_iata_number: 'char', un_location_id: 'm2o:freight.un.location|UN/LOCODE', date_of_incorporation: 'date',
  weight_uom_id: 'm2o:uom.uom', volume_uom_id: 'm2o:uom.uom', dimension_uom_id: 'm2o:uom.uom', pack_uom_id: 'm2o:uom.uom|Packs UoM',
  volumetric_divider_value: 'int@6000', invoice_date_based_on_sailing_eta: 'bool|Invoice Date Based on Sailing/Arrival Date',
  account_credit_limit: 'bool|Enable Credit Limit', account_default_credit_limit: 'money|Default Credit Limit', credit_limit_type: 'sel:warning,block@warning',
  default_receivable_account_id: 'm2o:account.account', default_payable_account_id: 'm2o:account.account',
  income_currency_exchange_account_id: 'm2o:account.account|Exchange Gain Account', expense_currency_exchange_account_id: 'm2o:account.account|Exchange Loss Account',
  pdc_receivable_account_id: 'm2o:account.account', pdc_payable_account_id: 'm2o:account.account',
  security_deposit_account_id: 'm2o:account.account|Security Deposit (Received)', security_deposit_in_hand_account_id: 'm2o:account.account|Security Deposit (Paid)',
  export_journal_id: 'm2o:account.journal', import_journal_id: 'm2o:account.journal',
  commission_account_id: 'm2o:account.account', import_commission_account_id: 'm2o:account.account', export_commission_account_id: 'm2o:account.account',
  detention_commission_account_id: 'm2o:account.account', margin_income_account_id: 'm2o:account.account',
  principal_remittance_account_id: 'm2o:account.account', wip_account_id: 'm2o:account.account|WIP Account',
  multi_customer_allow_invoice: 'bool|Allow Multi Customer To Invoice', fiscalyear_lock_date: 'date|Lock Date',
}, { order: 'name', list: ['name', 'code', 'currency_id', 'city', 'country_id'] });

m('res.user.role', 'Department', { name: 'char!', group_ids: 'm2m:res.groups|Groups', ...active }, { order: 'name' });
m('res.groups', 'Group', {
  name: 'char!', category: 'char|Application', comment: 'text',
  model_access_ids: 'o2m:model.access.config/group_id|Access Rights',
}, { order: 'name', list: ['name', 'category'] });
m('model.access.config', 'Model Access', {
  group_id: 'm2o:res.groups!', model: 'sel:_!|Model', perm_read: 'bool|Read@true', perm_write: 'bool|Write', perm_create: 'bool|Create', perm_unlink: 'bool|Delete', ...active,
}, { rec: 'model' });
m('res.users', 'User', {
  name: 'char!', login: 'char!', password: 'char', email: 'char', company_id: 'm2o:res.company!', is_admin: 'bool|Administrator',
  groups_id: 'm2m:res.groups|Groups', user_role_id: 'm2o:res.user.role|Department', approver_id: 'm2o:res.users|Manager/Document Approver',
  is_approval_authority: 'bool', team_ids: 'm2m:sale.team|Sales Teams', signature: 'html', ...active,
}, { order: 'name', search: ['name', 'login'], list: ['name', 'login', 'email', 'company_id', 'user_role_id', 'is_admin'] });
m('sale.team', 'Sales Team', {
  name: 'char!|Sales Team', user_id: 'm2o:res.users|Team Leader', member_ids: 'm2m:res.users|Salespersons', sequence: 'int@10', company_id: 'm2o:res.company', ...active,
});

m('uom.category', 'UoM Category', { name: 'char!' }, { order: 'name' });
m('uom.uom', 'Unit of Measure', {
  name: 'char!|Unit of Measure', category_id: 'm2o:uom.category!', uom_type: 'sel:reference=Reference Unit,bigger,smaller@reference|Type',
  factor: 'float!|Ratio@1', rounding: 'float@0.01', transport_mode_ids: 'm2m:transport.mode|Transport Modes', ...active,
}, { order: 'name', list: ['name', 'category_id', 'uom_type', 'factor'] });

m('product.category', 'Product Category', {
  name: 'char!', parent_id: 'm2o:product.category', property_account_income_categ_id: 'm2o:account.account|Income Account',
  property_account_expense_categ_id: 'm2o:account.account|Expense Account',
}, { order: 'name' });
m('product.product', 'Charge / Product', {
  name: 'char!|Product Name', default_code: 'char|Internal Reference', detailed_type: 'sel:service,consu=Consumable@service|Product Type',
  categ_id: 'm2o:product.category|Product Category', uom_id: 'm2o:uom.uom|Unit of Measure', list_price: 'money|Sales Price', standard_price: 'money|Cost',
  taxes_id: 'm2m:account.tax|Customer Taxes', supplier_taxes_id: 'm2m:account.tax|Vendor Taxes', sale_ok: 'bool|Can be Sold@true', purchase_ok: 'bool|Can be Purchased@true',
  measurement_basis_id: 'm2o:freight.measurement.basis', charge_type: 'sel:destination,freight,detention,origin,other',
  charge_type_tag_id: 'm2o:charge.type.tag', party_type_ids: 'm2m:res.partner.type|Parties', allow_zero_invoice: 'bool', is_empty_charge: 'bool|Is Empty',
  used_in_accounting: 'bool',
  property_account_income_id: 'm2o:account.account|Income Account', property_account_expense_id: 'm2o:account.account|Expense Account',
  margin_income_account_id: 'm2o:account.account', margin_expense_account_id: 'm2o:account.account', commission_income_account_id: 'm2o:account.account',
  sharing_income_account_id: 'm2o:account.account', detention_account_id: 'm2o:account.account',
  description: 'text', company_id: 'm2o:res.company', ...active,
}, {
  order: 'name', search: ['name', 'default_code'], list: ['name', 'default_code', 'charge_type', 'measurement_basis_id', 'list_price', 'standard_price'],
  form: {
    sections: [{ fields: ['name', 'sale_ok', 'purchase_ok'] }],
    tabs: [
      { title: 'General Information', fields: ['detailed_type', 'measurement_basis_id', 'charge_type', 'party_type_ids', 'detention_account_id', 'charge_type_tag_id', 'uom_id', 'list_price', 'taxes_id', 'standard_price', 'categ_id', 'default_code', 'allow_zero_invoice', 'is_empty_charge', 'company_id', 'description'] },
      { title: 'Purchase', fields: ['supplier_taxes_id'] },
      { title: 'Accounting', fields: ['property_account_income_id', 'margin_income_account_id', 'commission_income_account_id', 'sharing_income_account_id', 'property_account_expense_id', 'margin_expense_account_id'] },
    ],
  },
});

m('ir.sequence', 'Sequence', {
  name: 'char!', code: 'char!|Sequence Code', prefix: 'char', suffix: 'char', padding: 'int@5', number_next: 'int|Next Number@1', ...active,
}, { order: 'name', list: ['name', 'code', 'prefix', 'suffix', 'padding', 'number_next'] });

m('mail.message', 'Message', {
  res_model: 'char|Related Model', res_id: 'int|Related Record', body: 'html', author_id: 'm2o:res.users|Author',
  message_type: 'sel:comment,notification@comment', subject: 'char',
}, { rec: 'subject', order: 'id desc' });

m('mail.server', 'Mail Server', {
  name: 'char!|Description', direction: 'sel:outgoing,incoming@outgoing', host: 'char!|Server', port: 'int@587', user: 'char|Username',
  smtp_encryption: 'sel:none,starttls=TLS (STARTTLS),ssl=SSL/TLS@starttls|Connection Security', sequence: 'int@10', company_id: 'm2o:res.company', ...active,
}, { list: ['name', 'direction', 'host', 'port', 'user'] });
m('mail.template', 'Email Template', {
  name: 'char!', model: 'char|Applies to', subject: 'char', email_from: 'char|From', email_to: 'char|To (Emails)', body_html: 'html|Body',
});
m('res.lang', 'Language', { name: 'char!', code: 'char!|Locale Code', iso_code: 'char', date_format: 'char@%m/%d/%Y', ...active }, { order: 'name' });
