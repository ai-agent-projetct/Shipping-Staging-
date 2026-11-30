/**
 * Renders the remaining source-app documents from templates/mrt-layouts.json (layout data converted from the
 * source app's report templates: bands, positions, labels, data references — no images or legal text).
 * Data references are resolved generically against our records: `root.<field>`, `root_<m2o chain>.<field>`,
 * datasource arrays (o2m/m2m names) and a set of aliases for the source app's computed names.
 */
import { readFileSync } from 'node:fs';
import { all, one, type Db } from './db.ts';
import { models, type Field } from './meta.ts';
import { readOne } from './orm.ts';
import { renderLayout, amountInWords, type Layout, type Item } from './layout.ts';
import { registerPrints } from './prints.ts';

type Tpl = { id: number; name: string; model: string; bands: Layout['bands'] };
const TPL: Tpl[] = JSON.parse(readFileSync(new URL('./templates/mrt-layouts.json', import.meta.url), 'utf8')).templates.filter((t: any) => !t.error);

const n2 = (v: unknown) => Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function fmt(f: Field | undefined, v: any): string {
  if (v === null || v === undefined || v === false && f?.type !== 'bool') return '';
  switch (f?.type) {
    case 'm2o': return Array.isArray(v) ? v[1] ?? '' : String(v);
    case 'm2m': return Array.isArray(v) ? v.map((x: any) => x[1]).join(', ') : '';
    case 'sel': return f.options?.find(([k]) => k === v)?.[1] ?? String(v);
    case 'bool': return v ? 'Yes' : '';
    case 'money': case 'float': return n2(v);
    case 'date': return String(v).slice(0, 10);
    case 'dt': return new Date(v).toISOString().slice(0, 16).replace('T', ' ');
    case 'o2m': return '';
    default: return String(v);
  }
}
function formatRec(model: string, rec: any): Record<string, any> {
  const mo = models[model];
  const out: Record<string, any> = { id: rec.id, display_name: rec.display_name };
  for (const f of Object.values(mo.fields)) out[f.name] = fmt(f, rec[f.name]);
  return out;
}
const addrObj = (p: any) => p ? { name: p.name ?? '', street: p.street ?? '', street2: p.street2 ?? '', city: p.city ?? '', zip: p.zip ?? '', state: p.state ?? '', state_id: p.state ?? '',
  country: p.country ?? '', phone: p.phone ?? '', mobile: p.mobile ?? '', email: p.email ?? '', website: p.website ?? '', trn: p.vat ?? '', trn_title: p.vat ? 'NTN' : '' } : {};
async function partnerRow(c: Db, id: number | null | undefined) {
  if (!id) return null;
  return one(c, `select p.name, p.street, p.street2, p.city, p.zip, s.name state, co.name country, p.phone, p.mobile, p.email, p.website, p.vat
    from res_partner p left join res_country co on co.id = p.country_id left join res_country_state s on s.id = p.state_id where p.id = $1`, [id]);
}
async function companyObj(c: Db, co: any) {
  const country = co?.country_id ? (await one(c, `select name from res_country where id = $1`, [co.country_id]))?.name : '';
  return { ...addrObj({ ...co, country, vat: co?.vat }), logo: co?.logo ?? null };
}
const today = () => new Date().toLocaleDateString('sv');
const PARTY: Record<string, [string, number]> = { shipper: ['SHIPPER', 0], consignee: ['CONSIGNEE', 0], notify_1: ['NOTIFY', 0], notify_2: ['NOTIFY', 1], dest_agent: ['OVERSEAS_AGENT', 0], clearing_agent: ['CLEARING_AGENT', 0], transporter: ['TRANSPORTER', 0] };
async function parties(c: Db, field: 'nvocc_service_job_id' | 'pre_booking_id', id: number) {
  const rows = await all(c, `select upper(t.code) code, jp.partner_id from nvocc_job_partner jp join res_partner_type t on t.id = jp.partner_type_id where jp.${field} = $1 order by jp.id`, [id]);
  const out: Record<string, any> = {};
  for (const [k, [code, i]] of Object.entries(PARTY)) out[k] = await partnerRow(c, rows.filter((r) => r.code === code)[i]?.partner_id);
  return out;
}

