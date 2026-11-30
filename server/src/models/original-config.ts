/**
 * Configuration screens aligned with the source app's form views (original-forms2.txt): fields the clone was missing,
 * the small line models those screens embed, and the original section/tab layout for every screen without a hand-made form.
 * Most of these are settings that are stored and shown; workflows that do not use them yet are listed in the README.
 */
import { m, extend, models, type Section } from '../meta.ts';
import { menuPaths } from '../menu.ts';

const sel = (pairs: string) => pairs; // readability: 'a=Label A,b=Label B'

// ---------------- line models embedded in the configuration forms ----------------
m('account.payment.term.line', 'Payment Terms Line', {
  payment_id: 'm2o:account.payment.term!', value: 'sel:balance=Balance,percent=Percent,fixed=Fixed Amount!@balance|Type', value_amount: 'float|Value',
  days: 'int|Number of Days', option: 'sel:day_after_invoice_date=days after the invoice date,after_invoice_month=days after the end of the invoice month,day_following_month=of the following month,day_current_month=of the current month@day_after_invoice_date|Options',
  day_of_the_month: 'int|Day of the month', sequence: 'int@10',
}, { order: 'sequence, id', list: ['value', 'value_amount', 'days', 'option'] });
m('account.tax.group', 'Tax Group', { name: 'char!', sequence: 'int@10', country_id: 'm2o:res.country' }, { order: 'sequence, id' });
m('account.tax.repartition.line', 'Tax Distribution Line', {
  invoice_tax_id: 'm2o:account.tax', refund_tax_id: 'm2o:account.tax', factor_percent: 'float|%@100', repartition_type: `sel:${sel('base=Base,tax=of tax')}!@base|Based On`,
  account_id: 'm2o:account.account|Account', use_in_tax_closing: 'bool|Tax Grids', sequence: 'int@1',
}, { order: 'sequence, id', list: ['factor_percent', 'repartition_type', 'account_id'] });
m('account.reconcile.model.line', 'Reconcile Model Line', {
  model_id: 'm2o:account.reconcile.model!', account_id: 'm2o:account.account!|Account', label: 'char|Journal Item Label', journal_id: 'm2o:account.journal|Journal',
  amount_type: `sel:${sel('fixed=Fixed,percentage=Percentage of balance,percentage_st_line=Percentage of statement line,regex=From label')}!@percentage|Amount Type`,
  amount_string: 'char|Amount@100', tax_ids: 'm2m:account.tax|Taxes', analytic_account_id: 'm2o:account.analytic.account|Analytic Account', sequence: 'int@10',
}, { order: 'sequence, id', list: ['account_id', 'amount_type', 'amount_string', 'tax_ids', 'label'] });
m('account.reconcile.model.partner.mapping', 'Partner Mapping', {
  model_id: 'm2o:account.reconcile.model!', partner_id: 'm2o:res.partner!|Partner', payment_ref_regex: 'char|Find Text in Label', narration_regex: 'char|Find Text in Notes',
}, { list: ['payment_ref_regex', 'narration_regex', 'partner_id'] });
m('account.fiscal.position.account', 'Account Mapping', {
  position_id: 'm2o:account.fiscal.position!', account_src_id: 'm2o:account.account!|Account on Product', account_dest_id: 'm2o:account.account!|Account to Use Instead',
}, { list: ['account_src_id', 'account_dest_id'] });
m('account.analytic.distribution', 'Analytic Distribution', {
  tag_id: 'm2o:account.analytic.tag!', account_id: 'm2o:account.analytic.account!|Analytic Account', percentage: 'float|Percentage@100',
}, { list: ['account_id', 'percentage'] });
m('product.packaging', 'Product Packaging', { product_id: 'm2o:product.product', name: 'char!|Packaging', qty: 'float|Contained Quantity@1', barcode: 'char' }, { list: ['name', 'qty', 'barcode'] });
m('payment.icon', 'Payment Icon', { name: 'char!' }, { order: 'name' });
m('stimulsoft.mrt.report.product', 'Product Report', {
  report_id: 'm2o:stimulsoft.mrt.report!', product_id: 'm2o:freight.product|Freight Product', mrt_file: 'bin|Template (.mrt)',
}, { list: ['product_id'] });
m('product.json.specification.dependency', 'Dependency Specification', {
  specification_id: 'm2o:product.json.specification!', dependency_id: 'm2o:product.json.specification|Specification', field_name: 'char|Field',
}, { list: ['dependency_id', 'field_name'] });
m('freight.sequence', 'Serial Number', {
  name: 'char!', code: 'char', ir_model_id: 'sel:-!|Model', ir_field_id: 'char!|Field', date_field_id: 'char|Date Field', company_id: 'm2o:res.company!',
  ir_sequence_id: 'm2o:ir.sequence!|Sequence', sequence_format: 'char!|Format', number_increment: 'int!|Step@1', padding: 'int!|Sequence Size@5',
  freight_product_id: 'm2o:freight.product|Freight Product', active: 'bool@true', sequence: 'int@10',
}, { order: 'sequence, id', list: ['name', 'code', 'ir_model_id', 'ir_field_id', 'sequence_format', 'padding'] });
m('account.finance.report.section', 'Report Section', {
  report_id: 'm2o:account.finance.report!', name: 'char!', code: 'char', sequence: 'int@10', formula: 'char', account_type: 'char|Account Type', sign: 'sel:1=Normal,-1=Reverse@1',
}, { order: 'sequence, id', list: ['name', 'code', 'formula', 'sign'] });
m('account.finance.report', 'Account Finance Report', {
  name: 'char!', has_date_range: 'bool|Based on date ranges', is_tax_report: 'bool|Is Tax Report?', allow_comparison: 'bool|Allow Comparison',
  allow_filter_by_journal: 'bool|Allow Filter By Journal', allow_filter_by_journal_group: 'bool|Allow Filter By Journal Group', company_id: 'm2o:res.company',
  country_id: 'm2o:res.country', parent_menu_id: 'sel:-|Parent Menu', menu_id: 'sel:-|Report Menu', is_expanded: 'bool|Is Expanded',
  section_ids: 'o2m:account.finance.report.section/report_id|Sections',
}, { order: 'name', list: ['name', 'company_id', 'country_id'] });

