import { all, one, UserError, type Db } from './db.ts';
import { readOne, type Ctx } from './orm.ts';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const nm = (v: any) => (Array.isArray(v) ? v[1] : v) ?? '';
const money = (v: unknown) => Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = (v: unknown) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');

function page(title: string, co: any, body: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  body{font:12px/1.4 system-ui,Segoe UI,Arial;color:#111;margin:24px} h1{font-size:18px;margin:0 0 8px} h2{font-size:13px;margin:16px 0 6px;border-bottom:1px solid #999}
  table{border-collapse:collapse;width:100%} td,th{border:1px solid #bbb;padding:4px 6px;vertical-align:top} th{background:#eef2f7;text-align:left}
  .hdr{display:flex;justify-content:space-between;border-bottom:2px solid #1f4e79;padding-bottom:8px;margin-bottom:12px} .muted{color:#555} .r{text-align:right}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:0 24px} .kv td:first-child{width:38%;background:#f7f7f7;font-weight:600}
  .no-print{margin-bottom:12px} @media print{.no-print{display:none} body{margin:8mm}}
  </style></head><body><div class="no-print"><button onclick="print()">Print / Save PDF</button></div>
  <div class="hdr"><div><b style="font-size:16px">${esc(co?.name)}</b><div class="muted">${esc([co?.street, co?.city, co?.phone, co?.email].filter(Boolean).join(' · '))}</div>
  ${co?.vat ? `<div class="muted">NTN: ${esc(co.vat)}</div>` : ''}</div><div style="text-align:right"><h1>${esc(title)}</h1></div></div>${body}</body></html>`;
}
const kv = (pairs: [string, unknown][]) => `<table class="kv">${pairs.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
const table = (cols: [string, string, ('r' | '')?][], rows: any[]) =>
  `<table><tr>${cols.map(([, l, a]) => `<th class="${a ?? ''}">${esc(l)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map(([k, , a]) => `<td class="${a ?? ''}">${esc(r[k])}</td>`).join('')}</tr>`).join('')}</table>`;

async function partyBlock(c: Db, jobField: string, id: number) {
  const parties = await all(c, `select t.name type, p.name, concat_ws(', ', p.street, p.city) addr from nvocc_job_partner jp join res_partner_type t on t.id = jp.partner_type_id
    join res_partner p on p.id = jp.partner_id where jp.${jobField} = $1 order by jp.id`, [id]);
  return parties.length ? table([['type', 'Party'], ['name', 'Name'], ['addr', 'Address']], parties) : '';
}

function csv(rows: any[][]) { return '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'); }

type Out = { type: string; body: string; filename?: string };
const PRINTS: Record<string, (c: Db, id: number, co: any, model?: string, uid?: number) => Promise<Out>> = {
  async cro(c, id, co) {
    const b = await readOne(c, 'nvocc.pre.booking', id);
    const body = `<div class="grid">${kv([['CRO #', b.cro_no], ['Booking #', b.name], ['Date', dt(b.date)], ['Valid Until', dt(b.booking_expiry_date)], ['Customer', nm(b.client_id)]])}
      ${kv([['Shipping Line', nm(b.carrier_id)], ['Vessel / Voyage', `${nm(b.vessel_id)} ${nm(b.voyage_id)}`], ['Port of Loading', nm(b.port_of_loading_id)], ['Port of Discharge', nm(b.port_of_discharge_id)], ['Empty Depot', nm(b.empty_depot_id)]])}</div>
      <h2>Containers Released</h2>${table([['type', 'Size/Type'], ['count', 'Qty', 'r'], ['commodity', 'Commodity']], b.pre_booking_container_line_ids.map((l: any) => ({ type: nm(l.container_type_id), count: l.count, commodity: nm(l.commodity) })))}
      ${b.is_dangerous_good ? `<h2>Hazardous</h2>${kv([['Class', nm(b.haz_class_id)], ['UN #', b.haz_un_number], ['Remark', b.dangerous_good_note]])}` : ''}
      <p class="muted">Please release the above empty containers against this CRO. Gate pass: ${esc(b.gate_pass_no)}</p>`;
    return { type: 'text/html', body: page('Container Release Order', co, body) };
  },
  async booking_confirmation(c, id, co) {
    const b = await readOne(c, 'nvocc.pre.booking', id);
    const body = `<div class="grid">${kv([['Booking #', b.name], ['Date', dt(b.date)], ['Customer', nm(b.client_id)], ['Reference', b.reference_number], ['Incoterm', nm(b.incoterm_id)]])}
      ${kv([['Shipping Line', nm(b.carrier_id)], ['POL', nm(b.port_of_loading_id)], ['POD', nm(b.port_of_discharge_id)], ['Cargo Type', nm(b.cargo_type_id)], ['ETD', dt(b.estimated_pickup)]])}</div>
      <h2>Charges</h2>${table([['service_name', 'Charge'], ['qty', 'Units', 'r'], ['cur', 'Currency'], ['rate', 'Rate', 'r'], ['total', 'Amount', 'r']],
        b.pre_booking_line_ids.filter((l: any) => l.sell_amount_rate).map((l: any) => ({ service_name: l.service_name, qty: l.quantity, cur: nm(l.sell_currency_id), rate: money(l.sell_amount_rate), total: money(l.total_sell_amount) })))}
      <h2>Terms</h2><div>${b.note ?? ''}</div>`;
    return { type: 'text/html', body: page('Booking Confirmation', co, body) };
  },
  async hbl(c, id, co) {
    const j = await readOne(c, 'nvocc.service.job', id);
    const body = `<div class="grid">${kv([['House B/L No', j.hbl_number], ['Master B/L No', j.mbl_number], ['Job', j.name], ['Booking / CRO', j.cro_no]])}
      ${kv([['Vessel', nm(j.vessel_id)], ['Voyage', nm(j.voyage_id)], ['Place of Receipt', j.place_of_receipt], ['Port of Loading', nm(j.origin_port_un_location_id)], ['Port of Discharge', nm(j.destination_port_un_location_id)], ['Final Destination', nm(j.destination_un_location_id)]])}</div>
      <h2>Parties</h2>${await partyBlock(c, 'nvocc_service_job_id', id)}
      <h2>Particulars Furnished by Shipper</h2>${table([['no', 'Container / Seal'], ['type', 'Size/Type'], ['pk', 'Packages', 'r'], ['w', 'Gross Wt (kg)', 'r'], ['v', 'CBM', 'r']],
        j.container_ids.map((x: any) => ({ no: `${x.container_number ?? ''} / ${x.seal_number ?? ''}`, type: nm(x.container_type_id), pk: x.quantity, w: x.weight_unit, v: x.volume_unit })))}
      <h2>Marks &amp; Numbers / Description of Goods</h2><div style="white-space:pre-wrap">${esc(j.marksn_number)}\n${esc(j.description)}</div>
      <div class="grid" style="margin-top:12px">${kv([['Freight', j.payment_terms === 'ccx' ? 'COLLECT' : 'PREPAID'], ['No. of Original B/L', j.no_of_origin_copy], ['Type of B/L', j.type_of_bl]])}
      ${kv([['Shipped on Board', dt(j.on_board_date)], ['Place of Issue', nm(j.place_of_issue)], ['Date of Issue', dt(j.place_of_issue_date)]])}</div>`;
    return { type: 'text/html', body: page('Bill of Lading', co, body) };
  },
  async arrival_notice(c, id, co) {
    const j = await readOne(c, 'nvocc.service.job', id);
    const charges = j.revenue_line_ids.map((l: any) => ({ d: l.charge_description, cur: nm(l.amount_currency_id), q: l.quantity, r: money(l.amount_rate), t: money(l.total_amount) }));
    const body = `<div class="grid">${kv([['Customer', nm(j.customer_id)], ['HBL', j.hbl_number], ['MBL', j.mbl_number], ['IGM No / Date', `${j.igm_number ?? ''} ${dt(j.igm_date)}`], ['Index', j.index_number]])}
      ${kv([['Vessel / Voyage', `${nm(j.vessel_id)} / ${nm(j.voyage_id)}`], ['ETA', dt(j.eta_time)], ['POL', nm(j.origin_port_un_location_id)], ['POD', nm(j.destination_port_un_location_id)], ['Free Days', j.free_days]])}</div>
      <h2>Containers</h2>${table([['n', 'Container'], ['t', 'Type'], ['s', 'Seal'], ['w', 'Weight', 'r']], j.container_ids.map((x: any) => ({ n: x.container_number, t: nm(x.container_type_id), s: x.seal_number, w: x.weight_unit })))}
      <h2>Charges Payable</h2>${table([['d', 'Charge'], ['cur', 'Cur'], ['q', 'Qty', 'r'], ['r', 'Rate', 'r'], ['t', 'Amount (local)', 'r']], charges)}`;
    return { type: 'text/html', body: page('Arrival Notice', co, body) };
  },
  async delivery_order(c, id, co) {
    const j = await readOne(c, 'nvocc.service.job', id);
    if (!j.do_number) throw new UserError('Generate the D/O first');
    const body = `<div class="grid">${kv([['D/O No', j.do_number], ['Issue Date', dt(j.do_date)], ['Valid Until', dt(j.do_validity)], ['Issued By', j.do_issue_by]])}
      ${kv([['Consignee', nm(j.customer_id)], ['HBL / MBL', `${j.hbl_number ?? ''} / ${j.mbl_number ?? ''}`], ['Vessel / Voyage', `${nm(j.vessel_id)} / ${nm(j.voyage_id)}`], ['IGM / Index', `${j.igm_number ?? ''} / ${j.index_number ?? ''}`]])}</div>
      <p>To the Terminal / CFS: please deliver the following containers to the consignee named above or their clearing agent.</p>
      ${table([['n', 'Container'], ['t', 'Type'], ['s', 'Seal'], ['p', 'Packages', 'r'], ['w', 'Weight', 'r']], j.container_ids.map((x: any) => ({ n: x.container_number, t: nm(x.container_type_id), s: x.seal_number, p: x.quantity, w: x.weight_unit })))}
      <p class="muted">Empty containers must be returned to ${esc(nm(j.empty_depot_id) || 'the nominated depot')} within free days; detention applies thereafter.</p>`;
    return { type: 'text/html', body: page('Delivery Order', co, body) };
  },
  async job_profit(c, id, co) {
    const j = await readOne(c, 'nvocc.service.job', id);
    const rows = (ls: any[]) => ls.map((l) => ({ d: l.charge_description, p: nm(l.partner_id), cur: nm(l.amount_currency_id), t: money(l.total_amount_after_discount), s: l.status }));
    const cols: [string, string, ('r' | '')?][] = [['d', 'Charge'], ['p', 'Partner'], ['cur', 'Cur'], ['t', 'Local Amount', 'r'], ['s', 'Status']];
    const body = `${kv([['Job', j.name], ['HBL', j.hbl_number], ['Customer', nm(j.customer_id)]])}
      <h2>Revenue</h2>${table(cols, rows([...j.revenue_line_ids, ...j.detention_line_ids]))}<h2>Cost</h2>${table(cols, rows(j.cost_line_ids))}
      <h2>Summary</h2>${kv([['Revenue', money(j.estimated_revenue)], ['Cost', money(j.estimated_cost)], ['Profit', money(j.estimated_profit)]])}`;
    return { type: 'text/html', body: page('Job Profit Sheet', co, body) };
  },
  async invoice(c, id, co) {
    const m = await readOne(c, 'account.move', id);
    const titles: Record<string, string> = { out_invoice: 'Tax Invoice', out_refund: 'Credit Note', in_invoice: 'Vendor Bill', in_refund: 'Debit Note', out_receipt: 'Sales Receipt', in_receipt: 'Purchase Receipt', entry: 'Journal Entry' };
    const partner = m.partner_id ? await one(c, `select * from res_partner where id = $1`, [m.partner_id[0]]) : null;
    const body = `<div class="grid">${kv([['Bill To', nm(m.partner_id)], ['Address', [partner?.street, partner?.city].filter(Boolean).join(', ')], ['NTN', partner?.vat], ['Job / HBL', `${nm(m.nvocc_service_job_id)} ${m.ref ?? ''}`]])}
      ${kv([['Number', m.name ?? 'Draft'], ['Date', dt(m.invoice_date ?? m.date)], ['Due Date', dt(m.invoice_date_due)], ['Currency', nm(m.currency_id)], ['Ex. Rate', m.currency_exchange_rate], ['Vessel / Voyage', `${nm(m.vessel_id)} ${nm(m.voyage_id)}`]])}</div>
      <h2>Details</h2>${table([['name', 'Description'], ['q', 'Qty', 'r'], ['p', 'Unit Price', 'r'], ['tx', 'Taxes'], ['s', 'Amount', 'r']],
        m.invoice_line_ids.map((l: any) => ({ name: l.name, q: l.quantity, p: money(l.price_unit), tx: (l.tax_ids ?? []).map((t: any) => t[1]).join(', '), s: money(l.price_subtotal) })))}
      <table style="width:40%;margin-left:60%;margin-top:8px" class="kv"><tr><td>Untaxed</td><td class="r">${money(m.amount_untaxed)}</td></tr><tr><td>Tax</td><td class="r">${money(m.amount_tax)}</td></tr>
      <tr><td>Total</td><td class="r"><b>${money(m.amount_total)}</b></td></tr><tr><td>Amount Due</td><td class="r">${money(m.amount_residual)}</td></tr></table>
      <div style="margin-top:12px">${m.narration ?? ''}</div>`;
    return { type: 'text/html', body: page(titles[m.move_type] ?? 'Invoice', co, body) };
  },
  async voucher(c, id, co) {
    const m = await readOne(c, 'account.move', id);
    const body = `${kv([['Number', m.name], ['Date', dt(m.date)], ['Journal', nm(m.journal_id)], ['Partner', nm(m.partner_id)], ['Reference', m.ref]])}
      <h2>Journal Items</h2>${table([['a', 'Account'], ['p', 'Partner'], ['n', 'Label'], ['d', 'Debit', 'r'], ['c', 'Credit', 'r']],
        m.line_ids.map((l: any) => ({ a: nm(l.account_id), p: nm(l.partner_id), n: l.name, d: money(l.debit), c: money(l.credit) })))}
      <p style="margin-top:40px">Prepared by ____________ &nbsp; Checked by ____________ &nbsp; Approved by ____________</p>`;
    return { type: 'text/html', body: page('Voucher', co, body) };
  },
  async payment_receipt(c, id, co) {
    const p = await readOne(c, 'account.payment', id);
    const body = `${kv([['Receipt No', p.name], ['Date', dt(p.date)], [p.payment_type === 'inbound' ? 'Received From' : 'Paid To', nm(p.partner_id)], ['Amount', `${money(p.amount)} ${nm(p.currency_id)}`],
      ['Journal', nm(p.journal_id)], ['Cheque No / Date', `${p.cheque_no ?? ''} ${dt(p.cheque_date)}`], ['Memo', p.ref], ['Against', (p.invoice_ids ?? []).map((x: any) => x[1]).join(', ')]])}`;
    return { type: 'text/html', body: page(p.payment_type === 'inbound' ? 'Payment Receipt' : 'Payment Voucher', co, body) };
  },
  async freight_manifest(c, id, co) {
    const m = await readOne(c, 'nvocc.manifest', id);
    const jobs = await all(c, `select j.index_number, j.hbl_number, j.mbl_number, cu.name customer, j.pack_unit, j.gross_weight_unit, j.volume_unit, left(j.description, 100) goods,
      (select string_agg(coalesce(container_number,'') || ' ' || coalesce(seal_number,''), '; ') from nvocc_shipment_container where nvocc_service_job_id = j.id) cont
      from nvocc_service_job j left join res_partner cu on cu.id = j.customer_id where j.job_manifest_id = $1 order by j.index_number nulls last, j.id`, [id]);
    const body = `<div class="grid">${kv([['Manifest', m.name], ['Vessel', nm(m.vessel_id)], ['Voyage', nm(m.voyage_id)], ['Shipping Line', nm(m.shipping_line_id)]])}
      ${kv([['IGM No / Date', `${m.igm_no ?? ''} ${dt(m.igm_date)}`], ['Arrival', dt(m.arrival_date)], ['Last Port of Call', nm(m.last_port_call_id)], ['Terminal', nm(m.terminal_id)]])}</div>
      <h2>Cargo</h2>${table([['index_number', 'Idx'], ['hbl_number', 'HBL'], ['mbl_number', 'MBL'], ['customer', 'Consignee'], ['cont', 'Containers / Seals'], ['pack_unit', 'Pkgs', 'r'], ['gross_weight_unit', 'Wt', 'r'], ['volume_unit', 'CBM', 'r'], ['goods', 'Goods']], jobs)}`;
    return { type: 'text/html', body: page('Freight Manifest', co, body) };
  },
  async freight_summary(c, id, co) {
    const m = await readOne(c, 'nvocc.manifest', id);
    const rows = await all(c, `select ct.code type, count(*)::int n, sum(coalesce(sc.weight_unit,0)) w from nvocc_shipment_container sc join nvocc_service_job j on j.id = sc.nvocc_service_job_id
      left join freight_container_type ct on ct.id = sc.container_type_id where j.job_manifest_id = $1 group by 1 order by 1`, [id]);
    const body = `${kv([['Manifest', m.name], ['Vessel / Voyage', `${nm(m.vessel_id)} / ${nm(m.voyage_id)}`], ['HBL', m.total_hbl_count], ['MBL', m.total_mbl_count], ['Containers', m.total_container_count], ['20ft / 40ft', `${m.total_20ft_count} / ${m.total_40ft_count}`]])}
      <h2>By Size/Type</h2>${table([['type', 'Size/Type'], ['n', 'Containers', 'r'], ['w', 'Gross Weight', 'r']], rows)}`;
    return { type: 'text/html', body: page('Freight Summary', co, body) };
  },
  async freight_recap(c, id, co) {
    const m = await readOne(c, 'nvocc.manifest', id);
    const rows = await all(c, `select j.hbl_number, cu.name customer, coalesce(j.payment_terms,'ppx') terms,
      coalesce((select sum(total_amount) from nvocc_revenue_charge where nvocc_service_job_id = j.id), 0) revenue,
      coalesce((select sum(total_amount) from nvocc_cost_charge where nvocc_service_job_id = j.id), 0) cost
      from nvocc_service_job j left join res_partner cu on cu.id = j.customer_id where j.job_manifest_id = $1 order by j.index_number nulls last, j.id`, [id]);
    const tot = rows.reduce((s, r) => ({ revenue: s.revenue + Number(r.revenue), cost: s.cost + Number(r.cost) }), { revenue: 0, cost: 0 });
    const body = `${kv([['Manifest', m.name], ['Vessel / Voyage', `${nm(m.vessel_id)} / ${nm(m.voyage_id)}`]])}
      <h2>Freight Recapitulation</h2>${table([['hbl_number', 'HBL'], ['customer', 'Customer'], ['terms', 'PP/CC'], ['revenue', 'Revenue', 'r'], ['cost', 'Cost', 'r']], rows.map((r) => ({ ...r, revenue: money(r.revenue), cost: money(r.cost) })))}
      ${kv([['Total Revenue', money(tot.revenue)], ['Total Cost', money(tot.cost)], ['Net', money(tot.revenue - tot.cost)]])}`;
    return { type: 'text/html', body: page('Freight Recapitulation', co, body) };
  },
  async weboc_csv(c, id) {
    const m = await one(c, `select * from nvocc_manifest where id = $1`, [id]);
    const rows = await all(c, `select j.index_number, j.hbl_number, j.mbl_number, cu.name consignee, cu.vat ntn, sc.container_number, ct.code size_type, sc.seal_number,
      sc.quantity, sc.weight_unit, j.description, j.index_type from nvocc_service_job j join nvocc_shipment_container sc on sc.nvocc_service_job_id = j.id
      left join freight_container_type ct on ct.id = sc.container_type_id left join res_partner cu on cu.id = j.customer_id where j.job_manifest_id = $1 order by j.index_number nulls last, j.id, sc.id`, [id]);
    const head = ['IGM No', 'Index', 'HBL', 'MBL', 'Consignee', 'NTN', 'Container', 'Size/Type', 'Seal', 'Packages', 'Gross Weight', 'Description', 'Index Type'];
    return { type: 'text/csv', filename: `weboc_${String(m?.name ?? id).replace(/\W+/g, '_')}.csv`,
      body: csv([head, ...rows.map((r) => [m?.igm_no, r.index_number, r.hbl_number, r.mbl_number, r.consignee, r.ntn, r.container_number, r.size_type, r.seal_number, r.quantity, r.weight_unit, r.description, r.index_type])]) };
  },
  async principal_soa(c, id) {
    const s = await readOne(c, 'account.principal.soa.summary', id);
    const head = ['Type', 'Receivable', 'Payable', 'Commission', 'Detention Commission', 'Margin', 'Net Payable/Receivable'];
    return { type: 'text/csv', filename: `principal_soa_${s.name}.csv`,
      body: csv([head, ...s.principal_soa_line_ids.map((l: any) => [l.type, l.receivable, l.payable, l.commission, l.detention_commission, l.margin, l.net_pay_receive])]) };
  },
  async repair_estimate(c, id, co) {
    const r = await readOne(c, 'maintenance.repair.request', id);
    const body = `${kv([['Repair #', r.repair_request_number], ['Subject', r.name], ['Maintenance Request', nm(r.request_id)], ['Principal', nm(r.principal_id)], ['Scheduled', dt(r.scheduled_date)], ['Status', r.state]])}
      <h2>Repair Jobs</h2>${table([['a', 'Activity'], ['d', 'Description'], ['v', 'Vendor'], ['q', 'Qty', 'r'], ['p', 'Unit Price', 'r'], ['s', 'Subtotal', 'r']],
        r.repair_job_ids.map((j: any) => ({ a: nm(j.repair_activity_id), d: j.description, v: nm(j.partner_id), q: j.quantity, p: money(j.price_unit), s: money(j.price_subtotal) })))}
      ${kv([['Total', money(r.total_cost)]])}`;
    return { type: 'text/html', body: page('Repair Estimate', co, body) };
  },
};

// ---------------- additional documents (print menu parity) ----------------
const retitle = (base: string, title: string, extra?: (c: Db, id: number) => Promise<string>) => async (c: Db, id: number, co: any): Promise<Out> => {
  const out = await PRINTS[base](c, id, co);
  const more = extra ? await extra(c, id) : '';
  return { ...out, body: out.body.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`).replace(/<h1>[^<]*<\/h1>/, `<h1>${esc(title)}</h1>`).replace('</body>', `${more}</body>`) };
};
const inner = (html: string) => html.replace(/^[\s\S]*?<body>/, '').replace(/<\/body>[\s\S]*$/, '').replace(/<div class="no-print">[\s\S]*?<\/div>/, '');
const perJob = (base: string, title: string) => async (c: Db, id: number, co: any): Promise<Out> => {
  const jobs = await all(c, `select id from nvocc_service_job where job_manifest_id = $1 order by index_number nulls last, id`, [id]);
  if (!jobs.length) throw new UserError('No jobs attached to this manifest');
  const docs = await Promise.all(jobs.map((j) => PRINTS[base](c, j.id, co)));
  const brk = '<div style="page-break-after:always"></div>';
  if (docs[0].body.includes('<div class="sheet">')) { // layout documents: keep their stylesheet, stack the sheets
    const head = docs[0].body.slice(0, docs[0].body.indexOf('<div class="sheet">'));
    return { type: 'text/html', body: `${head}${docs.map((d) => d.body.slice(d.body.indexOf('<div class="sheet">'), d.body.lastIndexOf('</body>'))).join(brk)}</body></html>` };
  }
  return { type: 'text/html', body: page(title, co, docs.map((d) => inner(d.body)).join(brk)).replace(/<div class="hdr">[\s\S]*?<\/div><\/div>/, '') };
};
async function jobDoc(c: Db, id: number, co: any, title: string, text: (j: any) => string): Promise<Out> {
  const j = await readOne(c, 'nvocc.service.job', id);
  const body = `<div class="grid">${kv([['Ref', j.name], ['Date', dt(new Date())], ['HBL / MBL', `${j.hbl_number ?? ''} / ${j.mbl_number ?? ''}`], ['IGM / Index', `${j.igm_number ?? ''} / ${j.index_number ?? ''}`]])}
    ${kv([['Consignee', nm(j.customer_id)], ['Vessel / Voyage', `${nm(j.vessel_id)} / ${nm(j.voyage_id)}`], ['Port of Discharge', nm(j.destination_port_un_location_id)], ['Containers', j.container_ids.map((x: any) => x.container_number).join(', ')]])}</div>
    <div style="margin-top:16px;white-space:pre-wrap">${text(j)}</div><p style="margin-top:48px">For and on behalf of ${esc(co?.name)}<br><br>_______________________<br>Authorised Signatory</p>`;
  return { type: 'text/html', body: page(title, co, body) };
}
function xml(tag: string, obj: Record<string, unknown>): string {
  return `<${tag}>${Object.entries(obj).map(([k, v]) => Array.isArray(v) && typeof v[0] === 'object' ? v.map((x) => xml(k, x as any)).join('') : `<${k}>${esc(Array.isArray(v) ? v[1] : v ?? '')}</${k}>`).join('')}</${tag}>`;
}
async function jobXml(c: Db, id: number) {
  const j = await readOne(c, 'nvocc.service.job', id);
  return xml('Shipment', { JobID: j.name, HBL: j.hbl_number, MBL: j.mbl_number, Type: nm(j.shipment_type_id), Vessel: nm(j.vessel_id), Voyage: nm(j.voyage_id), POL: nm(j.origin_port_un_location_id), POD: nm(j.destination_port_un_location_id),
    ETD: dt(j.etd_time), ETA: dt(j.eta_time), Customer: nm(j.customer_id), Description: j.description, GrossWeight: j.gross_weight_unit, Volume: j.volume_unit, Packages: j.pack_unit,
    Party: j.shipment_partner_ids.map((p: any) => ({ Type: nm(p.partner_type_id), Name: nm(p.partner_id) })),
    Container: j.container_ids.map((x: any) => ({ Number: x.container_number, SizeType: nm(x.container_type_id), Seal: x.seal_number, Packages: x.quantity, GrossWeight: x.weight_unit, Volume: x.volume_unit })) });
}
async function jobFreight(c: Db, id: number, co: any, title: string): Promise<Out> {
  const j = await readOne(c, 'nvocc.service.job', id);
  const rows = j.revenue_line_ids.map((l: any) => ({ d: l.charge_description, p: nm(l.partner_id), cur: nm(l.amount_currency_id), q: l.quantity, r: money(l.amount_rate), t: money(l.total_amount) }));
  const body = `<div class="grid">${kv([['Job', j.name], ['HBL', j.hbl_number], ['Customer', nm(j.customer_id)], ['Terms', j.payment_terms === 'ccx' ? 'COLLECT' : 'PREPAID']])}
    ${kv([['Vessel / Voyage', `${nm(j.vessel_id)} / ${nm(j.voyage_id)}`], ['POL / POD', `${nm(j.origin_port_un_location_id)} / ${nm(j.destination_port_un_location_id)}`], ['Containers', j.container_ids.length], ['TEU', j.teu_total]])}</div>
    <h2>Containers</h2>${table([['n', 'Container'], ['t', 'Type'], ['s', 'Seal'], ['p', 'Pkgs', 'r'], ['w', 'Weight', 'r'], ['v', 'CBM', 'r']], j.container_ids.map((x: any) => ({ n: x.container_number, t: nm(x.container_type_id), s: x.seal_number, p: x.quantity, w: x.weight_unit, v: x.volume_unit })))}
    <h2>Freight</h2>${table([['d', 'Charge'], ['p', 'Party'], ['cur', 'Cur'], ['q', 'Qty', 'r'], ['r', 'Rate', 'r'], ['t', 'Local Amount', 'r']], rows)}`;
  return { type: 'text/html', body: page(title, co, body) };
}
async function depositDoc(c: Db, id: number, co: any, title: string): Promise<Out> {
  const d = await readOne(c, 'security.deposit', id);
  const body = `<div class="grid">${kv([['Ref', d.name], ['Partner', nm(d.partner_id)], ['Job / HBL', `${nm(d.service_job_id)} ${d.job_bl_number ?? ''}`], ['Journal', nm(d.journal_id)]])}
    ${kv([['Deposit Amount', `${money(d.deposit_amount)} ${nm(d.currency_id)}`], ['Adjusted', money(d.adjusted_amount)], ['Refunded', money(d.refunded_amount)], ['Refundable', money(d.refundable_amount)]])}</div>
    <h2>Received</h2>${table([['j', 'Journal'], ['a', 'Amount', 'r'], ['s', 'Status']], d.received_payment_line.map((r: any) => ({ j: nm(r.received_journal_id), a: money(r.amount), s: r.payment_status })))}
    <h2>Refunded</h2>${table([['j', 'Journal'], ['a', 'Amount', 'r'], ['p', 'Pay To'], ['n', 'Cheque No'], ['dd', 'Cheque Date']], d.refunded_payment_line.map((r: any) => ({ j: nm(r.refunded_journal_id), a: money(r.amount), p: r.pay_to, n: r.refunded_cheque_number, dd: dt(r.refunded_cheque_date) })))}
    <p style="margin-top:48px">Received by ____________________ &nbsp; Authorised by ____________________</p>`;
  return { type: 'text/html', body: page(title, co, body) };
}
async function requisitionDoc(c: Db, id: number, co: any): Promise<Out> {
  const r = await readOne(c, 'security.deposit.refund.requisition', id);
  return { type: 'text/html', body: page('Security Deposit Refund Requisition', co, kv([['Requisition #', r.name], ['Date', dt(r.date)], ['Job', nm(r.nvocc_service_job_id)], ['HBL / MBL', `${r.hbl_number ?? ''} / ${r.mbl_number ?? ''}`],
    ['Client', nm(r.client_id)], ['Importer', nm(r.importer_id)], ['Clearing Agent', nm(r.clearing_agent_id)], ['Pay To', r.pay_to], ['Payer Name', r.payer], ['Vessel / Voyage', `${nm(r.vessel_id)} ${r.voyage ?? ''}`],
    ['Arrival', dt(r.arrival_date)], ['Free Days', r.free_days], ['Cheque Collection', dt(r.cheque_collection_date)], ['Status', r.state], ['Remarks', r.remarks]])) };
}
const gatePass = (title: string) => async (c: Db, id: number, co: any): Promise<Out> => {
  const b = await readOne(c, 'nvocc.pre.booking', id);
  const rows = b.pre_booking_cargo_line_ids.length ? b.pre_booking_cargo_line_ids.map((l: any) => ({ n: l.container_number, t: nm(l.container_type_id), s: l.seal_number }))
    : b.pre_booking_container_line_ids.flatMap((l: any) => Array.from({ length: l.count ?? 1 }, () => ({ n: '', t: nm(l.container_type_id), s: '' })));
  const body = `<div class="grid">${kv([['CRO #', b.cro_no], ['Booking', b.name], ['Customer', nm(b.client_id)], ['Valid Until', dt(b.booking_expiry_date)]])}
    ${kv([['Empty Depot', nm(b.empty_depot_id)], ['Shipping Line', nm(b.carrier_id)], ['Vessel / Voyage', `${nm(b.vessel_id)} ${nm(b.voyage_id)}`], ['Gate Pass No', b.gate_pass_no]])}</div>
    <h2>Containers</h2>${table([['n', 'Container'], ['t', 'Size/Type'], ['s', 'Seal'], ['v', 'Vehicle No'], ['d', 'Driver']], rows.map((r: any) => ({ ...r, v: '', d: '' })))}
    <p style="margin-top:40px">Depot In-charge ____________ &nbsp; Transporter ____________</p>`;
  return { type: 'text/html', body: page(title, co, body) };
};
async function usdFactor(c: Db, m: any) {
  const usd = await one(c, `select c.id, (select rate from res_currency_rate r where r.currency_id = c.id order by r.name desc limit 1) rate from res_currency c where c.name = 'USD'`);
  if (m.currency_id?.[0] === usd?.id) return 1;
  return usd?.rate ? (Number(m.currency_exchange_rate) || 1) / Number(usd.rate) : null;
}
Object.assign(PRINTS, {
  gate_in_pass: gatePass('Gate In Pass'), gate_pass: gatePass('Gate Pass'), office_copy: retitle('booking_confirmation', 'Office Copy'),
  endorsement_letter: (c: Db, id: number, co: any) => jobDoc(c, id, co, 'Endorsement Letter', (j) => `To,\nThe Terminal Manager / Customs Authorities\n\nWe hereby endorse the above Bill of Lading in favour of ${esc(nm(j.customer_id))} for clearance and delivery of the cargo described therein.`),
  noc: (c: Db, id: number, co: any) => jobDoc(c, id, co, 'No Objection Certificate', (j) => `To whom it may concern,\n\nWe have no objection to the release/delivery of the above containers to ${esc(nm(j.customer_id))} or their authorised clearing agent, subject to payment of all charges.`),
  job_gate_pass: (c: Db, id: number, co: any) => jobDoc(c, id, co, 'Gate Pass', (j) => `Please allow the following containers to gate out: ${esc(j.container_ids.map((x: any) => x.container_number).join(', '))}.\nD/O: ${esc(j.do_number ?? '-')} valid until ${dt(j.do_validity)}.`),
  job_igm: (c: Db, id: number, co: any) => jobDoc(c, id, co, 'IGM', (j) => `Index ${esc(j.index_number ?? '')} — ${esc(j.description ?? '')}\nPackages: ${j.pack_unit ?? ''}  Gross weight: ${j.gross_weight_unit ?? ''}`),
  sd_requisition: async (c: Db, id: number, co: any) => {
    const r = await one(c, `select id from security_deposit_refund_requisition where nvocc_service_job_id = $1 order by id desc limit 1`, [id]);
    if (!r) throw new UserError('No SD refund requisition for this job');
    return requisitionDoc(c, r.id, co);
  },
  sd_requisition_doc: requisitionDoc,
  job_freight_manifest: (c: Db, id: number, co: any) => jobFreight(c, id, co, 'Freight Manifest'),
  job_freight_summary: (c: Db, id: number, co: any) => jobFreight(c, id, co, 'Freight Summary'),
  job_freight_recap: (c: Db, id: number, co: any) => jobFreight(c, id, co, 'Freight Recapitulation'),
  export_edi: async (c: Db, id: number) => ({ type: 'application/xml', filename: `edi_job_${id}.xml`, body: `<?xml version="1.0" encoding="UTF-8"?>${await jobXml(c, id)}` }),
  manifest_edi: async (c: Db, id: number) => {
    const m = await readOne(c, 'nvocc.manifest', id);
    const jobs = await all(c, `select id from nvocc_service_job where job_manifest_id = $1 order by index_number nulls last, id`, [id]);
    const head = xml('Header', { Manifest: m.name, Vessel: nm(m.vessel_id), Voyage: nm(m.voyage_id), IGM: m.igm_no, IGMDate: dt(m.igm_date), Arrival: dt(m.arrival_date) });
    return { type: 'application/xml', filename: `edi_manifest_${id}.xml`, body: `<?xml version="1.0" encoding="UTF-8"?><Manifest>${head}${(await Promise.all(jobs.map((j) => jobXml(c, j.id)))).join('')}</Manifest>` };
  },
  manifest_arrival_notice: perJob('arrival_notice', 'Arrival Notices'), manifest_bl: perJob('hbl', 'Bills of Lading'),
  cargo_book: retitle('freight_manifest', 'Cargo Book'), manifest_igm: retitle('freight_manifest', 'IGM'),
  invoice_no_payment: retitle('invoice', 'Invoice'), credit_note: retitle('invoice', 'Credit Note'), original_bills: retitle('invoice', 'Original Bill'),
  detention_invoice: retitle('invoice', 'Detention Invoice', async (c: Db, id: number) => {
    const rows = await all(c, `select cr.name container, d.date_from, d.date_to, d.free_days, d.log_days, d.total_amount from account_invoice_line l join nvocc_detention_charge d on d.id = l.nvocc_detention_charge_id
      left join container_registry cr on cr.id = d.container_registry_id where l.move_id = $1`, [id]);
    return rows.length ? `<h2>Detention Details</h2>${table([['container', 'Container'], ['date_from', 'From'], ['date_to', 'To'], ['free_days', 'Free', 'r'], ['log_days', 'Chargeable Days', 'r'], ['total_amount', 'Amount', 'r']], rows.map((r) => ({ ...r, total_amount: money(r.total_amount) })))}` : '';
  }),
  advance_detention: retitle('invoice', 'Advance Detention'),
  sd_adjustment_local: retitle('invoice', 'SD Adjustment Local', async (c: Db, id: number) => {
    const rows = await all(c, `select sd.name, a.adjustment_amount from security_deposit_adjustment a join security_deposit sd on sd.id = a.security_deposit_id where a.move_id = $1`, [id]);
    return `<h2>Security Deposit Adjustments</h2>${table([['name', 'Deposit'], ['adjustment_amount', 'Adjusted', 'r']], rows.map((r) => ({ ...r, adjustment_amount: money(r.adjustment_amount) })))}`;
  }),
  sd_adjustment_detention: retitle('invoice', 'SD Adjustment Detention'),
  invoice_usd: async (c: Db, id: number, co: any) => {
    const m = await readOne(c, 'account.move', id);
    const f = await usdFactor(c, m);
    if (f === null) throw new UserError('Set a USD exchange rate (Accounting › Currencies) to print in USD');
    const out = await PRINTS.invoice(c, id, co);
    return { ...out, body: out.body.replace(/<h1>[^<]*<\/h1>/, '<h1>Invoice (in USD)</h1>').replace('</body>', `<p class="muted">Amounts converted to USD at ${f.toFixed(6)} per invoice currency unit: total USD ${money(Number(m.amount_total) * f)}</p></body>`) };
  },
  receipt_voucher: (c: Db, id: number, co: any, model?: string) => retitle(model === 'account.payment' ? 'payment_receipt' : 'voucher', 'Receipt Voucher')(c, id, co),
  move_payment_receipt: retitle('voucher', 'Payment Receipt'), payment_voucher: retitle('payment_receipt', 'Payment Voucher'), customer_payment: retitle('payment_receipt', 'Customer Payment'),
  principal_soa_pdf: async (c: Db, id: number, co: any) => {
    const s = await readOne(c, 'account.principal.soa.summary', id);
    return { type: 'text/html', body: page('Principal SOA', co, `${kv([['Ref', s.name], ['Principal', nm(s.principal_id)], ['Period', `${dt(s.date_from)} – ${dt(s.date_to)}`], ['Vessel / Voyage', `${nm(s.vessel_id)} ${nm(s.voyage_id)}`]])}
      <h2>Summary</h2>${table([['type', 'Type'], ['receivable', 'Receivable', 'r'], ['payable', 'Payable', 'r'], ['commission', 'Commission', 'r'], ['margin', 'Margin', 'r'], ['net', 'Net', 'r']],
        s.principal_soa_line_ids.map((l: any) => ({ type: l.type, receivable: money(l.receivable), payable: money(l.payable), commission: money(l.commission), margin: money(l.margin), net: money(l.net_pay_receive) })))}`) };
  },
  sd_refund: (c: Db, id: number, co: any) => depositDoc(c, id, co, 'Security Deposit Refund'),
  sd_transfer: (c: Db, id: number, co: any) => depositDoc(c, id, co, 'Security Deposit Transfer'),
});

export const PRINT_NAMES = () => Object.keys(PRINTS);
/** Override or add print renderers (used by print-layouts.ts). */
export function registerPrints(p: Record<string, (c: Db, id: number, co: any, model?: string, uid?: number) => Promise<Out>>) { Object.assign(PRINTS, p); }

export async function renderPrint(c: Db, model: string, id: number, name: string, ctx: Ctx): Promise<Out> {
  const fn = PRINTS[name];
  if (!fn) throw new UserError(`Unknown document ${name}`);
  const co = await one(c, `select * from res_company where id = $1`, [ctx.company_id]);
  return fn(c, id, co, model, ctx.uid);
}