/** Source-app computed names → our values, per model. */
async function aliases(c: Db, model: string, rec: any, ctx: { co: any; user: string }): Promise<Record<string, any>> {
  const base = { printed_date: today(), printed_by: ctx.user, print_by: ctx.user, powered_by: '', report_watermark: 'NON NEGOTIABLE' };
  if (model === 'nvocc.service.job') {
    const p = await parties(c, 'nvocc_service_job_id', rec.id);
    const cont = await all(c, `select sc.container_number, ct.code from nvocc_shipment_container sc left join freight_container_type ct on ct.id = sc.container_type_id where sc.nvocc_service_job_id = $1`, [rec.id]);
    return { ...base, shipper: p.shipper?.name ?? (Array.isArray(rec.customer_id) ? rec.customer_id[1] : ''), consignee: p.consignee?.name ?? '', clearing_agent: p.clearing_agent?.name ?? '',
      agent: p.dest_agent?.name ?? (rec.shipping_line_id?.[1] ?? ''), dest_agent: p.dest_agent?.name ?? '', MarksnNums: rec.marksn_number ?? '', voyage_number: rec.voyage_id?.[1] ?? '',
      container_info: cont.map((x) => `${x.container_number ?? ''}${x.code ? ` (${x.code})` : ''}`).join(', '), pack: [rec.pack_unit, rec.pack_unit_uom_id?.[1]].filter(Boolean).join(' '),
      total_pack: rec.pack_unit ?? '', total_weight: n2(rec.gross_weight_unit), total_net: n2(rec.net_weight_unit), hs_code: '', operation_name: rec.direction === 'import' ? 'Import' : 'Export',
      time_eta: rec.eta_time ? new Date(rec.eta_time).toISOString().slice(11, 16) : '', time_ata: rec.ata_time ? new Date(rec.ata_time).toISOString().slice(11, 16) : '',
      time_atd: rec.atd_time ? new Date(rec.atd_time).toISOString().slice(11, 16) : '', eta: fmt(models[model].fields.eta_time, rec.eta_time), etd: fmt(models[model].fields.etd_time, rec.etd_time),
      job_no: rec.hbl_number ?? '', job_id: rec.id, company_currency: (await one(c, `select cur.name from res_company co join res_currency cur on cur.id = co.currency_id where co.id = $1`, [ctx.co?.id]))?.name ?? '',
      transhipment_vessel: '', container_number: cont.map((x) => x.container_number).filter(Boolean).join(', ') };
  }
  if (model === 'nvocc.pre.booking') {
    const p = await parties(c, 'pre_booking_id', rec.id);
    const lines = await all(c, `select l.count, ct.code, cm.name commodity from nvocc_pre_booking_container_lines l left join freight_container_type ct on ct.id = l.container_type_id left join freight_commodity cm on cm.id = l.commodity where l.pre_booking_id = $1`, [rec.id]);
    const cargo = await all(c, `select container_number from nvocc_pre_booking_cargo_lines where pre_booking_id = $1`, [rec.id]);
    return { ...base, cv: rec.vessel_id?.[1] ?? '', voyage_number: rec.voyage_id?.[1] ?? '', shipper: p.shipper?.name ?? rec.client_id?.[1] ?? '', clearing_agent: p.clearing_agent?.name ?? '',
      Agent: ctx.co?.name ?? '', Transporter: p.transporter?.name ?? '', container: cargo.map((x) => x.container_number).filter(Boolean).join(', '),
      container_summary_count: lines.map((l) => `${l.count} x ${l.code}`).join(', '), container_summary_commodity: [...new Set(lines.map((l) => l.commodity).filter(Boolean))].join(', ') };
  }
  if (model === 'account.move') {
    const cur = rec.currency_id?.[1] ?? '';
    const job = rec.nvocc_service_job_id ? await one(c, `select hbl_number from nvocc_service_job where id = $1`, [rec.nvocc_service_job_id[0]]) : null;
    const tot = await one(c, `select coalesce(sum(debit),0) d, coalesce(sum(credit),0) cr from account_move_line where move_id = $1`, [rec.id]);
    const titles: Record<string, string> = { out_invoice: 'Invoice', out_refund: 'Credit Note', in_invoice: 'Vendor Bill', in_refund: 'Debit Note', entry: 'Journal Voucher' };
    return { ...base, partner: rec.partner_id?.[1] ?? '', currency_symbol: cur, f_currency: cur, usd_currency: 'USD', adv_currency: cur, sd_adjustment_currency_id: cur,
      document_name: titles[rec.move_type] ?? 'Document', report_type: titles[rec.move_type] ?? '', report_label: rec.label ?? '', hbl_number: job?.hbl_number ?? '',
      amount_total_in_word: amountInWords(Number(rec.amount_total ?? 0), cur), total_debit: n2(tot?.d), total_credit: n2(tot?.cr), rounding_off: '0.00', bank_address_flag: false,
      total_sd_adjusted_amount_in_word: amountInWords(Number(rec.total_sd_adjusted_amount ?? 0), cur) };
  }
  if (model === 'account.payment') {
    const cur = rec.currency_id?.[1] ?? '';
    return { ...base, reference_number: rec.name ?? '', customer_name: rec.partner_id?.[1] ?? '', bank_account: rec.journal_id?.[1] ?? '', final_total_amount: n2(rec.amount),
      final_amount_in_words: amountInWords(Number(rec.amount ?? 0), cur), amount_in_words: amountInWords(Number(rec.amount ?? 0), cur), final_total_base_amount: n2(rec.amount),
      final_total_base_amount_in_word: amountInWords(Number(rec.amount ?? 0), cur), invoice: rec.invoice_bill_number ?? '', report_type: rec.payment_type === 'inbound' ? 'Receipt' : 'Payment', hbl_number: '' };
  }
  if (model === 'security.deposit') {
    const cur = rec.currency_id?.[1] ?? '';
    return { ...base, currency_symbol: cur, amount_in_words: amountInWords(Number(rec.refunded_amount || rec.deposit_amount || 0), cur), pay_to: rec.partner_id?.[1] ?? '',
      transfer_date: rec.deposit_in_bank_date ?? '', transfer_name: rec.journal_id?.[1] ?? '', transfered_amt_in_words: amountInWords(Number(rec.refundable_amount ?? 0), cur) };
  }
  if (model === 'nvocc.manifest') return { ...base, voyage_number: rec.voyage_id?.[1] ?? '' };
  if (model === 'account.principal.soa.summary') return { ...base, wizard_currency_id: '', invoice_type: rec.shipment_type ?? '', remark: '' };
  return base;
}

