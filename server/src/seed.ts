/** Base data: currencies, countries, UoM, freight masters, chart of accounts, journals, taxes, admin user. Idempotent (skips if a company exists). */
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { pool, tx, one } from './db.ts';
import { syncSchema } from './meta.ts';
import './models/index.ts';
import './logic/index.ts';
import { write, type Ctx } from './orm.ts';
import { hashPassword } from './auth.ts';
import type pg from 'pg';

export async function seed(opts: { password?: string; currency?: string; company?: string } = {}) {
  await syncSchema(pool);
  if (await one(pool, `select 1 from res_company limit 1`)) return { skipped: true };
  return tx(async (c) => {
    const cur = (opts.currency ?? process.env.COMPANY_CURRENCY ?? 'PKR').toUpperCase();
    const names = new Intl.DisplayNames(['en'], { type: 'currency', fallback: 'none' });
    for (const code of Intl.supportedValuesOf('currency')) {
      await c.query(`insert into res_currency (name, full_name, symbol, active, rounding, position) values ($1, $2, $1, $3, 0.01, 'before')`, [code, names.of(code) ?? code, ['USD', 'EUR', 'GBP', 'AED', 'CNY', 'SAR', 'INR', cur].includes(code)]);
    }
    const curId = (await one(c, `select id from res_currency where name = $1`, [cur]))!.id;
    const companyId = (await one(c, `insert into res_company (name, currency_id, code) values ($1, $2, 'HQ') returning id`, [opts.company ?? process.env.COMPANY_NAME ?? 'My Shipping Agency', curId]))!.id;
    const password = opts.password ?? process.env.ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');
    const uid = (await one(c, `insert into res_users (name, login, password, company_id, is_admin, active) values ('Administrator', 'admin', $1, $2, true, true) returning id`, [hashPassword(password), companyId]))!.id;
    const ctx: Ctx = { uid, company_id: companyId, admin: true };
    const W = (model: string, vals: any) => write(c, model, null, vals, ctx);
    const many = async (model: string, rows: any[]) => { const ids: Record<string, number> = {}; for (const r of rows) ids[r.code ?? r.name] = await W(model, r); return ids; };

    // countries
    const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    const skip = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ', 'AC', 'CP', 'DG', 'EA', 'IC', 'TA', 'CQ']);
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b), name = regions.of(code);
      if (name && !skip.has(code)) await c.query(`insert into res_country (name, code, create_uid, write_uid) values ($1, $2, $3, $3)`, [name, code, uid]);
    }
    const country = async (code: string) => (await one(c, `select id from res_country where code = $1`, [code]))?.id;
    await c.query(`update res_company set country_id = $1 where id = $2`, [await country('PK'), companyId]);

    // units of measure
    const cats = await many('uom.category', ['Unit', 'Weight', 'Volume', 'Length', 'Packaging'].map((name) => ({ name })));
    const uom = await many('uom.uom', [
      { name: 'Units', category_id: cats.Unit }, { name: 'kg', category_id: cats.Weight }, { name: 'ton', category_id: cats.Weight, uom_type: 'bigger', factor: 1000 },
      { name: 'lb', category_id: cats.Weight, uom_type: 'smaller', factor: 0.453592 }, { name: 'CBM', category_id: cats.Volume }, { name: 'Liter', category_id: cats.Volume, uom_type: 'smaller', factor: 0.001 },
      { name: 'm', category_id: cats.Length }, { name: 'cm', category_id: cats.Length, uom_type: 'smaller', factor: 0.01 }, { name: 'ft', category_id: cats.Length, uom_type: 'smaller', factor: 0.3048 },
      ...['Packages', 'Pallets', 'Cartons', 'Bags', 'Boxes', 'Drums', 'Pieces', 'Bundles', 'Rolls'].map((name) => ({ name, category_id: cats.Packaging })),
    ]);
    await c.query(`update res_company set weight_uom_id = $1, volume_uom_id = $2, dimension_uom_id = $3, pack_uom_id = $4 where id = $5`, [uom.kg, uom.CBM, uom.cm, uom.Packages, companyId]);

    // freight masters
    const modes = await many('transport.mode', [{ code: 'SEA', name: 'Sea Freight', mode_type: 'sea' }, { code: 'AIR', name: 'Air Freight', mode_type: 'air' }, { code: 'LAND', name: 'Land Freight', mode_type: 'land' }]);
    await many('shipment.type', [{ code: 'EXP', name: 'Export', sequence: 1 }, { code: 'IMP', name: 'Import', sequence: 2 }]);
    await many('cargo.type', [{ code: 'FCL', name: 'Full Container Load', transport_mode_id: modes.SEA }, { code: 'LCL', name: 'Less than Container Load', transport_mode_id: modes.SEA, is_package_group: true },
      { code: 'BB', name: 'Break Bulk', transport_mode_id: modes.SEA, is_package_group: true }, { code: 'AIR', name: 'Air Cargo', transport_mode_id: modes.AIR, is_package_group: true }]);
    await many('consolidation.type', [{ code: 'DIR', name: 'Direct' }, { code: 'CONS', name: 'Consolidation' }]);
    await many('freight.service.mode', [{ code: 'P2P', name: 'Port to Port', have_main_carriage: true }, { code: 'D2D', name: 'Door to Door', have_main_carriage: true },
      { code: 'P2D', name: 'Port to Door', have_main_carriage: true }, { code: 'D2P', name: 'Door to Port', have_main_carriage: true }]);
    await many('container.service.mode', [{ code: 'CYCY', name: 'CY/CY' }, { code: 'CFSCFS', name: 'CFS/CFS' }, { code: 'CYCFS', name: 'CY/CFS' }, { code: 'CFSCY', name: 'CFS/CY' }]);
    await many('shipment.job.type', [{ code: 'LA', name: 'Liner Agency/NVOCC' }, { code: 'FF', name: 'Freight Forwarding' }]);
    await many('job.stage', ['New', 'In Progress', 'Done'].map((name, i) => ({ name, sequence: i })));
    await many('shipment.status', ['Booked', 'In Transit', 'Arrived', 'Delivered'].map((name, i) => ({ name, sequence: i })));
    const ccat = await many('freight.container.category', [{ name: 'Dry' }, { name: 'Reefer', is_refrigerated: true }, { name: 'Open Top', is_oog_container: true }, { name: 'Flat Rack', is_oog_container: true }, { name: 'Tank' }]);
    const grp = await many('freight.container.group', ['GP', 'HC', 'RT', 'UT', 'PF', 'TN'].map((name) => ({ name })));
    const iso = await many('freight.container.iso.code', [
      ['22G1', 'GP', 20, 8.5], ['42G1', 'GP', 40, 8.5], ['45G1', 'HC', 40, 9.5], ['22R1', 'RT', 20, 8.5], ['45R1', 'RT', 40, 9.5], ['22U1', 'UT', 20, 8.5], ['42U1', 'UT', 40, 8.5], ['22P1', 'PF', 20, 8.5], ['42P1', 'PF', 40, 8.5], ['22T1', 'TN', 20, 8.5],
    ].map(([name, g, length, height]) => ({ name, container_group_id: grp[g as string], length, height })));
    await many('freight.container.type', [
      ['20GP', "20' Dry Standard", 'Dry', '22G1', 1, 2200, 28280], ['40GP', "40' Dry Standard", 'Dry', '42G1', 2, 3750, 28750], ['40HC', "40' High Cube", 'Dry', '45G1', 2, 3900, 28600],
      ['20RF', "20' Reefer", 'Reefer', '22R1', 1, 3000, 27400], ['40RF', "40' Reefer High Cube", 'Reefer', '45R1', 2, 4800, 29200], ['20OT', "20' Open Top", 'Open Top', '22U1', 1, 2350, 28130],
      ['40OT', "40' Open Top", 'Open Top', '42U1', 2, 3850, 26630], ['20FR', "20' Flat Rack", 'Flat Rack', '22P1', 1, 2750, 31250], ['40FR', "40' Flat Rack", 'Flat Rack', '42P1', 2, 5000, 40000], ['20TK', "20' Tank", 'Tank', '22T1', 1, 3700, 32300],
    ].map(([code, name, cat, isoc, teu, tare, max]) => ({ code, name, category_id: ccat[cat as string], container_code_id: iso[isoc as string], total_teu: teu, tare_weight: tare, max_cargo_weight: max, weight_uom_id: uom.kg })));
    const mb = await many('freight.measurement.basis', [{ name: 'Per Container', package_group: 'container' }, { name: 'Per BL' }, { name: 'Per Shipment' }, { name: 'Per Weight (KG)', package_group: 'package' },
      { name: 'Per Volume (CBM)', package_group: 'package' }, { name: 'Per TEU', package_group: 'container' }, { name: 'Per Ton', package_group: 'package' }].map((r, i) => ({ ...r, sequence: i })));
    const pt = await many('res.partner.type', [['SHIPPER', 'Shipper'], ['CONSIGNEE', 'Consignee'], ['NOTIFY', 'Notify Party'], ['PRINCIPAL', 'Principal'], ['CUSTOMER', 'Customer'],
      ['VENDOR', 'Vendor', true], ['TRANSPORTER', 'Transporter', true], ['CLEARING_AGENT', 'Clearing Agent'], ['SHIPPING_LINE', 'Shipping Line', true], ['OVERSEAS_AGENT', 'Overseas Agent']].map(([code, name, is_vendor]) => ({ code, name, is_vendor: !!is_vendor })));
    void pt;
    await many('freight.event.type', [['BKC', 'Booking Confirmed'], ['GIN', 'Gate In'], ['LOD', 'Loaded on Vessel'], ['DEP', 'Vessel Departed'], ['ARR', 'Vessel Arrived'], ['DIS', 'Discharged'], ['DLV', 'Delivered'], ['MTR', 'Empty Returned']]
      .map(([code, name], i) => ({ code, name, sequence: i, public_visible: true })));
    await many('container.activity.type', [
      ['ER', 'MTREL', 'Empty Released to Shipper', 'empty', true, false], ['GI', 'GTINF', 'Gate In Full at Terminal', 'full', false, false], ['LD', 'LOADF', 'Loaded on Vessel', 'full', false, false],
      ['DS', 'DISCF', 'Discharged from Vessel', 'full', false, false], ['GO', 'GTOTF', 'Gate Out Full to Consignee', 'full', false, false], ['MR', 'MTRTN', 'Empty Returned to Depot', 'empty', false, true],
      ['MS', 'MTSTK', 'Empty in Stock', 'empty', false, false],
    ].map(([code, sys, name, status, def, last], i) => ({ code, sys_activity_code: sys, name, status, is_default_activity: def, is_last_activity: last, sequence: i })));
    await many('freight.location.type', [['DEPOT', 'Depot'], ['TERMINAL', 'Terminal'], ['CUSTOMER', 'Customer Premises'], ['VESSEL', 'On Vessel'], ['CFS', 'CFS']].map(([code, name]) => ({ code, name })));
    await many('container.status', ['Available', 'In Use', 'Damaged', 'Off-hire'].map((name) => ({ name })));
    await many('freight.document.type', [['House Bill of Lading', 'out'], ['Arrival Notice', 'out'], ['Delivery Order', 'out'], ['Container Release Order', 'out'], ['Commercial Invoice', 'in'], ['Packing List', 'in'], ['Master Bill of Lading', 'in']]
      .map(([name, document_mode]) => ({ name, document_mode, model: 'nvocc.service.job' })));
    const haz = await many('haz.sub.class.code', ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((name) => ({ name, description: `IMDG Class ${name}` })));
    await many('haz.sub.class', [['1.1', '1'], ['2.1', '2'], ['2.2', '2'], ['2.3', '2'], ['4.1', '4'], ['4.2', '4'], ['4.3', '4'], ['5.1', '5'], ['5.2', '5'], ['6.1', '6'], ['6.2', '6']].map(([name, cl]) => ({ name, haz_class_id: haz[cl] })));
    await many('charge.type.tag', ['Freight', 'Local', 'Detention', 'Documentation'].map((name) => ({ name })));
    await many('account.incoterms', ['EXW Ex Works', 'FCA Free Carrier', 'FAS Free Alongside Ship', 'FOB Free On Board', 'CFR Cost and Freight', 'CIF Cost, Insurance and Freight',
      'CPT Carriage Paid To', 'CIP Carriage and Insurance Paid To', 'DAP Delivered At Place', 'DPU Delivered At Place Unloaded', 'DDP Delivered Duty Paid'].map((s) => ({ code: s.slice(0, 3), name: s.slice(4) })));
    await many('change.reason', ['Customer request', 'Rate revision', 'Space not available', 'Booking expired'].map((name) => ({ name })));
    await many('res.lang', [{ name: 'English (US)', code: 'en_US', iso_code: 'en' }]);

    // accounting
    const A = await many('account.account', [
      ['1000', 'Cash in Hand', 'asset_cash'], ['1010', 'Bank', 'asset_cash'], ['1100', 'Accounts Receivable', 'asset_receivable', true], ['1150', 'PDC Receivable', 'asset_current'],
      ['1200', 'Prepayments', 'asset_prepayments'], ['1250', 'Withholding Tax Receivable', 'asset_current'], ['1300', 'Security Deposit Paid', 'asset_current'], ['1400', 'Work in Progress', 'asset_current'],
      ['1500', 'Fixed Assets', 'asset_fixed'], ['1510', 'Accumulated Depreciation', 'asset_fixed'], ['2000', 'Accounts Payable', 'liability_payable', true], ['2100', 'Sales Tax Payable', 'liability_current'],
      ['2110', 'Withholding Tax Payable', 'liability_current'], ['2200', 'Security Deposit Received', 'liability_current'], ['2250', 'PDC Payable', 'liability_current'],
      ['2300', 'Principal Remittance Payable', 'liability_current'], ['2400', 'Deferred Revenue', 'liability_current'], ['3000', 'Share Capital', 'equity'], ['3100', 'Retained Earnings', 'equity'],
      ['4000', 'Freight Revenue', 'income'], ['4100', 'Local Charges Revenue', 'income'], ['4200', 'Detention Revenue', 'income'], ['4300', 'Commission Income', 'income'], ['4400', 'Margin Income', 'income'],
      ['4900', 'Exchange Gain', 'income_other'], ['5000', 'Freight Cost', 'expense_direct_cost'], ['5100', 'Local Charges Cost', 'expense_direct_cost'], ['6000', 'Salaries', 'expense'], ['6100', 'Rent', 'expense'],
      ['6200', 'Depreciation Expense', 'expense_depreciation'], ['6900', 'Exchange Loss', 'expense'], ['6950', 'Repair & Maintenance', 'expense'],
    ].map(([code, name, account_type, reconcile]) => ({ code, name, account_type, reconcile: !!reconcile })));
    const J = await many('account.journal', [
      { code: 'INV', name: 'Customer Invoices - Export', type: 'sale', default_account_id: A['4000'] }, { code: 'BILL', name: 'Vendor Bills', type: 'purchase', default_account_id: A['5000'] },
      { code: 'BNK1', name: 'Bank', type: 'bank', default_account_id: A['1010'] }, { code: 'CSH1', name: 'Cash', type: 'cash', default_account_id: A['1000'] }, { code: 'MISC', name: 'Miscellaneous Operations', type: 'general' },
    ]);
    const tax = await many('account.tax', [
      { name: 'Sales Tax 13%', type_tax_use: 'sale', amount: 13, account_id: A['2100'] }, { name: 'Input Tax 13%', type_tax_use: 'purchase', amount: 13, account_id: A['2100'] },
      { name: 'WHT 3% (customer)', type_tax_use: 'none', amount: 3, tax_on_payment: true, account_id: A['1250'] }, { name: 'WHT 3% (vendor)', type_tax_use: 'none', amount: 3, tax_on_payment: true, account_id: A['2110'] },
    ]);
    void tax;
    await many('account.payment.term', [{ name: 'Immediate Payment', days: 0 }, { name: '15 Days', days: 15 }, { name: '30 Days', days: 30 }]);
    await c.query(`update res_company set default_receivable_account_id = $1, default_payable_account_id = $2, security_deposit_account_id = $3, security_deposit_in_hand_account_id = $4,
      pdc_receivable_account_id = $5, pdc_payable_account_id = $6, income_currency_exchange_account_id = $7, expense_currency_exchange_account_id = $8, export_journal_id = $9, import_journal_id = $9,
      commission_account_id = $10, margin_income_account_id = $11, principal_remittance_account_id = $12, wip_account_id = $13 where id = $14`,
      [A['1100'], A['2000'], A['2200'], A['1300'], A['1150'], A['2250'], A['4900'], A['6900'], J.INV, A['4300'], A['4400'], A['2300'], A['1400'], companyId]);
    const cat = await W('product.category', { name: 'Freight Charges', property_account_income_categ_id: A['4100'], property_account_expense_categ_id: A['5100'] });
    const perCont = mb['Per Container'], perBl = mb['Per BL'];
    for (const [name, code, type, basis, inc, exp] of [
      ['Ocean Freight', 'OFR', 'freight', perCont, '4000', '5000'], ['Terminal Handling Charges', 'THC', 'origin', perCont, '4100', '5100'], ['Bill of Lading Fee', 'BLF', 'origin', perBl, '4100', '5100'],
      ['Delivery Order Fee', 'DOF', 'destination', perBl, '4100', '5100'], ['Documentation Fee', 'DOC', 'other', perBl, '4100', '5100'], ['Seal Charges', 'SEAL', 'origin', perCont, '4100', '5100'],
      ['Container Cleaning', 'CLN', 'destination', perCont, '4100', '5100'], ['Lift On / Lift Off', 'LOLO', 'destination', perCont, '4100', '5100'], ['Agency Fee', 'AGF', 'other', perBl, '4300', '5100'],
      ['Detention Charges', 'DET', 'detention', perCont, '4200', '5100'], ['Container Repair', 'REP', 'other', perCont, '4100', '6950'],
    ] as const) {
      await W('product.product', { name, default_code: code, charge_type: type, measurement_basis_id: basis, categ_id: cat, property_account_income_id: A[inc], property_account_expense_id: A[exp],
        detention_account_id: type === 'detention' ? A['4200'] : null, uom_id: uom.Units });
    }

    // org
    await W('sale.team', { name: 'Sales', user_id: uid, member_ids: [uid] });
    await W('maintenance.team', { name: 'M&R Team', user_id: uid, member_ids: [uid], company_id: companyId });
    await W('maintenance.request.type', { name: 'Container Inspection', checklist_ids: [
      ...['Left side panel', 'Right side panel', 'Front end', 'Doors & gaskets', 'Roof', 'Corner castings'].map((name, i) => ({ name, category: 'exterior', sequence: i })),
      ...['Floor', 'Interior walls', 'Ceiling', 'Odour / cleanliness'].map((name, i) => ({ name, category: 'interior', sequence: 10 + i })),
    ] });
    await many('maintenance.repair.activity', ['Panel straightening', 'Welding', 'Floor board replacement', 'Door gasket replacement', 'Washing / cleaning', 'Painting'].map((name) => ({ name })));
    const allModels = (await import('./meta.ts')).models;
    const accessFor = (prefixes: string[], full = true) => Object.keys(allModels).filter((m) => prefixes.some((p) => m.startsWith(p)))
      .map((model) => ({ model, perm_read: true, perm_write: full, perm_create: full, perm_unlink: full }));
    const masters = ['freight.', 'transport.', 'shipment.', 'cargo.', 'consolidation.', 'container.', 'charges.', 'haz.', 'package.', 'harmonized.', 'res.partner', 'res.country', 'res.city', 'res.currency', 'uom.', 'product.', 'account.incoterms', 'job.stage', 'change.reason', 'charge.type'];
    await W('res.groups', { name: 'Operations User', category: 'Operations', model_access_ids: [...accessFor(['nvocc.', 'container.activity', 'auto.assign', 'booking.', 'maintenance.', 'edi.', 'security.deposit']), ...accessFor(masters, false)] });
    await W('res.groups', { name: 'Accounting User', category: 'Accounting', model_access_ids: [...accessFor(['account.', 'pdc.', 'security.', 'res.partner', 'res.bank', 'invoice.terms', 'payment.acquirer']), ...accessFor([...masters, 'nvocc.'], false)] });
    return { uid, password, companyId };
  });
}

if (import.meta.main) {
  const r = await seed();
  if ('skipped' in r) console.log('Database already seeded — nothing to do.');
  else {
    const envPath = new URL('../.env', import.meta.url);
    if (!process.env.ADMIN_PASSWORD && !(existsSync(envPath) && readFileSync(envPath, 'utf8').includes('ADMIN_PASSWORD'))) appendFileSync(envPath, `ADMIN_PASSWORD=${r.password}\n`);
    console.log(`Seeded. Login: admin — password stored in server/.env (ADMIN_PASSWORD).`);
  }
  await (pool as pg.Pool).end();
}
