/**
 * End-to-end flow through the HTTP API on a fresh `cargo_test` database:
 * booking → CRO → approval → export job → charges → invoice/bill → payment → reports/prints,
 * import job → detention, manifest, security deposit, PDC, maintenance/repair, access control.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const base = process.env.TEST_PG ?? 'postgres://odoo@127.0.0.1:5433';
const admin = new pg.Client({ connectionString: `${base}/postgres` });
await admin.connect();
await admin.query('drop database if exists cargo_test with (force)');
await admin.query('create database cargo_test');
await admin.end();
process.env.DATABASE_URL = `${base}/cargo_test`;

const { seed } = await import('../src/seed.ts');
const { buildApp } = await import('../src/index.ts');
const { pool } = await import('../src/db.ts');
const s = await seed({ password: 'test-pass-123' });
const app = await buildApp();

let cookie = '';
async function api(method: string, url: string, body?: unknown, expect = 200) {
  const r = await app.inject({ method: method as any, url, payload: body as any, headers: cookie ? { cookie } : {} });
  if (r.statusCode !== expect) assert.fail(`${method} ${url} → ${r.statusCode}: ${r.body}`);
  return r.headers['content-type']?.toString().includes('json') ? r.json() : r.body;
}
const idOf = async (model: string, field: string, value: string) => (await api('GET', `/api/m/${model}?domain=${encodeURIComponent(JSON.stringify([[field, '=', value]]))}&limit=1`)).rows[0].id;

test('end-to-end', async (t) => {
  await t.test('auth', async () => {
    await api('POST', '/api/login', { login: 'admin', password: 'wrong' }, 401);
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { login: 'admin', password: 'test-pass-123' } });
    assert.equal(r.statusCode, 200);
    cookie = String(r.headers['set-cookie']).split(';')[0];
    const meta = await api('GET', '/api/meta');
    assert.ok(Object.keys(meta.models).length > 140, 'models registered');
    assert.ok(meta.menu.find((m: any) => m.label === 'Operations'));
  });

  const ids: Record<string, number> = {};
  await t.test('masters', async () => {
    const principalType = await idOf('res.partner.type', 'code', 'PRINCIPAL');
    ids.principal = (await api('POST', '/api/m/res.partner', { name: 'Ocean Principal Line', category_ids: [principalType] })).id;
    const p = await api('GET', `/api/m/res.partner/${ids.principal}`);
    assert.equal(p.is_principal, true, 'principal flag computed from party type');
    ids.customer = (await api('POST', '/api/m/res.partner', { name: 'Acme Exports' })).id;
    ids.vendor = (await api('POST', '/api/m/res.partner', { name: 'Port Terminal Co' })).id;
    const sea = await idOf('transport.mode', 'code', 'SEA');
    ids.carrier = (await api('POST', '/api/m/freight.carrier', { name: 'Blue Line', transport_mode_id: sea, scac_code: 'BLUE' })).id;
    const pk = await idOf('res.country', 'code', 'PK'), ae = await idOf('res.country', 'code', 'AE');
    ids.pol = (await api('POST', '/api/m/freight.port', { name: 'Karachi', code: 'PKKHI', country_id: pk, transport_mode_id: sea })).id;
    ids.pod = (await api('POST', '/api/m/freight.port', { name: 'Jebel Ali', code: 'AEJEA', country_id: ae, transport_mode_id: sea })).id;
    ids.vessel = (await api('POST', '/api/m/freight.vessel', { name: 'MV Horizon', code: 'HRZ', carrier_id: ids.carrier, flag: 'PA', voyage_number_ids: [{ name: '001E' }] })).id;
    ids.voyage = (await api('GET', `/api/m/freight.vessel/${ids.vessel}`)).voyage_number_ids[0].id;
    ids.t20 = await idOf('freight.container.type', 'code', '20GP');
    ids.t40 = await idOf('freight.container.type', 'code', '40HC');
    ids.cnt1 = (await api('POST', '/api/m/container.registry', { name: 'BLUU1234567', container_type_id: ids.t20, principal_id: ids.principal })).id;
    ids.cnt2 = (await api('POST', '/api/m/container.registry', { name: 'BLUU7654321', container_type_id: ids.t40, principal_id: ids.principal })).id;
    await api('POST', '/api/m/res.partner', { name: '' }, 400); // required field enforced
  });

  await t.test('booking → export job', async () => {
    const [exp, fcl, ofr, thc, perCont] = await Promise.all([idOf('shipment.type', 'code', 'EXP'), idOf('cargo.type', 'code', 'FCL'), idOf('product.product', 'default_code', 'OFR'),
      idOf('product.product', 'default_code', 'THC'), idOf('freight.measurement.basis', 'name', 'Per Container')]);
    const usd = await idOf('res.currency', 'name', 'USD'), pkr = await idOf('res.currency', 'name', 'PKR');
    const sea = await idOf('transport.mode', 'code', 'SEA');
    const b = await api('POST', '/api/m/nvocc.pre.booking', {
      client_id: ids.customer, transport_mode_id: sea, cargo_type_id: fcl, shipment_type_id: exp, port_of_loading_id: ids.pol, port_of_discharge_id: ids.pod, carrier_id: ids.carrier,
      vessel_id: ids.vessel, voyage_id: ids.voyage,
      pre_booking_container_line_ids: [{ container_type_id: ids.t20, count: 1 }, { container_type_id: ids.t40, count: 1 }],
      pre_booking_cargo_line_ids: [{ container_registry_id: ids.cnt1, container_number: 'BLUU1234567', container_type_id: ids.t20, seal_number: 'S1', weight: 10000, volume: 25, quantity: 100 },
        { container_registry_id: ids.cnt2, container_number: 'BLUU7654321', container_type_id: ids.t40, seal_number: 'S2', weight: 15000, volume: 60, quantity: 200 }],
      pre_booking_line_ids: [
        { product_id: ofr, service_name: 'Ocean Freight', measurement_basis_id: perCont, quantity: 2, sell_currency_id: usd, sell_amount_rate: 1000, sell_conversion_rate: 280, cost_currency_id: usd, cost_amount_rate: 700, cost_conversion_rate: 280, creditor_partner_id: ids.vendor },
        { product_id: thc, service_name: 'THC', measurement_basis_id: perCont, quantity: 2, sell_currency_id: pkr, sell_amount_rate: 50000, cost_currency_id: pkr, cost_amount_rate: 30000, creditor_partner_id: ids.vendor },
      ],
    });
    assert.match(b.name, /^PB-SEA-EXP-FCL\/\d{4}\/\d{5}$/);
    assert.equal(b.cro_no, b.gate_pass_no); assert.equal(b.cro_no, `${b.name.slice(-10, -6)}-${b.name.slice(-5)}`, 'CRO + gate pass share the booking number');
    assert.equal(b.estimated_total_revenue, 2 * 1000 * 280 + 2 * 50000);
    assert.equal(b.estimated_total_cost, 2 * 700 * 280 + 2 * 30000);
    assert.equal(b.pre_booking_container_line_ids[1].teu, 2);
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_approve`, {}, 400); // wrong state
    let r = await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_generate_cro`);
    assert.equal(r.record.state, 'cro_generated'); assert.ok(r.record.cro_no);
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_send_approval`);
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_approve`);
    r = await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_convert_job`);
    ids.job = r.result.job_id;
    const job = await api('GET', `/api/m/nvocc.service.job/${ids.job}`);
    assert.match(job.name, /^SEA-E-FCL-\d{4}-\d{5}$/);
    assert.equal(job.direction, 'export');
    assert.equal(job.container_ids.length, 2);
    assert.equal(job.teu_total, 3);
    assert.equal(job.gross_weight_unit, 25000);
    assert.equal(job.revenue_line_ids.length, 2);
    assert.equal(job.cost_line_ids.length, 2);
    assert.equal(job.estimated_profit, b.estimated_total_revenue - b.estimated_total_cost);
    r = await api('POST', `/api/m/nvocc.service.job/${ids.job}/do/action_generate_hbl`);
    assert.equal(r.record.state, 'hbl_generated'); assert.ok(r.record.hbl_number);
    const html = await api('GET', `/api/print/nvocc.service.job/${ids.job}/hbl`);
    assert.match(String(html), /Bill of Lading/); assert.match(String(html), /BLUU1234567/);
    const smart = await api('GET', `/api/m/nvocc.service.job/${ids.job}/smart`);
    assert.ok(smart.find((x: any) => x.label === 'Invoices'));
  });

  await t.test('invoice, bill, payment, reconciliation', async () => {
    let r = await api('POST', `/api/m/nvocc.service.job/${ids.job}/do/action_create_invoices`);
    const [inv, ...otherInvs]: number[] = r.result.move_ids;
    assert.equal(otherInvs.length, 1, 'USD and PKR charges invoiced separately');
    for (const o of otherInvs) await api('POST', `/api/m/account.move/${o}/do/action_post`);
    r = await api('POST', `/api/m/nvocc.service.job/${ids.job}/do/action_create_bills`);
    const bills: number[] = r.result.move_ids;
    await api('POST', `/api/m/nvocc.service.job/${ids.job}/do/action_create_invoices`, {}, 400); // nothing left
    r = await api('POST', `/api/m/account.move/${inv}/do/action_post`);
    const m = r.record;
    assert.equal(m.state, 'posted'); assert.match(m.name, /^INV\/\d{4}\/\d{5}$/);
    const ld = m.line_ids.reduce((a: number, l: any) => a + l.debit, 0), lc = m.line_ids.reduce((a: number, l: any) => a + l.credit, 0);
    assert.equal(Math.round(ld * 100), Math.round(lc * 100), 'invoice journal balanced');
    const job = await api('GET', `/api/m/nvocc.service.job/${ids.job}`);
    assert.ok(job.revenue_line_ids.every((l: any) => l.status === 'fully_invoiced'));
    for (const b of bills) await api('POST', `/api/m/account.move/${b}/do/action_post`);
    // partial then full payment
    assert.equal(m.amount_total, 2000, 'USD invoice total in invoice currency');
    r = await api('POST', `/api/m/account.move/${inv}/do/action_register_payment`, { amount: 500 });
    assert.equal(r.record.amount_residual, 1500);
    assert.equal(r.record.payment_state, 'partial');
    r = await api('POST', `/api/m/account.move/${inv}/do/action_register_payment`, {});
    assert.equal(r.record.payment_state, 'paid'); assert.equal(r.record.amount_residual, 0);
    // un-post payment restores residual
    const pays = await api('GET', `/api/m/account.payment?domain=${encodeURIComponent(JSON.stringify([['invoice_ids', '=', inv]]))}`);
    await api('POST', `/api/m/account.payment/${pays.rows[0].id}/do/action_draft`);
    assert.equal((await api('GET', `/api/m/account.move/${inv}`)).payment_state, 'partial');
    // credit note reconciles against the invoice
    r = await api('POST', `/api/m/account.move/${inv}/do/action_reverse`);
    const cn = await api('POST', `/api/m/account.move/${r.result.move_id}/do/action_post`);
    assert.equal(cn.record.move_type, 'out_refund');
    assert.equal((await api('GET', `/api/m/account.move/${inv}`)).amount_residual, 0);
  });

  await t.test('reports balance', async () => {
    const tb = await api('GET', '/api/report/trial_balance');
    const tot = tb.rows.find((x: any) => x._style === 'total');
    assert.equal(Math.round(tot.debit * 100), Math.round(tot.credit * 100), 'trial balance debits = credits');
    assert.ok(Math.abs(tot.closing) < 0.01);
    const bs = await api('GET', '/api/report/balance_sheet');
    const a = bs.rows.find((x: any) => x.name === 'Total Assets').amount, le = bs.rows.find((x: any) => x.name === 'Total Liabilities + Equity').amount;
    assert.ok(Math.abs(a - le) < 0.01, `balance sheet balances (${a} vs ${le})`);
    for (const name of ['dashboard', 'cro', 'operation', 'principal_soa_ops', 'container_maintenance', 'invoice_analysis', 'product_margins', 'profit_loss', 'customer_due', 'invoices_vessel_voyage',
      'bank_ledger', 'tax_report', 'general_ledger', 'partner_ledger', 'balance_confirmation', 'aged_receivable', 'aged_payable', 'opening_balance', 'principal_soa', 'freight_manifest']) {
      await api('GET', `/api/report/${name}`);
    }
  });

  await t.test('import job, manifest, detention', async () => {
    const [imp, fcl, sea, det, perCont] = await Promise.all([idOf('shipment.type', 'code', 'IMP'), idOf('cargo.type', 'code', 'FCL'), idOf('transport.mode', 'code', 'SEA'),
      idOf('product.product', 'default_code', 'DET'), idOf('freight.measurement.basis', 'name', 'Per Container')]);
    const pkr = await idOf('res.currency', 'name', 'PKR');
    const eta = new Date(Date.now() - 20 * 86400000).toISOString();
    const job = await api('POST', '/api/m/nvocc.service.job', { shipment_type_id: imp, cargo_type_id: fcl, transport_mode_id: sea, customer_id: ids.customer, principal_id: ids.principal,
      vessel_id: ids.vessel, voyage_id: ids.voyage, eta_time: eta, free_days: 7, container_ids: [{ container_registry_id: ids.cnt1, soc: 'N' }] });
    assert.match(job.name, /^SEA-I-FCL-/); assert.equal(job.direction, 'import');
    assert.equal(job.container_ids[0].container_number, 'BLUU1234567', 'container number pulled from registry');
    const tariff = await api('POST', '/api/m/charges.tariff', { name: 'Detention 2026', tariff_type: 'sell_tariff', transport_mode_id: sea, currency_id: pkr,
      charge_tariff_line_ids: [{ charge_id: det, tariff_base: 'slab', measurement_basis_id: perCont, slab_line_ids: [{ from_days: 1, to_days: 5, rate: 1000 }, { from_days: 6, to_days: 0, rate: 2000 }] }] });
    await api('POST', `/api/m/charges.tariff/${tariff.id}/do/action_approve`);
    const r = await api('POST', `/api/m/nvocc.service.job/${job.id}/do/action_compute_detention`);
    assert.equal(r.result.created, 1);
    const d = r.record.detention_line_ids[0];
    assert.equal(d.total_days, 21); assert.equal(d.log_days, 14);
    assert.equal(d.amount_rate, 5 * 1000 + 9 * 2000);
    const man = await api('POST', '/api/m/nvocc.manifest', { shipment_type_id: imp, vessel_id: ids.vessel, voyage_id: ids.voyage, country_id: await idOf('res.country', 'code', 'PK'),
      last_port_call_id: ids.pod, igm_no: 'IGM-1' });
    assert.match(man.name, /^IMP-MH-\d{5}\/\d{2}$/);
    const after = await api('POST', `/api/m/nvocc.manifest/${man.id}/do/action_attach_jobs`, { job_ids: [job.id] });
    assert.equal(after.record.total_container_count, 1); assert.equal(after.record.total_20ft_count, 1);
    await api('POST', `/api/m/nvocc.manifest/${man.id}/do/action_update_index`);
    assert.equal((await api('GET', `/api/m/nvocc.service.job/${job.id}`)).igm_number, 'IGM-1');
    const csv = await api('GET', `/api/print/nvocc.manifest/${man.id}/weboc_csv`);
    assert.match(String(csv), /BLUU1234567/);
    // container activity updates registry
    const er = await idOf('container.activity.type', 'code', 'ER'), depot = await idOf('freight.location.type', 'code', 'DEPOT');
    await api('POST', '/api/m/container.activity', { container_id: ids.cnt2, activity_id: er, location_type_id: depot, container_status: 'empty' });
    const reg = await api('GET', `/api/m/container.registry/${ids.cnt2}`);
    assert.equal(reg.last_activity_id[0], er);
  });

  await t.test('security deposit + PDC', async () => {
    const bank = await idOf('account.journal', 'code', 'BNK1');
    const sd = await api('POST', '/api/m/security.deposit', { partner_id: ids.customer, journal_id: bank, deposit_amount: 50000, service_job_id: ids.job });
    let r = await api('POST', `/api/m/security.deposit/${sd.id}/do/action_confirm`);
    assert.equal(r.record.state, 'posted'); assert.equal(r.record.refundable_amount, 50000);
    assert.equal(r.record.received_payment_line.length, 1);
    await api('POST', `/api/m/security.deposit/${sd.id}/do/action_refund`, { amount: 20000 }, 400); // needs approved requisition
    const req = await api('POST', '/api/m/security.deposit.refund.requisition', { nvocc_service_job_id: ids.job, client_id: ids.customer, pay_to: 'client' });
    await api('POST', `/api/m/security.deposit.refund.requisition/${req.id}/do/action_approve`);
    assert.equal((await api('GET', `/api/m/nvocc.service.job/${ids.job}`)).is_refund_requisition, true);
    r = await api('POST', `/api/m/security.deposit/${sd.id}/do/action_refund`, { amount: 20000 });
    assert.equal(r.record.refundable_amount, 30000); assert.equal(r.record.state, 'posted'); assert.equal(r.record.refunded_payment_line.length, 1);
    const csh = await idOf('account.journal', 'code', 'CSH1');
    r = await api('POST', `/api/m/security.deposit/${sd.id}/do/action_transfer`, { destination_journal_id: csh });
    assert.equal(r.record.is_transferred, true); assert.equal(r.record.journal_id[0], csh);
    const job = await api('GET', `/api/m/nvocc.service.job/${ids.job}`);
    assert.equal(job.deposit_amount, 50000); assert.equal(job.deposit_refunded_amount, 20000);
    const inv = await api('POST', '/api/m/account.move', { move_type: 'out_invoice', partner_id: ids.customer, invoice_line_ids: [{ name: 'Misc', quantity: 1, price_unit: 10000, product_id: await idOf('product.product', 'default_code', 'DOF') }] });
    await api('POST', `/api/m/account.move/${inv.id}/do/action_post`);
    const pdc = await api('POST', '/api/m/pdc.payment', { name: 'CHQ-0001', partner_id: ids.customer, amount: 10000, journal_id: bank, date: new Date().toISOString().slice(0, 10), move_ids: [inv.id] });
    await api('POST', `/api/m/pdc.payment/${pdc.id}/do/action_deposit`);
    await api('POST', `/api/m/pdc.payment/${pdc.id}/do/action_done`);
    assert.equal((await api('GET', `/api/m/account.move/${inv.id}`)).payment_state, 'paid');
  });

  await t.test('maintenance → repair', async () => {
    const [team, type] = await Promise.all([idOf('maintenance.team', 'name', 'M&R Team'), idOf('maintenance.request.type', 'name', 'Container Inspection')]);
    const mr = await api('POST', '/api/m/maintenance.request', { name: 'Inbound inspection', container_id: ids.cnt1, request_type_id: type, team_id: team, request_user_id: s.uid });
    let r = await api('POST', `/api/m/maintenance.request/${mr.id}/do/action_start`);
    assert.equal(r.record.check_line_ids.length, 10);
    assert.equal(r.record.principal_id[0], ids.principal);
    await api('POST', `/api/m/maintenance.request/${mr.id}/do/action_submit`, {}, 400); // checklist incomplete
    await api('PUT', `/api/m/maintenance.request/${mr.id}`, { check_line_ids: r.record.check_line_ids.map((l: any, i: number) => ({ id: l.id, is_ok: i > 0, is_not_ok: i === 0 })) });
    r = await api('POST', `/api/m/maintenance.request/${mr.id}/do/action_create_repair`);
    const rr = r.result.repair_id;
    const act = await idOf('maintenance.repair.activity', 'name', 'Welding');
    await api('PUT', `/api/m/maintenance.repair.request/${rr}`, { repair_job_ids: [{ repair_activity_id: act, quantity: 2, price_unit: 1500 }] });
    for (const a of ['action_send_approval', 'action_approve', 'action_start', 'action_repaired', 'action_done']) r = await api('POST', `/api/m/maintenance.repair.request/${rr}/do/${a}`);
    assert.equal(r.record.state, 'done'); assert.equal(r.record.total_cost, 3000);
    r = await api('POST', `/api/m/maintenance.request/${mr.id}/do/action_submit`);
    assert.equal(r.record.damage_count, 1);
  });

  await t.test('read_group for kanban / pivot', async () => {
    const g = (model: string, p: Record<string, unknown>, expect = 200) => api('GET', `/api/m/${model}/group?${new URLSearchParams(Object.entries(p).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]))}`, undefined, expect);
    const jobs = await api('GET', '/api/m/nvocc.service.job?limit=1');
    const byState = await g('nvocc.service.job', { groupby: 'state' });
    assert.equal(byState.reduce((s: number, r: any) => s + r.__count, 0), jobs.total, 'group counts add up to total');
    const byAcc = await g('account.move.line', { groupby: 'account_id', measures: 'debit,credit', domain: [['parent_state', '=', 'posted']] });
    assert.ok(Array.isArray(byAcc[0].account_id) && typeof byAcc[0].account_id[1] === 'string', 'm2o key is [id, name]');
    const sum = (k: string) => Math.round(byAcc.reduce((s: number, r: any) => s + r[k], 0) * 100);
    assert.equal(sum('debit'), sum('credit'), 'grouped debits = credits');
    const two = await g('account.move', { groupby: 'partner_id,invoice_date:month', measures: 'amount_total', domain: [['move_type', '=', 'out_invoice']] });
    assert.ok(two.length > 0 && /^\d{4}-\d{2}$/.test(two[0].invoice_date), 'date grouped by month');
    assert.match((await g('account.move', { groupby: 'date:quarter' }))[0].date, /^\d{4}-Q[1-4]$/);
    const cnt = async (d: unknown[]) => (await api('GET', `/api/m/account.move?limit=1&fields=&domain=${encodeURIComponent(JSON.stringify(d))}`)).total;
    assert.equal(await cnt(['|', ['state', '=', 'draft'], ['state', '=', 'posted']]), (await cnt([['state', '=', 'draft']])) + (await cnt([['state', '=', 'posted']])), 'OR domain');
    assert.equal(await cnt(['!', ['state', '=', 'draft']]), await cnt([['state', '!=', 'draft']]), 'NOT domain');
    await api('GET', `/api/m/account.move?domain=${encodeURIComponent(JSON.stringify(['|', ['state', '=', 'draft']]))}`, undefined, 400);
    await g('account.move', { groupby: 'nope' }, 400);
    await g('account.move', { groupby: 'date:week' }, 400);
    await g('account.move', { groupby: 'state', measures: 'name' }, 400);
    await g('account.move', { groupby: 'invoice_line_ids' }, 400);
    // every configured view default must be valid
    const meta = await api('GET', '/api/meta');
    for (const m of Object.values<any>(meta.models)) {
      if (m.pivot) await g(m.name, { groupby: [m.pivot.rows, m.pivot.cols].filter(Boolean).join(','), measures: m.pivot.measures.join(',') });
      if (m.kanban) {
        if (m.kanban.group) await g(m.name, { groupby: m.kanban.group });
        await api('GET', `/api/m/${m.name}?limit=1&fields=${m.kanban.fields.join(',')}`);
      }
    }
  });

  await t.test('duplicate, credit limit, activities, prints', async () => {
    const dup = await api('POST', `/api/m/nvocc.pre.booking/${(await api('GET', '/api/m/nvocc.pre.booking?limit=1')).rows[0].id}/copy`);
    assert.equal(dup.state, 'draft'); assert.match(dup.cro_no, /^\d{4}-\d{5}$/); assert.ok(dup.pre_booking_container_line_ids.length > 0, 'lines copied');
    await api('PUT', `/api/m/res.company/${s.companyId}`, { account_credit_limit: true, credit_limit_type: 'block' });
    await api('PUT', `/api/m/res.partner/${ids.customer}`, { amount_credit_limit: 1 });
    const dof = await idOf('product.product', 'default_code', 'DOF');
    const inv = await api('POST', '/api/m/account.move', { move_type: 'out_invoice', partner_id: ids.customer, invoice_line_ids: [{ name: 'Fee', quantity: 1, price_unit: 1_000_000, product_id: dof }] });
    const blocked = await app.inject({ method: 'POST', url: `/api/m/account.move/${inv.id}/do/action_post`, headers: { cookie } });
    assert.equal(blocked.statusCode, 400); assert.match(blocked.json().error, /Credit limit/);
    await api('PUT', `/api/m/res.company/${s.companyId}`, { account_credit_limit: false });
    const act = await api('POST', '/api/m/mail.activity', { res_model: 'nvocc.service.job', res_id: ids.job, summary: 'Call consignee', user_id: s.uid });
    assert.ok(act.res_name, 'activity document name filled');
    await api('POST', `/api/m/mail.activity/${act.id}/do/action_done`);
    // every print listed in the registry renders
    const meta = await api('GET', '/api/meta');
    const sample: Record<string, number> = {};
    for (const model of Object.keys(meta.models)) { if (meta.models[model].prints?.length) { const r = await api('GET', `/api/m/${model}?limit=1&fields=`); if (r.rows[0]) sample[model] = r.rows[0].id; } }
    const skip = new Set(['invoice_usd', 'delivery_order', 'job_gate_pass', 'sd_requisition_doc']);
    let n = 0;
    for (const [model, id] of Object.entries(sample)) for (const p of meta.models[model].prints) {
      if (skip.has(p.name)) continue;
      const r = await app.inject({ method: 'GET', url: `/api/print/${model}/${id}/${p.name}`, headers: { cookie } });
      assert.ok(r.statusCode === 200 || (r.statusCode === 400 && /No jobs|No SD/.test(r.body)), `${model}/${p.name} → ${r.statusCode} ${r.body.slice(0, 120)}`); n++;
    }
    assert.ok(n > 30, `rendered ${n} documents`);
  });

  await t.test('settings & users', async () => {
    const menuHas = async (label: string) => JSON.stringify((await api('GET', '/api/meta')).menu).includes(`"label":"${label}"`);
    assert.ok(await menuHas('PDC Payments'));
    await api('PUT', `/api/m/res.company/${s.companyId}`, { feature_pdc: false, feature_analytic: false });
    assert.ok(!(await menuHas('PDC Payments')), 'PDC menu hidden when switched off');
    assert.ok(!(await menuHas('Analytic Accounts')), 'analytic menus hidden');
    await api('PUT', `/api/m/res.company/${s.companyId}`, { feature_pdc: true, feature_analytic: true });
    assert.ok(await menuHas('PDC Payments'));
    // upload limit
    await api('PUT', `/api/m/res.company/${s.companyId}`, { doc_file_size: 1 });
    await api('POST', '/api/m/ir.attachment', { name: 'big.bin', res_model: 'nvocc.service.job', res_id: ids.job, datas: 'A'.repeat(2 * 1024 * 1024) }, 400);
    await api('POST', '/api/m/ir.attachment', { name: 'small.txt', res_model: 'nvocc.service.job', res_id: ids.job, datas: Buffer.from('hello').toString('base64') });
    // invoice date from arrival + import journal
    const misc = await idOf('account.journal', 'code', 'MISC');
    await api('POST', '/api/m/account.journal', { name: 'Import Invoices', code: 'IMPJ', type: 'sale', default_account_id: (await api('GET', `/api/m/account.journal/${await idOf('account.journal', 'code', 'INV')}`)).default_account_id[0] });
    const impj = await idOf('account.journal', 'code', 'IMPJ');
    void misc;
    await api('PUT', `/api/m/res.company/${s.companyId}`, { invoice_date_based_on_sailing_eta: true, import_journal_id: impj });
    const [imp, fcl, sea, dof] = await Promise.all([idOf('shipment.type', 'code', 'IMP'), idOf('cargo.type', 'code', 'FCL'), idOf('transport.mode', 'code', 'SEA'), idOf('product.product', 'default_code', 'DOF')]);
    const pkr = await idOf('res.currency', 'name', 'PKR');
    const job = await api('POST', '/api/m/nvocc.service.job', { shipment_type_id: imp, cargo_type_id: fcl, transport_mode_id: sea, customer_id: ids.customer, eta_time: '2026-03-15T10:00:00Z',
      revenue_line_ids: [{ product_id: dof, partner_id: ids.customer, quantity: 1, amount_rate: 5000, amount_currency_id: pkr }] });
    const r = await api('POST', `/api/m/nvocc.service.job/${job.id}/do/action_create_invoices`);
    const inv = await api('GET', `/api/m/account.move/${r.result.move_ids[0]}`);
    assert.equal(inv.invoice_date, '2026-03-15', 'invoice date = arrival date'); assert.equal(inv.journal_id[0], impj, 'import journal used');
    await api('PUT', `/api/m/res.company/${s.companyId}`, { invoice_date_based_on_sailing_eta: false, doc_file_size: 50 });
    // users: login tracking + groups
    const u = await api('GET', `/api/m/res.users?domain=${encodeURIComponent(JSON.stringify([['login', '=', 'admin']]))}&fields=state,login_date`);
    assert.equal(u.rows[0].state, 'active'); assert.ok(u.rows[0].login_date);
    const meta = await api('GET', '/api/meta');
    assert.equal(meta.models['res.users'].fields.groups_id.widget, 'groups_by_app');
  });

  await t.test('chatter, discuss, defaults, section actions', async () => {
    const p = await api('GET', `/api/m/res.partner/${ids.customer}`);
    assert.equal(p.customer_code, 'AE-1'); assert.equal(p.display_name, 'AE-1: Acme Exports', 'partner code prefix');
    const d = await api('GET', '/api/m/nvocc.pre.booking/defaults');
    assert.match(d.transport_mode_id[1], /^\[SEA\] /, '"[CODE] Name" display'); assert.ok(d.shipment_job_type_id && d.cargo_type_id && d.booking_expiry_date);
    const b = await api('POST', '/api/m/nvocc.pre.booking', { client_id: ids.customer, pre_booking_container_line_ids: [{ container_type_id: await idOf('freight.container.type', 'code', '20GP'), count: 1 }] });
    await api('PUT', `/api/m/nvocc.pre.booking/${b.id}`, { reference_number: 'REF-9' });
    const msgs = await api('GET', `/api/m/nvocc.pre.booking/${b.id}/messages`);
    assert.ok(msgs.some((m: any) => m.body === 'Pre Booking created'), 'created message');
    assert.ok(msgs.some((m: any) => m.tracking && m.body.includes('REF-9') && m.body.includes('Reference')), 'field change tracked');
    assert.equal((await api('GET', `/api/m/nvocc.pre.booking/${b.id}/followers`)).length, 1, 'creator follows');
    // a second user follows; admin's message lands in their inbox, a log note does not
    const ops = await idOf('res.users', 'login', 'admin');
    const other = (await api('POST', '/api/m/res.users', { name: 'Clerk', login: 'clerk', password: 'clerk-pass-1', company_id: s.companyId })).id;
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/follow`, { user_id: other });
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/messages`, { body: 'Please check the rate' });
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/messages`, { body: 'internal', note: true });
    const n = await pool.query(`select count(*)::int n from mail_notification where user_id = $1`, [other]);
    assert.equal(n.rows[0].n, 1, 'only the sent message notifies followers');
    assert.ok(ops && (await api('GET', '/api/systray')).inbox >= 0);
    const ch = await idOf('discuss.channel', 'name', 'general');
    await api('POST', `/api/m/discuss.channel/${ch}/messages`, { body: 'hello all' });
    // section actions
    let r = await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_upload_containers`, { csv: 'container_number,container_type,seal_number\nMSKU1234565,20GP,S1\n,20GP,S2' });
    assert.equal(r.record.pre_booking_cargo_line_ids.length, 2, 'containers uploaded');
    await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_upload_containers`, { csv: 'container_type\nNOPE' }, 400);
    assert.match(await api('GET', `/api/print/nvocc.pre.booking/${b.id}/__container_template`), /container_number,container_type/);
    await api('PUT', `/api/m/nvocc.pre.booking/${b.id}`, { pre_booking_line_ids: [{ product_id: (await api('GET', '/api/m/product.product?limit=1')).rows[0].id, service_name: 'X',
      measurement_basis_id: (await api('GET', '/api/m/freight.measurement.basis?limit=1')).rows[0].id, quantity: 1, sell_amount_rate: 10, sell_currency_id: d.currency_id[0], cost_currency_id: d.currency_id[0] }] });
    r = await api('POST', `/api/m/nvocc.pre.booking/${b.id}/do/action_detach_charges`);
    assert.equal(r.record.pre_booking_line_ids.length, 0); assert.equal(r.record.estimated_total_revenue, 0);
    // contacts: smart-button sums, SMS (recorded, not sent), portal access, next activity
    const smart = await api('GET', `/api/m/res.partner/${ids.customer}/smart`);
    assert.ok(smart.find((x: any) => x.label === 'Invoiced').count > 0, 'invoiced total');
    await api('POST', `/api/m/res.partner/${ids.customer}/do/action_send_sms`, { text: 'hi' }, 400); // no phone yet
    await api('PUT', `/api/m/res.partner/${ids.customer}`, { mobile: '+92-300-0000000', email: 'acme@example.test', company_type: 'company' });
    r = await api('POST', `/api/m/res.partner/${ids.customer}/do/action_send_sms`, { text: 'Your container is ready' });
    assert.ok((await api('GET', `/api/m/res.partner/${ids.customer}/messages`)).some((m: any) => m.body.includes('not sent')));
    r = await api('POST', `/api/m/res.partner/${ids.customer}/do/action_grant_portal`);
    assert.ok(r.result.user_id, 'portal user created');
    assert.equal((await api('GET', `/api/m/res.partner/${ids.customer}`)).is_company, true, 'company type drives is_company');
    await api('POST', '/api/m/mail.activity', { res_model: 'res.partner', res_id: ids.customer, summary: 'Call', date_deadline: '2026-01-01', user_id: ops });
    assert.equal((await api('GET', `/api/activities/res.partner?ids=${ids.customer}`))[ids.customer].date, '2026-01-01');
    // sailing schedule: "New Schedule", IMO follows the vessel
    const vs = await api('GET', `/api/m/freight.vessel/${ids.vessel}`);
    const sch = await api('POST', '/api/m/freight.schedule', { carrier_id: vs.carrier_id[0], vessel_id: ids.vessel, voyage_number: '001E', shipment_type_ids: [await idOf('shipment.type', 'code', 'EXP')],
      origin_port_id: (await api('GET', '/api/m/freight.port?limit=1')).rows[0].id, destination_port_id: (await api('GET', '/api/m/freight.port?limit=1')).rows[0].id });
    assert.equal(sch.name, 'New Schedule'); assert.equal(sch.source, 'manual'); assert.equal(sch.imo_number, vs.imo_number ?? null);
    assert.ok((await api('GET', '/api/m/res.partner.industry?limit=1')).total >= 21, 'industries seeded');
    // countries / states / groups from the source's reference lists
    const af = await api('GET', `/api/m/res.country/${await idOf('res.country', 'code', 'AF')}`);
    assert.equal(af.code3, 'AFG'); assert.equal(af.numeric_code, '004'); assert.equal(af.phone_code, 93); assert.equal(af.currency_id?.[1], 'AFN');
    assert.equal((await api('GET', '/api/m/res.country?limit=1')).total, 251);
    assert.match((await api('GET', '/api/m/res.country.state/name_search?q=Hokkaido'))[0][1], /^Hokkaido \(JP\)$/);
    assert.equal((await api('GET', `/api/m/res.country.group/${await idOf('res.country.group', 'name', 'Europe')}`)).country_ids.length, 27);
    // JSON Spec Importer: export a spec, rename it, import it back as a new spec with the same properties
    const spec = await api('POST', '/api/m/product.json.specification', { name: 'Test Spec', model: 'nvocc.service.job', property_ids: [{ name: 'hbl', field: 'hbl_number', is_required: true }] });
    const file = await api('GET', `/api/print/product.json.specification/${spec.id}/__json_spec`);
    assert.equal(file.properties[0].field, 'hbl_number');
    const imp = await api('POST', '/api/json-spec/import', { content: JSON.stringify({ ...file, name: 'Test Spec Copy' }) });
    const copy = await api('GET', `/api/m/product.json.specification/${imp.ids[0]}`);
    assert.equal(copy.name, 'Test Spec Copy'); assert.equal(copy.property_ids.length, 1); assert.equal(copy.model_id, 'nvocc.service.job');
    await api('POST', '/api/json-spec/import', { content: 'not json' }, 400);
    const mr = await api('GET', '/api/m/maintenance.request/defaults');
    assert.ok(mr.team_id === null || Array.isArray(mr.team_id));
  });

  await t.test('accounting parity: dashboard, ranks, account groups, cheque book reset', async () => {
    const dash = await api('GET', '/api/journal-dashboard');
    const sale = dash.find((c: any) => c.type === 'sale');
    assert.equal(sale.graph.length, 6); assert.equal(sale.graph[2].label, 'This Week'); assert.equal(sale.unpaid.length, 2);
    assert.ok(dash.some((c: any) => c.type === 'bank' && typeof c.balance === 'number'));
    assert.ok((await api('GET', `/api/m/res.partner/${ids.customer}`)).customer_rank > 0, 'posted invoice makes the partner a customer');
    assert.equal((await api('GET', `/api/m/account.account/${await idOf('account.account', 'account_type', 'asset_receivable')}`)).internal_group, 'asset');
    const book = await api('POST', '/api/m/account.cheque.book', { name: 'CB-T', journal_id: await idOf('account.journal', 'type', 'bank'), start_number: '1', end_number: '3' });
    await api('POST', `/api/m/account.cheque.book/${book.id}/do/action_confirm`, {});
    assert.equal((await api('GET', `/api/m/account.cheque.book/${book.id}`)).cheque_ids.length, 3);
    await api('POST', `/api/m/account.cheque.book/${book.id}/do/action_reset_to_draft`, {});
    const b2 = await api('GET', `/api/m/account.cheque.book/${book.id}`); assert.equal(b2.state, 'draft'); assert.equal(b2.cheque_ids.length, 0);
  });

  await t.test('accounting dashboard: journals, defaults, bank account, reconciliation, list amounts', async () => {
    const bpv = await idOf('account.journal', 'code', 'BPV'), mcv = await idOf('account.journal', 'code', 'MCV');
    assert.equal((await api('GET', `/api/m/account.move/defaults?ctx=${encodeURIComponent(JSON.stringify({ move_type: 'entry', journal_id: bpv }))}`)).is_expenses_journal, true);
    assert.equal((await api('GET', `/api/m/account.move/defaults?ctx=${encodeURIComponent(JSON.stringify({ move_type: 'entry', journal_id: mcv }))}`)).is_expenses_journal, false);
    const dash = await api('GET', '/api/journal-dashboard');
    assert.ok(dash.some((c: any) => c.name === 'BPV' && c.color === 11));
    const bank = dash.find((c: any) => c.type === 'bank'); assert.equal(bank.line.length, 7); assert.equal(bank.to_reconcile, 0);
    const ba = await api('POST', '/api/journal-dashboard/bank-account', { acc_number: 'PK00TEST0001', journal_id: bank.id });
    assert.equal((await api('GET', `/api/m/account.journal/${bank.id}`)).bank_account_id[0], ba.bank_account_id);
    const st = await api('POST', '/api/m/account.bank.statement', { name: 'ST-T', journal_id: bank.id, balance_end_real: 500, line_ids: [{ date: '2026-01-15', payment_ref: 'Receipt T', partner_id: ids.customer, amount: 500 }] });
    assert.equal((await api('GET', '/api/journal-dashboard')).find((c: any) => c.id === bank.id).to_reconcile, 1);
    const rec = await api('GET', `/api/bank-rec/${bank.id}`); assert.equal(rec.lines.length, 1);
    const v = await api('POST', '/api/bank-rec/validate', { line_id: rec.lines[0].id });
    assert.equal((await api('GET', `/api/m/account.move/${v.move_id}`)).state, 'posted');
    assert.equal((await api('GET', `/api/bank-rec/${bank.id}`)).lines.length, 0);
    assert.ok(st.id);
    const draft = await api('POST', '/api/m/account.move', { move_type: 'in_invoice' });
    await api('POST', `/api/m/account.move/${draft.id}/do/action_post`, {}, 400);
    const anyBill = (await api('GET', `/api/m/account.move?domain=${encodeURIComponent(JSON.stringify([['move_type', '=', 'in_invoice'], ['amount_total', '>', 0]]))}&limit=1&fields=amount_untaxed_signed,amount_untaxed`)).rows[0];
    if (anyBill) assert.ok(anyBill.amount_untaxed_signed < 0, 'bills show negative amounts');
  });

  await t.test('access control', async () => {
    const grp = await idOf('res.groups', 'name', 'Operations User');
    await api('POST', '/api/m/res.users', { name: 'Ops', login: 'ops', password: 'ops-pass-1', company_id: s.companyId, groups_id: [grp] });
    // Menu Items rule: "Schedules" only for Administration / Settings → hidden from ops
    await api('POST', '/api/m/menu.access.config', { menu: 'Schedules', group_ids: [await idOf('res.groups', 'name', 'Settings')] });
    const adminCookie = cookie;
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { login: 'ops', password: 'ops-pass-1' } });
    cookie = String(r.headers['set-cookie']).split(';')[0];
    await api('GET', '/api/m/nvocc.service.job');
    await api('GET', '/api/m/account.move', undefined, 403);
    await api('GET', '/api/report/trial_balance', undefined, 403);
    const meta = await api('GET', '/api/meta');
    assert.ok(!JSON.stringify(meta.menu).includes('"Invoices"'), 'accounting menus hidden');
    assert.ok(!meta.menu.some((m: any) => m.label === 'Schedules'), 'menu hidden by Menu Items rule');
    assert.ok(meta.perms && !meta.perms['account.move'] && meta.perms['nvocc.service.job']?.includes('r'), 'per-model rights sent to the UI');
    const gated = await app.inject({ method: 'POST', url: `/api/m/nvocc.service.job/${ids.job}/do/action_generate_do`, headers: { cookie } });
    assert.equal(gated.statusCode, 403, 'D/O generation needs the "Allow D/O Generate" permission');
    const roles = await app.inject({ method: 'GET', url: '/api/m/res.groups?limit=100&fields=name,category', headers: { cookie: adminCookie } });
    assert.ok(roles.json().rows.some((g: any) => g.name === 'Freight Approver Team'), 'original roles seeded');
    cookie = adminCookie;
  });
});

test.after(async () => { await app.close(); await pool.end(); });