type Ctx = { co: any; user: string };
async function formatted(c: Db, model: string, id: number, x: Ctx) {
  const rec = await readOne(c, model, id);
  return { rec, obj: { ...formatRec(model, rec), ...(await aliases(c, model, rec, x)) } };
}

/** Resolve "a_b_c" (m2o chain, with special names) starting from a record; returns a formatted object. */
async function resolveRel(c: Db, model: string, rec: any, rel: string, x: Ctx): Promise<Record<string, any> | null> {
  if (/(^|_)company_(address|id)$/.test(rel)) return companyObj(c, x.co);
  const pm = rel.match(/^(shipper|consignee|notify_1|notify_2|dest_agent|clearing_agent|transporter)_address(?:_country_id)?$/);
  if (pm && (model === 'nvocc.service.job' || model === 'nvocc.pre.booking')) {
    const p = (await parties(c, model === 'nvocc.service.job' ? 'nvocc_service_job_id' : 'pre_booking_id', rec.id))[pm[1]];
    return rel.endsWith('_country_id') ? { name: p?.country ?? '' } : addrObj(p);
  }
  if (model === 'account.move' && rel === 'charge_service_job_ids' && rec.nvocc_service_job_id) return (await formatted(c, 'nvocc.service.job', rec.nvocc_service_job_id[0], x)).obj;
  if (model === 'account.move' && rel.startsWith('payment')) {
    const pay = await one(c, `select p.id from account_payment p join rel_account_payment_invoice_ids r on r.a = p.id where r.b = $1 and p.state = 'posted' order by p.id limit 1`, [rec.id]);
    if (rel === 'payment_company_address') return companyObj(c, x.co);
    return pay ? (await formatted(c, 'account.payment', pay.id, x)).obj : {};
  }
  if (model === 'nvocc.service.job' && rel.startsWith('sd_refund_req')) {
    const r = await one(c, `select id from security_deposit_refund_requisition where nvocc_service_job_id = $1 order by id desc limit 1`, [rec.id]);
    if (rel === 'sd_refund_req') return r ? (await formatted(c, 'security.deposit.refund.requisition', r.id, x)).obj : {};
    const d = await one(c, `select id from security_deposit where service_job_id = $1 order by id desc limit 1`, [rec.id]);
    return d ? (await formatted(c, 'security.deposit', d.id, x)).obj : {};
  }
  if (model === 'nvocc.manifest' && rel.startsWith('service_job_ids')) {
    const j = await one(c, `select id from nvocc_service_job where job_manifest_id = $1 order by index_number nulls last, id limit 1`, [rec.id]);
    if (!j) return {};
    const rest = rel.slice('service_job_ids'.length).replace(/^_/, '');
    const jr = await formatted(c, 'nvocc.service.job', j.id, x);
    return rest ? resolveRel(c, 'nvocc.service.job', jr.rec, rest, x) : jr.obj;
  }
  // generic m2o chain, longest field name first
  const mo = models[model];
  const parts = rel.split('_');
  for (let i = parts.length; i > 0; i--) {
    const f = mo.fields[parts.slice(0, i).join('_')];
    if (!f || (f.type !== 'm2o' && f.type !== 'm2m')) continue;
    const target = Array.isArray(rec[f.name]) ? (f.type === 'm2o' ? rec[f.name][0] : rec[f.name][0]?.[0]) : null;
    if (!target) return {};
    const sub = await formatted(c, f.relation!, target, x);
    const rest = parts.slice(i).join('_');
    return rest ? resolveRel(c, f.relation!, sub.rec, rest, x) : sub.obj;
  }
  return null;
}

