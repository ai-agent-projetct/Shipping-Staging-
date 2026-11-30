/**
 * Menu tree mirroring the source app. Leaf kinds:
 *   model  -> list/form of a model (optional domain + defaults; '@model:CODE' resolves a record id by code)
 *   report -> report page,  page -> custom page,  form: 'company' -> current company form
 */
import { all, one, type Db } from './db.ts';
import type { Ctx } from './orm.ts';

export interface MenuItem {
  label: string; icon?: string; model?: string; domain?: [string, string, unknown][]; ctx?: Record<string, unknown>;
  report?: string; page?: string; form?: 'company'; children?: MenuItem[]; view?: 'kanban';
  /** filters (labels) and group-bys active when the menu opens (the source's search_default_*) */
  search?: { filters?: string[]; groupby?: string[] };
  /** res.company boolean switch; the item is hidden when the switch is off (Settings page) */
  feature?: string;
}
const F = (feature: string, it: MenuItem): MenuItem => ({ ...it, feature });
const L = (label: string, model: string, extra: Partial<MenuItem> = {}): MenuItem => ({ label, model, ...extra });
const R = (label: string, report: string): MenuItem => ({ label, report });
const G = (label: string, children: MenuItem[], icon?: string): MenuItem => ({ label, children, icon });

const moves = (label: string, type: string) => L(label, 'account.move', { domain: [['move_type', '=', type]], ctx: { move_type: type } });
const pays = (label: string, partner_type: string, payment_type: string) => L(label, 'account.payment', { ctx: { partner_type, payment_type }, search: { filters: [partner_type === 'customer' ? 'Customer Payments' : 'Vendor Payments'] } });
const journalItems = (label: string, ...filters: string[]) => L(label, 'account.move.line', { search: { filters: ['Posted', ...filters], groupby: ['move_id'] } });
const geo = [L('Countries', 'res.country'), L('Fed. States', 'res.country.state'), L('Country Group', 'res.country.group'), L('Cities', 'res.city')];