// ---------------- fields the source shows on these screens ----------------
extend('res.company', { tz: 'sel:-|Time Zone', mobile: 'char', parent_id: 'm2o:res.company|Parent Company', company_registry: 'char|Company Registry' });
extend('product.product', { priority: 'sel:0=Normal,1=Favorite@0|Favorite', packaging_ids: 'o2m:product.packaging/product_id|Product Packages' });
extend('account.move.line', { tax_audit: '~char|Tax Audit String', analytic_line_ids: 'o2m:account.analytic.line/move_line_id|Analytic lines' });
extend('account.payment.term', { line_ids: 'o2m:account.payment.term.line/payment_id|Terms' });
extend('account.reconcile.model', {
  auto_reconcile: 'bool|Auto-validate', to_check: 'bool|To Check', past_months_limit: 'int|Search Months Limit@18',
  matching_order: 'sel:old_first=Oldest first,new_first=Newest first@old_first|Matching Order', match_journal_ids: 'm2m:account.journal|Journals Availability',
  match_nature: 'sel:amount_received=Received,amount_paid=Paid,both=Paid/Received@both|Amount Type', match_amount: 'sel:lower=Is Lower Than,greater=Is Greater Than,between=Is Between|Amount Condition',
  match_amount_min: 'float|Amount Min Parameter', match_amount_max: 'float|Amount Max Parameter', allow_payment_tolerance: 'bool|Payment Tolerance', payment_tolerance_param: 'float|Gap',
  payment_tolerance_type: 'sel:percentage=in percentage,fixed_amount=in amount@percentage|Payment Tolerance Type', match_same_currency: 'bool|Same Currency@true',
  match_text_location_label: 'bool|Match Text Location Label@true', match_text_location_note: 'bool|Match Text Location Note', match_text_location_reference: 'bool|Match Text Location Reference',
  match_label_param: 'char|Label Parameter', match_note: 'sel:contains=Contains,not_contains=Not Contains,match_regex=Match Regex|Note', match_note_param: 'char|Note Parameter',
  match_transaction_type: 'sel:contains=Contains,not_contains=Not Contains,match_regex=Match Regex|Transaction Type', match_transaction_type_param: 'char|Transaction Type Parameter',
  match_partner: 'bool|Partner should be set', match_partner_ids: 'm2m:res.partner|Only Those Partners', match_partner_category_ids: 'm2m:res.partner.category|Only Those Partner Categories',
  line_ids: 'o2m:account.reconcile.model.line/model_id|Counterpart Entries', partner_mapping_line_ids: 'o2m:account.reconcile.model.partner.mapping/model_id|Partner Mapping Lines',
});
extend('account.tax', {
  tax_scope: 'sel:service=Services,consu=Goods|Tax Scope', children_tax_ids: 'm2m:account.tax|Children Taxes', include_base_amount: 'bool|Affect Base of Subsequent Taxes',
  is_base_affected: 'bool|Base Affected by Previous Taxes@true', analytic: 'bool|Include in Analytic Cost', tax_group_id: 'm2o:account.tax.group|Tax Group',
  tax_exigibility: 'sel:on_invoice=Based on Invoice,on_payment=Based on Payment@on_invoice|Tax Exigibility', cash_basis_transition_account_id: 'm2o:account.account|Cash Basis Transition Account',
  invoice_repartition_line_ids: 'o2m:account.tax.repartition.line/invoice_tax_id|Distribution for Invoices', refund_repartition_line_ids: 'o2m:account.tax.repartition.line/refund_tax_id|Distribution for Credit Notes',
  country_id: 'm2o:res.country|Country',
});
extend('res.currency', {
  currency_unit_label: 'char|Currency Unit', currency_subunit_label: 'char|Currency Subunit', is_fixed_rate_currency: 'bool|Enable Fixed Rate', fixed_rate: 'float|Fixed Rate',
  fetch_exchange_rate: 'bool|Fetch exchange Rate',
});
extend('account.fiscal.position', {
  vat_required: 'bool|VAT required', foreign_vat: 'char|Foreign Tax ID', country_group_id: 'm2o:res.country.group|Country Group', state_ids: 'm2m:res.country.state|Federal States',
  zip_from: 'char|Zip Range From', zip_to: 'char|Zip Range To', account_ids: 'o2m:account.fiscal.position.account/position_id|Account Mapping',
});
extend('account.analytic.line', {
  tag_ids: 'm2m:account.analytic.tag|Tags', ref: 'char|Ref.', unit_amount: 'float|Quantity', product_id: 'm2o:product.product|Product', product_uom_id: 'm2o:uom.uom|Unit of Measure',
  general_account_id: 'm2o:account.account|Financial Account', move_line_id: 'm2o:account.move.line|Journal Item',
});
extend('account.analytic.account', { currency_id: 'm2o:res.currency|Currency' });
extend('account.analytic.tag', { active_analytic_distribution: 'bool|Analytic Distribution', analytic_distribution_ids: 'o2m:account.analytic.distribution/tag_id|Analytic Accounts' });
extend('account.analytic.default', { analytic_tag_ids: 'm2m:account.analytic.tag|Analytic Tags', user_id: 'm2o:res.users|User' });
extend('payment.acquirer', {
  description: 'html', display_as: 'char|Displayed as', payment_icon_ids: 'm2m:payment.icon|Supported Payment Icons', allow_tokenization: 'bool|Allow Saving Payment Methods',
  capture_manually: 'bool|Capture Amount Manually', qr_code: 'bool|Enable QR Codes', country_ids: 'm2m:res.country|Countries', fees_active: 'bool|Add Extra Fees',
  fees_dom_fixed: 'float|Fixed domestic fees', fees_dom_var: 'float|Variable domestic fees (in percents)', fees_int_fixed: 'float|Fixed international fees',
  fees_int_var: 'float|Variable international fees (in percents)', pre_msg: 'html|Help Message', pending_msg: 'html|Pending Message', auth_msg: 'html|Authorize Message',
  done_msg: 'html|Done Message', cancel_msg: 'html|Canceled Message',
});
extend('uom.category', { uom_ids: 'o2m:uom.uom/category_id|Units of Measure' });
extend('freight.product', { model_id: 'sel:-|Model' });
extend('freight.container.type', {
  tare_weight_uom_id: 'm2o:uom.uom|Tare Weight Unit', max_gross_weight_uom_id: 'm2o:uom.uom|Max Gross Unit', max_cargo_weight_uom_id: 'm2o:uom.uom|Max Cargo Unit',
  net_weight_uom_id: 'm2o:uom.uom|Net Weight Unit', cubic_capacity_uom_id: 'm2o:uom.uom|Cubic Capacity Unit', outer_uom_id: 'm2o:uom.uom|Outer Measurement Unit', inner_uom_id: 'm2o:uom.uom|Inner Measurement Unit',
});
extend('freight.un.location', {
  source: '~sel:manual=Manual@manual|Source', related_model: 'sel:freight.port.terminal=Port Terminal,freight.port=Ports,freight.warehouse.depot=Warehouse Depot|Location', reference_id: 'int|Location Reference',
});
extend('freight.document.type', { model_id: 'sel:-|Related Model' });
extend('docx.template', { res_model_id: 'sel:-|Module', company_ids: 'm2m:res.company|Allowed Companies', view_type: 'sel:list=List,form=Form,both=Both@form|Data Representation', show_wizard: 'bool|Show Wizard' });
extend('mail.template', {
  model_id: 'sel:-|Applies to', attachment_ids: 'm2m:ir.attachment|Attachments', use_default_to: 'bool|Default recipients', partner_to: 'char|To (Partners)', email_cc: 'char|Cc',
  reply_to: 'char|Reply To', scheduled_date: 'char|Scheduled Date', lang: 'char|Language', mail_server_id: 'm2o:mail.server|Outgoing Mail Server', auto_delete: 'bool|Auto Delete@true',
  report_template: 'm2o:stimulsoft.mrt.report|Optional report to print and attach', report_name: 'char|Report Filename',
});
extend('res.lang', {
  url_code: 'char|URL Code', direction: 'sel:ltr=Left-to-Right,rtl=Right-to-Left@ltr|Direction', grouping: 'char|Separator Format@[3,0]', decimal_point: 'char|Decimal Separator@.',
  thousands_sep: 'char|Thousands Separator@,', time_format: 'char|Time Format@%H:%M:%S', week_start: 'sel:1=Monday,2=Tuesday,3=Wednesday,4=Thursday,5=Friday,6=Saturday,7=Sunday@1|First Day of Week',
});
extend('container.activity.type', { activity_code: 'char|Activity Code', activity_mode: 'sel:import=IMPORT,export=EXPORT,null=NONE@null|Activity Mode' });
extend('freight.location.type', { model_id: 'sel:-|Model', field_id: 'char|Field' });
extend('product.json.specification', {
  model_id: 'sel:-|Model', product_domain: 'text|Product Domain', empty_string_for_non_bool: 'bool|Empty String (Non-Bool)', keep_structure: 'bool|Keep Structure',
  dependency_spec_ids: 'o2m:product.json.specification.dependency/specification_id|Dependency With Specification',
});
extend('res.user.role', { groups_id: 'm2m:res.groups|Groups' });
extend('account.asset', { prorata_date: 'date|Prorata Date' });
extend('stimulsoft.mrt.report', {
  res_model_id: 'sel:-|Module', output_type: 'sel:pdf=PDF,html=HTML Preview@pdf|Output Type', stationery_mrt_file: 'bin|Stationery Template (.mrt)', show_wizard: 'bool|Show Wizard',
  document_type_id: 'm2o:freight.document.type|Document Type', freight_product_based_format: 'bool|Product Based Reporting',
  product_report_ids: 'o2m:stimulsoft.mrt.report.product/report_id|Product Reports',
});
extend('edi.template', {
  model_id: 'sel:-|Model', comman_xpath: '~char|Comman Xpath', export_json_spec_id: 'm2o:product.json.specification|Export Json Spec', export_xsd_file: 'bin|Export XSD File', import_edi_file: 'bin|EDI File',
});
extend('edi.data.map.type', { model_id: 'sel:-|Model', field_id: 'char|Field' });
extend('account.type.sequence', { account_type_id: 'sel:-|Account Type' });
extend('account.statement.import.sheet.mapping', {
  float_thousands_sep: 'sel:dot=dot (.),comma=comma (,),none=none@comma|Thousands Separator',
  file_encoding: 'sel:utf-8=UTF-8,utf-8-sig=UTF-8 (with BOM),utf-16=UTF-16,windows-1252=Western (Windows-1252),iso-8859-1=Western (Latin-1 / ISO 8859-1)@utf-8|Encoding',
  quotechar: 'char|Text qualifier@"', debit_value: 'char|Debit Value', credit_value: 'char|Credit Value', currency_column: 'char|Currency Column', balance_column: 'char|Balance Column',
  original_currency_column: 'char|Original Currency Column', original_amount_column: 'char|Original Amount Column', debit_credit_column: 'char|Debit/credit column',
  transaction_id_column: 'char|Unique transaction ID column', notes_column: 'char|Notes Column', bank_name_column: 'char|Bank Name Column', bank_account_column: 'char|Bank Account Column',
});
extend('nvocc.shipment.container', {
  container_code_id: '~m2o:freight.container.iso.code|ISO Code', marksnnums: 'char|MarksnNums', container_temperature_uom_id: 'm2o:uom.uom|Container Temperature Uom',
  over_height_uom_id: 'm2o:uom.uom|Over Height Uom', over_width_uom_id: 'm2o:uom.uom|Over Width Uom', is_req_loading_handling: 'sel:loading=Loading,handling=Handling|Is REQ Loading/Handling',
  description: 'text|Description',
});
extend('account.cheque.book', { bank_id: 'm2o:res.bank|Bank' });