/** Datasource arrays for data bands. */
async function resolveArray(c: Db, model: string, rec: any, rootObj: any, ds: string, x: Ctx): Promise<any[]> {
  if (ds === 'root') return [rootObj];
  const name = ds.replace(/^root_/, '');
  const mo = models[model];
  if (/sub_total|Sub_total|total_detention|other_charge|amount_in_words|summary_data/.test(name)) {
    const t = { total: rootObj.amount_total ?? '', subtotal: rootObj.amount_untaxed ?? '', total_vat: rootObj.amount_tax ?? '', subtotal_vat: rootObj.amount_tax ?? '', total_discount: '0.00',
      advance_total: rootObj.amount_total ?? '', total_local_adv_amount: rootObj.amount_total_signed ?? '', total_with_credit: rootObj.amount_total ?? '',
      total_with_credit_in_words: rootObj.amount_total_in_word ?? '', subtotal_with_credit_amount_in_words: rootObj.amount_total_in_word ?? '', final_total_in_words: rootObj.amount_total_in_word ?? '',
      advance_den_total_amount_in_words: rootObj.amount_total_in_word ?? '', net_amount_in_words: rootObj.amount_total_in_word ?? '', payment_amount: '', due_amount: rootObj.amount_residual ?? '' };
    return [t];
  }
  if (model === 'account.move' && /^invoice_line_ids/.test(name)) {
    const lines = await all(c, `select id, price_total, price_subtotal from account_invoice_line where move_id = $1 order by sequence, id`, [rec.id]);
    return Promise.all(lines.map(async (l, i) => {
      const o = (await formatted(c, 'account.invoice.line', l.id, x)).obj;
      return { ...o, index: i + 1, symbol: rootObj.currency_id, invoice_total: o.price_total, vat: n2(Number(l.price_total) - Number(l.price_subtotal)), total: o.price_total,
        amount_home_currency: o.price_subtotal, amount_per_qty_home_currecy: o.price_unit, inv_total: o.price_total, inv_sub_total: o.price_subtotal };
    }));
  }
  if (model === 'account.payment' && /line_dict/.test(name)) {
    return all(c, `select m.name invoice_name, m.invoice_date::text date, m.amount_total, m.amount_total - m.amount_residual amount from rel_account_payment_invoice_ids r join account_move m on m.id = r.b where r.a = $1`, [rec.id])
      .then((rows) => rows.map((r) => ({ ...r, amount_total: n2(r.amount_total), amount: n2(r.amount), company_currency_id: rootObj.currency_id })));
  }
  if (model === 'account.move' && name === 'payment_line_dict') {
    return all(c, `select p.name invoice_name, p.date::text date, p.amount amount_total, p.amount from account_payment p join rel_account_payment_invoice_ids r on r.a = p.id where r.b = $1`, [rec.id])
      .then((rows) => rows.map((r) => ({ ...r, amount_total: n2(r.amount_total), amount: n2(r.amount) })));
  }
  if (model === 'nvocc.pre.booking' && /container_info|container_temp/.test(name)) {
    return (await all(c, `select ct.code name, sum(l.count)::int total from nvocc_pre_booking_container_lines l left join freight_container_type ct on ct.id = l.container_type_id where l.pre_booking_id = $1 group by 1`, [rec.id]))
      .map((r) => ({ ...r, container: `${r.total} x ${r.name}`, value: `${r.total} x ${r.name}` }));
  }
  if (model === 'nvocc.pre.booking' && name === 'pre_booking_cargo') {
    return (await all(c, `select l.container_number container_number_id, ct.code, l.seal_number seal_no from nvocc_pre_booking_cargo_lines l left join freight_container_type ct on ct.id = l.container_type_id where l.pre_booking_id = $1`, [rec.id]))
      .map((r, i) => ({ ...r, index: i + 1, client_id: rootObj.client_id, cv: rootObj.cv, printed_date: today(), expected_delivery: rootObj.expected_delivery, clearing_agent: rootObj.clearing_agent }));
  }
  if (model === 'nvocc.service.job' && /^sd_refund_req/.test(name)) {
    const d = await one(c, `select id from security_deposit where service_job_id = $1 order by id desc limit 1`, [rec.id]);
    if (name.endsWith('received_payment_line') && d) return all(c, `select r.amount, j.name received_journal_id from received_payment_details r left join account_journal j on j.id = r.received_journal_id where r.security_deposit_id = $1`, [d.id]);
    const r = await resolveRel(c, model, rec, name, x);
    return r && Object.keys(r).length ? [r] : [];
  }
  if (model === 'nvocc.manifest' && /service_job_ids/.test(name)) {
    const jobs = await all(c, `select id from nvocc_service_job where job_manifest_id = $1 order by index_number nulls last, id`, [rec.id]);
    if (/container_ids$/.test(name)) return containerRows(c, jobs.map((j) => j.id));
    return Promise.all(jobs.map(async (j) => (await formatted(c, 'nvocc.service.job', j.id, x)).obj));
  }
  if (/container_ids$/.test(name) && model === 'nvocc.service.job') return containerRows(c, [rec.id]);
  const f = mo.fields[name];
  if (f?.type === 'o2m' || f?.type === 'm2m') {
    const ids: number[] = f.type === 'o2m' ? (rec[name] ?? []).map((r: any) => r.id) : (rec[name] ?? []).map((r: any) => r[0]);
    return Promise.all(ids.map(async (id, i) => ({ ...(await formatted(c, f.relation!, id, x)).obj, index: i + 1 })));
  }
  return [];
}
async function containerRows(c: Db, jobIds: number[]) {
  const rows = await all(c, `select sc.*, ct.code type_code, iso.name iso, cr.name reg from nvocc_shipment_container sc left join freight_container_type ct on ct.id = sc.container_type_id
    left join freight_container_iso_code iso on iso.id = ct.container_code_id left join container_registry cr on cr.id = sc.container_registry_id where sc.nvocc_service_job_id = any($1) order by sc.id`, [jobIds]);
  return rows.map((r, i) => ({ index: i + 1, container_number: r.container_number ?? r.reg ?? '', container_registry_id: r.container_number ?? r.reg ?? '', seal_number: r.seal_number ?? '',
    container_type_id: r.type_code ?? '', container_code_id: r.iso ?? r.type_code ?? '', total_weight_unit: n2(r.weight_unit), total_net: n2(r.net_weight_unit), soc: r.soc === 'Y' ? 'Yes' : 'No', pack_type: r.quantity ?? '' }));
}