export const MENU: MenuItem[] = [
  { label: 'Discuss', page: 'discuss', icon: 'chat' },
  G('Booking', [L('Pre Booking', 'nvocc.pre.booking'), G('Reporting', [R('CRO Reports', 'cro')])], 'book'),
  G('Operations', [
    G('Jobs', [
      L('Sea Export', 'nvocc.service.job', { domain: [['direction', '=', 'export']], ctx: { shipment_type_id: '@shipment.type:EXP' } }),
      L('Sea Import', 'nvocc.service.job', { domain: [['direction', '=', 'import']], ctx: { shipment_type_id: '@shipment.type:IMP' } }),
      L('Consolidation', 'nvocc.master.service.job'),
    ]),
    L('Manifest', 'nvocc.manifest'),
    G('EDI', [L('Import EDI', 'nvocc.import.edi')]),
    L('Charge Assignment', 'auto.assign.charges'),
    G('Tracking', [L('Container Activity', 'container.activity')]),
    G('Reporting', [R('Freight Manifest Report', 'freight_manifest'), R('Operation Report', 'operation'), R('Principal SOA Report', 'principal_soa_ops'), R('Container Maintainance Report', 'container_maintenance')]),
    G('Configuration', [L('Container lines', 'nvocc.shipment.container'), L('Job Stages', 'job.stage'), L('Shipment Status', 'shipment.status')]),
  ], 'ship'),
  G('Maintenance', [
    L('Maintenance Requests', 'maintenance.request'),
    G('Configuration', [L('Maintenance Team', 'maintenance.team'), L('Work Centers', 'maintenance.work.center'), L('Request Type', 'maintenance.request.type'), L('Check List', 'maintenance.request.checklist')]),
  ], 'wrench'),
  { label: 'Calendar', page: 'calendar', icon: 'calendar' },
  G('Repair', [L('Repair Request', 'maintenance.repair.request'), L('Repair Jobs', 'maintenance.repair.request.job'), G('Configuration', [L('Repair Activity', 'maintenance.repair.activity')])], 'tool'),
  G('Schedules', [L('Sailing Schedules', 'freight.schedule')], 'calendar'),
  G('Contacts', [
    L('Contacts', 'res.partner', { view: 'kanban' }), L('Principal', 'res.partner', { domain: [['is_principal', '=', true]], ctx: { category_ids: ['@res.partner.type:PRINCIPAL'], company_type: 'person' }, view: 'list' }),
    G('Configuration', [L('Contact Tags', 'res.partner.category'), L('Contact Titles', 'res.partner.title'), L('Industries', 'res.partner.industry'),
      G('Localization', geo.slice(0, 3)), G('Bank Accounts', [L('Banks', 'res.bank'), L('Bank Accounts', 'res.partner.bank')])]),
  ], 'contacts'),
  G('Accounting', [
    { label: 'Dashboard', page: 'journal_dashboard' },
    G('Customers', [moves('Invoices', 'out_invoice'), moves('Credit Notes', 'out_refund'), F('feature_sale_receipts', moves('Receipts', 'out_receipt')), pays('Payments', 'customer', 'inbound'),
      L('Products', 'product.product', { view: 'kanban', search: { filters: ['Can be Sold'] } }), L('Customers', 'res.partner', { view: 'kanban', ctx: { is_company: true, customer_rank: 1 }, search: { filters: ['Customer Invoices'] } })]),
    G('Vendors', [moves('Bills', 'in_invoice'), moves('Refunds', 'in_refund'), F('feature_purchase_receipts', moves('Receipts', 'in_receipt')), pays('Payments', 'supplier', 'outbound'),
      L('Products', 'product.product', { view: 'kanban', search: { filters: ['Can be Purchased'] } }), L('Vendors', 'res.partner', { view: 'kanban', ctx: { is_company: true, supplier_rank: 1 }, search: { filters: ['Vendor Bills'] } })]),
    G('Accounting', [
      G('Miscellaneous', [moves('Journal Entries', 'entry')]),
      G('Journals', [journalItems('Sales', 'Sales'), journalItems('Purchases', 'Purchases'), journalItems('Bank and Cash', 'Bank', 'Cash'), journalItems('Miscellaneous', 'Miscellaneous')]),
      G('Ledgers', [L('General Ledger', 'account.move.line', { search: { filters: ['Posted'], groupby: ['account_id'] } }),
        L('Partner Ledger', 'account.move.line', { search: { filters: ['Posted', 'Payable', 'Receivable', 'Unreconciled'], groupby: ['partner_id'] } })]),
      G('Management', [
        F('feature_deferred', L('Deferred Expenses', 'account.asset', { domain: [['asset_type', '=', 'expense'], ['state', '!=', 'model']], ctx: { asset_type: 'expense' } })),
        F('feature_deferred', L('Deferred Revenue', 'account.asset', { domain: [['asset_type', '=', 'sale'], ['state', '!=', 'model']], ctx: { asset_type: 'sale' } })),
        F('feature_assets', L('Assets', 'account.asset', { domain: [['asset_type', '=', 'asset'], ['state', '!=', 'model']], ctx: { asset_type: 'asset' } })),
        L('Automatic Transfer', 'account.transfer.config'),
      ]),
      F('feature_security_deposit', G('Security Deposit', [L('Security Deposit', 'security.deposit')])),
      F('feature_pdc', G('Post Dated Cheque (PDC)', [L('PDC Payments', 'pdc.payment')])),
      G('Principal SOA', [L('Principal SOA Summary', 'account.principal.soa.summary')]),
      G('Actions', [{ label: 'Reconciliation', page: 'reconcile' }, { label: 'Lock Dates', form: 'company' }, L('Import Statement', 'account.bank.statement')]),
    ]),
    G('Reporting', [
      G('Management', [R('Invoice Analysis', 'invoice_analysis'), F('feature_margin_analysis', R('Product Margins', 'product_margins')), R('Accounting: Principal SOA Report', 'principal_soa')]),
      G('Finance Reports', [R('Balance Sheet', 'balance_sheet'), R('Profit & Loss', 'profit_loss'), R('Customer Due Report', 'customer_due'),
        R('Invoices List: Vessel/Voyage wise', 'invoices_vessel_voyage'), R('Bank Ledger Report: Detailed', 'bank_ledger'), R('Accounting: Tax Report', 'tax_payment')]),
      G('Audit Reports', [R('Tax Report', 'tax_report'), R('General Ledger', 'general_ledger'), R('Customer Statement Of Account', 'customer_soa'), R('Trial Balance', 'trial_balance')]),
      G('Partner Reports', [R('Partner Ledger', 'partner_ledger'), R('Balance Confirmation Report', 'balance_confirmation'), R('Aged Payable', 'aged_payable'), R('Aged Receivable', 'aged_receivable')]),
    ]),
    G('Configuration', [
      { label: 'Settings', page: 'settings' },
      G('Invoicing', [L('Payment Terms', 'account.payment.term'), L('Incoterms', 'account.incoterms'), L('Invoice Terms & Condition', 'invoice.terms.template')]),
      G('Banks', [L('Add a Bank Account', 'account.journal', { domain: [['type', '=', 'bank']], ctx: { type: 'bank' } }), L('Banks', 'res.bank'), L('Bank Accounts', 'res.partner.bank'), L('Reconciliation Models', 'account.reconcile.model'), L('Cheque Book Master', 'account.cheque.book')]),
      G('Accounting', [L('Chart of Accounts', 'account.account', { search: { filters: ['Active Account'], groupby: ['internal_group'] } }), L('Taxes', 'account.tax', { search: { filters: ['Sale', 'Purchase'] } }), L('Journals', 'account.journal'), L('Currencies', 'res.currency'),
        L('Fiscal Positions', 'account.fiscal.position'), L('Journal Groups', 'account.journal.group'), L('Account Group', 'account.group'), L('Fiscal Years', 'account.fiscal.year'),
        L('Statement Sheet Mappings', 'account.statement.import.sheet.mapping'), L('Chart Of Account Sequence', 'account.type.sequence'), R('Opening Balance of Chart of Account', 'opening_balance')]),
      G('Payments', [L('Payment Acquirers', 'payment.acquirer')]),
      G('Management', [L('Product Categories', 'product.category'), L('Cash Roundings', 'account.cash.rounding'),
        F('feature_deferred', L('Deferred Revenue Models', 'account.asset', { domain: [['asset_type', '=', 'sale'], ['state', '=', 'model']], ctx: { asset_type: 'sale', state: 'model' } })),
        F('feature_deferred', L('Deferred Expense Models', 'account.asset', { domain: [['asset_type', '=', 'expense'], ['state', '=', 'model']], ctx: { asset_type: 'expense', state: 'model' } })),
        F('feature_assets', L('Asset Models', 'account.asset', { domain: [['asset_type', '=', 'asset'], ['state', '=', 'model']], ctx: { asset_type: 'asset', state: 'model' } })),
        F('feature_analytic', L('Analytic Items', 'account.analytic.line'))]),
      F('feature_analytic', G('Analytic Accounting', [L('Analytic Accounts', 'account.analytic.account'), L('Analytic Account Groups', 'account.analytic.group'),
        F('feature_analytic_tags', L('Analytic Tags', 'account.analytic.tag')), L('Analytic Defaults Rules', 'account.analytic.default')])),
      G('Account Finance Reports', [L('Account Finance Reports', 'account.financial.report')]),
    ]),
  ], 'money'),
  G('Administration', [
    G('Manage', [
      L('Incoterm', 'account.incoterms'), L('Carriers', 'freight.carrier'), L('Carrier Agent', 'freight.carrier.agent'), L('HS Codes', 'harmonized.system.code'),
      L('UN/LOCODE Locations', 'freight.un.location'), L('Commodity', 'freight.commodity'), L('Custom Locations', 'freight.custom.location'),
      G('Email', [L('Outgoing Mail Servers', 'mail.server', { domain: [['direction', '=', 'outgoing']], ctx: { direction: 'outgoing' } }), L('Incoming Mail Servers', 'mail.server', { domain: [['direction', '=', 'incoming']], ctx: { direction: 'incoming' } }), L('Email Templates', 'mail.template')]),
      L('Charge Master', 'product.product'), L('Container Activity', 'container.activity.type'), L('Languages', 'res.lang'), L('Container Category', 'freight.container.category'),
      L('Container Type', 'freight.container.type'), L('Party Type', 'res.partner.type'), L('Status Change Reasons', 'change.reason'), L('Serial Number', 'ir.sequence'),
      L('Ports', 'freight.port'), L('Location Type', 'freight.location.type'), L('Warehouse/Depot', 'freight.warehouse.depot'), L('Terminals', 'freight.port.terminal'),
      G('Localization', geo), L('Shipment Change Reason', 'shipment.change.reason'),
      G('Vessels', [L('Vessel', 'freight.vessel'), L('Vessel Category', 'freight.vessel.category')]),
      L('Container Registry', 'container.registry'), L('Container Status', 'container.status'),
    ]),
    G('Companies & Users', [L('Companies', 'res.company'), L('Departments', 'res.user.role'), L('Users', 'res.users'), L('Groups', 'res.groups'), L('Sales Team', 'sale.team'),
      G('Allow For Access', [L('Menu Items', 'menu.access.config'), L('Models', 'model.access.config'), L('Groups', 'res.groups')])]),
    G('Tariff', [L('Charges Tariff', 'charges.tariff')]),
    G('Freight Masters', [
      L('Freight Product', 'freight.product'), L('Unit of Measures', 'uom.uom'), L('Product JSON Specifications', 'product.json.specification'), { label: 'JSON Spec Importer', page: 'json_import' },
      G('EDI', [L('EDI Template', 'edi.template'), L('EDI Mapping Type', 'edi.data.map.type')]),
      L('Container ISO Group', 'freight.container.group'), L('Container ISO Code', 'freight.container.iso.code'),
      L('Transport Modes', 'transport.mode'), L('Shipment Types', 'shipment.type'), L('Cargo Types', 'cargo.type'), L('Consolidation Types', 'consolidation.type'),
      L('Service Modes', 'freight.service.mode'), L('Container Service Modes', 'container.service.mode'), L('Event Types', 'freight.event.type'), L('Document Types', 'freight.document.type'),
      L('Adjustment Ratio Type', 'freight.adjustment.ratio.type'), L('Measurement Basis', 'freight.measurement.basis'), L('Charge Type Tags', 'charge.type.tag'),
      L('Shipment Job Type', 'shipment.job.type'), L('Freight Shipment Tag', 'freight.shipment.tag'),
      G('HAZ', [L('HAZ Class', 'haz.sub.class.code'), L('HAZ Sub Class', 'haz.sub.class'), L('Package Info', 'package.info')]),
    ]),
    G('Document Reports', [L('Document Product', 'document.product'), G('MRT Documents', [L('MRT Templates', 'stimulsoft.mrt.report'), L('MRT JSON Spec', 'product.json.specification')]), L('Docx Reports', 'docx.template')]),
    G('Configurations', [L('EDI Discrepancy Data', 'edi.discrepancy')]),
  ], 'settings'),
  G('Apps', [G('Apps', [L('Main Apps', 'ir.module', { view: 'kanban', domain: [['category', '=', 'SearatesERP']] }), L('Theme Store', 'ir.module', { view: 'kanban', domain: [['category', '=', 'Theme']] }),
    L('Third-Party Apps', 'ir.module', { view: 'kanban', domain: [['category', '=', 'Third-Party']] })])], 'apps'),
  G('Settings', [{ label: 'General Settings', page: 'settings' }, G('Users & Companies', [L('Users', 'res.users'), L('Companies', 'res.company')])], 'gear'),
  { label: 'Apps', model: 'ir.module', view: 'kanban', domain: [['state', '=', 'installed']], icon: 'apps' },
];