// selections whose options are the clone's own models / menus / time zones
const modelOptions = (): [string, string][] => Object.values(models).map((mo) => [mo.name, mo.label]).sort((a, b) => a[1].localeCompare(b[1]));
for (const [mo, f] of [['freight.sequence', 'ir_model_id'], ['freight.product', 'model_id'], ['freight.document.type', 'model_id'], ['docx.template', 'res_model_id'], ['mail.template', 'model_id'],
  ['freight.location.type', 'model_id'], ['product.json.specification', 'model_id'], ['stimulsoft.mrt.report', 'res_model_id'], ['edi.template', 'model_id'], ['edi.data.map.type', 'model_id']] as const) {
  models[mo].fields[f].options = modelOptions();
}
for (const f of ['parent_menu_id', 'menu_id']) models['account.finance.report'].fields[f].options = menuPaths().map((p) => [p.replace(/[,=]/g, ' '), p]);
models['res.company'].fields.tz.options = Intl.supportedValuesOf('timeZone').map((z) => [z, z]);
models['account.type.sequence'].fields.account_type_id.options = models['account.account'].fields.account_type.options;

// ---------------- original section / tab layout for screens without a hand-made form ----------------
const ALIAS: Record<string, string> = { 'product.template': 'product.product' };
const SKIP = /^(message_|activity_ids$|.*_count$|image_1920$|image_128$|logo$|favicon$|flag_image$|preview$|tax_string$|uom_name$|weight_uom_name$|volume_uom_name$|product_tooltip$|number_entries$|balance$)/;
{
  const { readFileSync } = await import('node:fs');
  for (const file of ['original-forms.txt', 'original-forms2.txt']) {
    const txt = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
    for (const block of txt.split(/^## /m).slice(1)) {
      const [head, ...lines] = block.trim().split('\n');
      const mo = models[ALIAS[head.trim()] ?? head.trim()];
      if (!mo || mo.form) continue;
      const sections: Section[] = [], tabs: Section[] = [];
      for (const line of lines) {
        const mm = /^\[([^\]]*)\] (.*)$/.exec(line.trim());
        if (!mm) continue;
        const fields = [...new Set(mm[2].split(','))].filter((f) => f && mo.fields[f] && !SKIP.test(f));
        if (!fields.length) continue;
        const where = mm[1];
        if (where.startsWith('TAB ')) {
          const tabTitle = where.slice(4).split(' > ')[0];
          const t = tabs.find((x) => x.title === tabTitle);
          if (t) t.fields.push(...fields.filter((f) => !t.fields.includes(f))); else tabs.push({ title: tabTitle, fields });
        } else sections.push({ title: where === '(main)' ? undefined : where, fields });
      }
      if (sections.length || tabs.length) mo.form = { sections: sections.length ? sections : [{ fields: [] }], tabs };
    }
  }
}

models['product.json.specification'].actionMenu = [{ name: 'export_json', label: 'Export JSON', print: '__json_spec' }];