function collect(items: Item[], ds: Set<string>, ph: Set<string>) {
  for (const it of items) {
    if (it.t === 'panel') { if (it.ds) ds.add(it.ds); collect(it.items, ds, ph); }
    else if (it.t === 'text') for (const m of it.text.match(/\{([\w.]+)\}/g) ?? []) ph.add(m.slice(1, -1));
  }
}
async function terms(c: Db, model: string, rec: any, docName: string) {
  if (model === 'nvocc.service.job') {
    const r = await one(c, `select t.terms_and_conditions from nvocc_service_job_terms t join freight_document_type d on d.id = t.document_type_id where t.nvocc_service_job_id = $1 and d.name ilike $2 limit 1`, [rec.id, `%${docName}%`]);
    if (r) return String(r.terms_and_conditions ?? '').replace(/<[^>]+>/g, '\n').replace(/\n{2,}/g, '\n').trim();
  }
  if (model === 'nvocc.pre.booking' && rec.note) return String(rec.note).replace(/<[^>]+>/g, '\n').trim();
  const t = await one(c, `select x.terms_and_conditions from freight_document_type d join docx_template x on x.id = d.report_template_id where d.name ilike $1 limit 1`, [`%${docName}%`]);
  return String(t?.terms_and_conditions ?? '').replace(/<[^>]+>/g, '\n').trim();
}