async function resolveCtx(c: Db, ctx: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = {};
  const res = async (v: unknown): Promise<unknown> => {
    if (typeof v !== 'string' || !v.startsWith('@')) return v;
    const [model, code] = v.slice(1).split(':');
    const r = await one(c, `select id from "${model.replace(/\./g, '_')}" where code = $1 limit 1`, [code]);
    return r?.id ?? null;
  };
  for (const [k, v] of Object.entries(ctx)) out[k] = Array.isArray(v) ? (await Promise.all(v.map(res))).filter(Boolean) : await res(v);
  return out;
}

/** Menu with resolved defaults, pruned to models the user may read. */
export async function menuFor(c: Db, ctx: Ctx): Promise<MenuItem[]> {
  const readable = ctx.admin ? null : new Set((await all(c, `select distinct a.model from model_access_config a join rel_res_users_groups_id ug on ug.b = a.group_id
    where ug.a = $1 and a.perm_read and a.active is not false`, [ctx.uid])).map((r) => r.model));
  const co = (await one(c, `select * from res_company where id = $1`, [ctx.company_id])) ?? {};
  // Menu Items access: a menu path restricted to groups is hidden from users outside them
  const restricted = ctx.admin ? new Map() : new Map((await all(c, `select m.menu, array_agg(r.b) gids, bool_or(r.b in (select b from rel_res_users_groups_id where a = $1)) ok
    from menu_access_config m join rel_menu_access_config_group_ids r on r.a = m.id where m.active is not false group by m.menu`, [ctx.uid])).map((r) => [r.menu, r.ok]));
  const walk = async (items: MenuItem[], path = ''): Promise<MenuItem[]> => {
    const out: MenuItem[] = [];
    for (const it of items) {
      const p = path ? `${path} / ${it.label}` : it.label;
      if (restricted.get(p) === false) continue;
      if (it.feature && co[it.feature] === false) continue;
      if (it.children) { const ch = await walk(it.children, p); if (ch.length) out.push({ ...it, children: ch }); continue; }
      if (it.model && readable && !readable.has(it.model)) continue;
      if (!it.model && readable && (it.report || it.form || it.page === 'settings')) continue; // reports/settings: admins only unless granted
      out.push(it.ctx ? { ...it, ctx: await resolveCtx(c, it.ctx) } : it);
    }
    return out;
  };
  return walk(MENU);
}

/** "App / Sub / Item" paths of every menu entry (options for Menu Items access rules). */
export function menuPaths(items: MenuItem[] = MENU, path = ''): string[] {
  return items.flatMap((it) => { const p = path ? `${path} / ${it.label}` : it.label; return [p, ...(it.children ? menuPaths(it.children, p) : [])]; });
}