async function render(c: Db, tpl: Tpl, id: number, co: any, uid?: number) {
  const user = uid ? (await one(c, `select name from res_users where id = $1`, [uid]))?.name ?? '' : '';
  const x: Ctx = { co, user };
  const { rec, obj } = await formatted(c, tpl.model, id, x);
  const ds = new Set<string>(), ph = new Set<string>();
  for (const b of tpl.bands) { if (b.ds) ds.add(b.ds); collect(b.items, ds, ph); }
  const ctx: Record<string, any> = { root: obj, company: { logo: co?.logo ?? null }, terms: await terms(c, tpl.model, rec, tpl.name) };
  for (const p of ph) {
    const head = p.split('.')[0];
    if (head in ctx || head === 'row' || head === 'index' || !p.includes('.')) continue;
    ctx[head] = (await resolveRel(c, tpl.model, rec, head.replace(/^root_/, ''), x)) ?? {};
  }
  for (const d of ds) ctx[d] = await resolveArray(c, tpl.model, rec, obj, d, x);
  return renderLayout({ title: tpl.name, bands: tpl.bands }, ctx);
}

// template (model + name) → our print key(s)
const MAP: [string, string, string][] = [
  ['account.move', 'Payment Receipt', 'move_payment_receipt'], ['account.move', 'Advance Detention', 'advance_detention'], ['account.move', 'Receipt Voucher', 'move_receipt_voucher'],
  ['account.move', 'Customer Payment', 'move_customer_payment'], ['account.move', 'Detention Invoice', 'detention_invoice'], ['account.move', 'SD Adjustment Detention', 'sd_adjustment_detention'],
  ['account.move', 'Credit Note', 'credit_note'], ['account.move', 'SD Adjustment Local', 'sd_adjustment_local'], ['account.move', 'Voucher', 'voucher'],
  ['nvocc.service.job', 'NOC', 'noc'], ['nvocc.service.job', 'IGM', 'job_igm'], ['nvocc.service.job', 'Endorsement letter', 'endorsement_letter'], ['nvocc.service.job', 'Gate Pass', 'job_gate_pass'],
  ['nvocc.service.job', 'Security Deposit Refund Requisition', 'sd_requisition'], ['account.payment', 'Receipt Voucher', 'payment_receipt_voucher'], ['account.payment', 'Payment Voucher', 'payment_voucher'],
  ['account.payment', 'Customer Payment', 'customer_payment'], ['nvocc.pre.booking', 'Office Copy', 'office_copy'], ['nvocc.pre.booking', 'Gate Pass', 'gate_pass'], ['nvocc.pre.booking', 'Gate In Pass', 'gate_in_pass'],
  ['security.deposit', 'Security Deposit Refund', 'sd_refund'], ['security.deposit', 'Security Deposit Transfer', 'sd_transfer'], ['nvocc.manifest', 'IGM', 'manifest_igm'],
  ['nvocc.manifest', 'Arrival Notice', 'manifest_arrival_notice'], ['nvocc.manifest', 'Cargo Book', 'cargo_book'], ['nvocc.manifest', 'Bill of Lading', 'manifest_bl'],
  ['account.principal.soa.summary', 'Principal SOA PDF Report', 'principal_soa_pdf'],
];
const prints: Record<string, any> = {};
for (const [model, name, key] of MAP) {
  const tpl = TPL.find((t) => t.model === model && t.name.toLowerCase() === name.toLowerCase());
  if (tpl) prints[key] = async (c: Db, id: number, co: any, _m?: string, uid?: number) => ({ type: 'text/html', body: await render(c, tpl, id, co, uid) });
}
// one menu entry "Receipt Voucher" serves both invoices and payments
prints.receipt_voucher = (c: Db, id: number, co: any, model?: string, uid?: number) => (model === 'account.payment' ? prints.payment_receipt_voucher : prints.move_receipt_voucher)(c, id, co, model, uid);
registerPrints(prints);
models['account.move'].prints = [...(models['account.move'].prints ?? []), { name: 'move_customer_payment', label: 'Customer Payment' }];
export const TEMPLATE_PRINTS = Object.keys(prints);
