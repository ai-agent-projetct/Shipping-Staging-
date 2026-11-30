/**
 * Document layouts ported from the source app's report designs (band structure, positions in cm, labels),
 * rendered by layout.ts. Long legal/terms blocks print the Terms & Conditions configured in this app
 * (job terms per document type, booking terms, invoice narration) instead of hard-coded text.
 */
import { all, one, type Db } from './db.ts';
import { readOne } from './orm.ts';
import { renderLayout, amountInWords, type Item, type Layout } from './layout.ts';
import { registerPrints } from './prints.ts';

type O = { b?: boolean; size?: number; align?: 'left' | 'center' | 'right'; border?: string };
const T = (x: number, y: number, w: number, h: number, text: string, o: O = {}): Item => ({ t: 'text', x, y, w, h, text, ...o });
const L = (x: number, y: number, h: number): Item => ({ t: 'line', x, y, w: 0, h });
const I = (x: number, y: number, w: number, h: number): Item => ({ t: 'img', x, y, w, h, src: 'company.logo' });
const P = (x: number, y: number, w: number, h: number, items: Item[], extra: { ds?: string; rowH?: number } = {}): Item => ({ t: 'panel', x, y, w, h, items, ...extra });
const B: O = { b: true };

const nm = (v: any) => (Array.isArray(v) ? v[1] : v) ?? '';
const d10 = (v: unknown) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');
const money = (v: unknown) => Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const addr = (p: any) => [p?.street, p?.street2, [p?.city, p?.zip].filter(Boolean).join(' '), p?.country].filter(Boolean).join(', ');
const block = (p: any) => (p ? [p.name, addr(p)].filter(Boolean).join('\n') : '');
const strip = (html: unknown) => String(html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();

async function companyCtx(c: Db, co: any) {
  const country = co?.country_id ? (await one(c, `select name from res_country where id = $1`, [co.country_id]))?.name : '';
  return { name: co?.name ?? '', logo: co?.logo ?? null, address: addr({ ...co, country }), phone: co?.phone ?? '', email: co?.email ?? '' };
}
async function partner(c: Db, id: number | null | undefined) {
  if (!id) return null;
  return one(c, `select p.name, p.street, p.street2, p.city, p.zip, co.name country, p.vat from res_partner p left join res_country co on co.id = p.country_id where p.id = $1`, [id]);
}
async function portWithCountry(c: Db, id: number | null) {
  if (!id) return { name: '', full: '' };
  const r = await one(c, `select p.name, co.name country from freight_port p left join res_country co on co.id = p.country_id where p.id = $1`, [id]);
  return { name: r?.name ?? '', full: [r?.name, r?.country].filter(Boolean).join(', ') };
}
async function terms(c: Db, jobId: number, docName: RegExp) {
  const rows = await all(c, `select t.terms_and_conditions, d.name from nvocc_service_job_terms t join freight_document_type d on d.id = t.document_type_id where t.nvocc_service_job_id = $1`, [jobId]);
  const hit = rows.find((r) => docName.test(r.name));
  if (hit) return strip(hit.terms_and_conditions);
  const tpl = await one(c, `select d.name, x.terms_and_conditions from freight_document_type d left join docx_template x on x.id = d.report_template_id where d.name ~* $1 limit 1`, [docName.source]);
  return strip(tpl?.terms_and_conditions);
}

async function jobCtx(c: Db, id: number, co: any) {
  const j = await readOne(c, 'nvocc.service.job', id);
  const parties = await all(c, `select upper(t.code) code, jp.partner_id from nvocc_job_partner jp join res_partner_type t on t.id = jp.partner_type_id where jp.nvocc_service_job_id = $1 order by jp.id`, [id]);
  const by = async (code: string, n = 0) => partner(c, parties.filter((p) => p.code === code)[n]?.partner_id);
  const pol = await portWithCountry(c, j.origin_port_un_location_id?.[0]), pod = await portWithCountry(c, j.destination_port_un_location_id?.[0]);
  const unloc = async (v: any) => (v ? (await one(c, `select name from freight_un_location where id = $1`, [v[0]]))?.name ?? '' : '');
  const ts = j.routes_ids.find((r: any) => r.route_type === 'transshipment');
  const man = j.job_manifest_id ? await one(c, `select t.name terminal, t.address from nvocc_manifest m left join freight_port_terminal t on t.id = m.terminal_id where m.id = $1`, [j.job_manifest_id[0]]) : null;
  const consignee = (await by('CONSIGNEE')) ?? (await partner(c, j.customer_id?.[0]));
  const uomName = (v: any) => nm(v) || '';
  return {
    company: await companyCtx(c, co), name: j.name, printed_date: new Date().toLocaleDateString('sv'), watermark: 'NON NEGOTIABLE',
    hbl: j.hbl_number ?? '', mbl: j.mbl_number ?? '', vessel: nm(j.vessel_id), voyage: nm(j.voyage_id), index: j.index_number ?? '', igm: j.igm_number ?? '', igm_date: d10(j.igm_date),
    vir: j.vir_no ?? '', ata: d10(j.ata_time ?? j.eta_time), bl_date: d10(j.on_board_date ?? j.shipment_date), do_validity: d10(j.do_validity), do_number: j.do_number ?? '',
    payment_terms: j.payment_terms === 'ccx' ? 'Collect (CCX)' : 'Prepaid (PPX)', no_of_origin_copy: j.no_of_origin_copy ?? '',
    pol: pol.name, pol_full: pol.full, pod: pod.name, pod_full: pod.full, origin: await unloc(j.origin_un_location_id), place_of_delivery: (await unloc(j.destination_un_location_id)) || pod.full,
    place_of_receipt: j.place_of_receipt || pol.full, transhipment_port: ts ? nm(ts.from_location_id) : '', transhipment_vessel: ts ? nm(ts.vessel_id) : '',
    issue_place: nm(j.place_of_issue) || pol.name, issue_date: d10(j.place_of_issue_date ?? j.on_board_date),
    shipper: block(await by('SHIPPER')), consignee: block(consignee), notify1: block(await by('NOTIFY')), notify2: block(await by('NOTIFY', 1)),
    agent: block(await by('OVERSEAS_AGENT')) || nm(j.shipping_line_id), clearing_agent: (await by('CLEARING_AGENT'))?.name ?? '', shipping_line: nm(j.shipping_line_id),
    terminal: man?.terminal ?? '', terminal_full: [man?.terminal, man?.address].filter(Boolean).join(',\n'),
    marks: j.marksn_number ?? '', description: j.description ?? '', pack: [j.pack_unit, uomName(j.pack_unit_uom_id)].filter(Boolean).join(' '), pack_mode: uomName(j.pack_unit_uom_id),
    total_pack: j.pack_unit ?? 0, gross: j.gross_weight_unit ?? '', gross_uom: uomName(j.gross_weight_unit_uom_id) || 'KGS', net: j.net_weight_unit ?? '', net_uom: uomName(j.net_weight_unit_uom_id) || 'KGS',
    volume: j.volume_unit ?? '', volume_uom: uomName(j.volume_unit_uom_id) || 'CBM',
    containers: j.container_ids.map((x: any) => ({ no_seal: [x.container_number, x.seal_number].filter(Boolean).join(' / ') })),
    container_info: j.container_ids.map((x: any) => `${x.container_number ?? ''}${x.container_type_id ? ` (${nm(x.container_type_id)})` : ''}`).join(', '),
    bl_terms: await terms(c, id, /bill of lading/i), notice_terms: await terms(c, id, /arrival/i),
    do_notes: (await terms(c, id, /delivery order/i)) || 'Note :\n- This Delivery Order is valid only with the original Bill of Lading surrendered or released by the carrier.\n- Delivery is subject to payment of all charges and customs clearance.\n- Containers must be returned empty to the nominated depot within free days; detention applies thereafter.',
  };
}

const BL: Layout = { title: 'Bill of Lading', bands: [
  { h: 2.6, items: [T(12.6, 0.6, 7.2, 1.6, '{company.address}', { align: 'right' }), T(0, 1.8, 7.2, 0.6, '{watermark} UNLESS CONSIGNED "TO ORDER"', B), I(0.23, 0.2, 5, 1.4),
    T(12.6, 0.2, 7.2, 0.4, '{company.name}', { b: true, size: 12, align: 'right' }), T(7.4, 0.2, 3.8, 0.6, 'BILL OF LADING', { b: true, size: 12 })] },
  { h: 2.6, items: [P(0, 0, 10, 2.6, [T(0, 0, 5, 0.5, 'Bill Of Lading No.', { b: true, border: 'right' }), T(0, 0.5, 5, 0.5, '{hbl}', { border: 'right,bottom' }), T(5, 0, 5, 0.5, 'Country of Origin', { b: true }),
      T(5, 0.5, 5, 0.5, '{origin}', { border: 'bottom' }), T(0, 1, 5, 0.5, 'F/Agent Name & Ref.', B), T(5, 1, 5, 0.5, "Shipper's Ref.", { b: true, border: 'left' }), T(5, 1.5, 5, 1.1, '', { border: 'left' })]),
    T(0, 0, 10, 2.6, '', { border: 'all' }), T(10, 0, 10, 2.6, '', { border: 'top,right,bottom' }),
    T(10.1, 0, 9.7, 0.5, 'Consignee (if "To Order" so indicate)', B), T(10.1, 0.5, 9.7, 2.1, '{consignee}')] },
  { h: 2.6, items: [T(0, 0, 10, 2.6, '', { border: 'left,right,bottom' }), T(10, 0, 10, 2.6, '', { border: 'right,bottom' }),
    T(0.1, 0, 9.7, 0.5, 'Shipper', B), T(0.1, 0.5, 9.7, 2.1, '{shipper}'), T(10.1, 0, 9.7, 0.5, 'Agent', B), T(10.1, 0.5, 9.7, 2.1, '{agent}')] },
  { h: 2.6, items: [T(0, 0, 10, 2.6, '', { border: 'left,right,bottom' }), T(10, 0, 10, 2.6, '', { border: 'right,bottom' }),
    T(0.1, 0, 9.7, 0.5, 'Notify1 (No claim shall attach for the failure to notify)', B), T(0.1, 0.5, 9.7, 2.1, '{notify1}'), T(10.1, 0, 9.7, 0.5, 'Notify2', B), T(10.1, 0.5, 9.7, 2.1, '{notify2}')] },
  { h: 1, items: [T(0, 0, 20, 1, '', { border: 'left,right,bottom' }), T(0, 0, 5, 0.5, 'Full Address of Place of Receipt', B), T(5, 0, 5, 0.5, 'Port of Loading', { b: true, border: 'left' }),
    T(10, 0, 5, 0.5, 'Port of Transhipment', { b: true, border: 'left' }), T(15, 0, 5, 0.5, 'Transhipment Vessel', { b: true, border: 'left' }),
    T(0, 0.5, 5, 0.5, '{place_of_receipt}'), T(5, 0.5, 5, 0.5, '{pol_full}', { border: 'left' }), T(10, 0.5, 5, 0.5, '{transhipment_port}', { border: 'left' }), T(15, 0.5, 5, 0.5, '{transhipment_vessel}', { border: 'left' })] },
  { h: 1, items: [T(0, 0, 20, 1, '', { border: 'left,right,bottom' }), T(0, 0, 5, 0.5, 'Vessel', B), T(5, 0, 5, 0.5, 'Port of Discharge', { b: true, border: 'left' }),
    T(10, 0, 5, 0.5, 'Full address of Place of Delivery', { b: true, border: 'left' }), T(15, 0, 5, 0.5, 'No. of original bills of Lading', { b: true, border: 'left' }),
    T(0, 0.5, 5, 0.5, '{vessel} / {voyage}'), T(5, 0.5, 5, 0.5, '{pod_full}', { border: 'left' }), T(10, 0.5, 5, 0.5, '{place_of_delivery}', { border: 'left' }), T(15, 0.5, 5, 0.5, '{no_of_origin_copy}', { border: 'left' })] },
  { h: 1, items: [T(0, 0, 3.8, 1, 'Container No.\nSeal No.', { b: true, border: 'left,bottom' }), T(3.8, 0, 2.9, 1, 'Marks & Numbers', { b: true, border: 'left,bottom' }),
    T(6.7, 0, 7.9, 1, 'SAID TO CONTAIN\nNumber and kind of packages and description of goods.', { b: true, align: 'center', border: 'left,bottom' }),
    T(14.6, 0, 2.4, 1, 'Gross\nWeight', { b: true, align: 'center', border: 'left,bottom' }), T(17, 0, 3, 1, 'Measurement', { b: true, border: 'left,right,bottom' })] },
  { h: 9, items: [T(0, 0, 20, 9, '', { border: 'left,right' }), P(0, 0.2, 3.8, 8.6, [T(0, 0, 3.8, 0.4, '{row.no_seal}')], { ds: 'containers', rowH: 0.4 }), T(3.8, 0.2, 2.9, 8.6, '{marks}'),
    T(6.7, 0.2, 7.9, 8.6, '{description}'), T(14.6, 0.2, 2.4, 8.6, 'Gross WT in {gross_uom}\n{gross}\n\nNet WT in {net_uom}\n{net}', { align: 'right' }),
    T(17, 0.2, 3, 8.6, 'CBM : {volume} {volume_uom}', { align: 'right' }), L(3.8, 0, 9), L(6.7, 0, 9), L(14.6, 0, 9), L(17, 0, 9)] },
  { h: 0.5, items: [T(0, 0, 20, 0.5, '', { border: 'all' }), T(6.7, 0, 7.9, 0.5, 'Total No of Pkgs: {total_pack}', { b: true, border: 'left,right' })] },
  { h: 8.3, items: [T(0, 0, 10, 6.2, 'Freight: {payment_terms}', { b: true, border: 'left,bottom' }), T(10, 0, 10, 0.8, 'Excess Value Decleration :', { b: true, border: 'left,right,bottom' }),
    T(10, 0.8, 10, 4.4, '{bl_terms}', { border: 'left,right', size: 6.5 }), T(10, 5.2, 3.4, 0.6, 'Place and date of issue', { b: true, border: 'left,bottom,top' }),
    T(13.4, 5.2, 6.6, 0.6, '{issue_place} {issue_date}', { border: 'right,bottom,top' }), T(10, 5.8, 10, 0.9, 'Signed on behalf of the carrier :', { b: true, border: 'left,right' }),
    T(0, 6.2, 10, 2.1, '', { border: 'left,bottom' }), T(10, 6.7, 10, 0.7, 'FOR :', { b: true, border: 'left,right' }), T(10, 7.4, 2.2, 0.9, 'As Agents for', { b: true, border: 'left,bottom' }),
    T(12.2, 7.4, 7.8, 0.9, '{company.name}', { border: 'right,bottom' })] },
] };

const ARRIVAL: Layout = { title: 'Arrival Notice', bands: [
  { h: 3.1, items: [T(5.4, 0.1, 9.2, 0.6, '{company.name}', { b: true, size: 14, align: 'center' }), T(5, 0.7, 10, 0.6, '{company.address}', { size: 9, align: 'center' }), I(0.2, 0.2, 4.2, 2.2),
    T(0.1, 2.5, 1.3, 0.5, 'Ref No :', B), T(1.4, 2.5, 4.3, 0.5, '{name}'), T(15.4, 2.5, 2, 0.5, 'Dated :', { b: true, align: 'right' }), T(17.5, 2.5, 2.5, 0.5, '{printed_date}')] },
  { h: 1.6, items: [T(0.1, 0.1, 7.4, 1.4, '{consignee}', B)] },
  { h: 2.3, items: [T(0, 1.3, 1.9, 0.5, 'Dear Sir,', B), T(7.9, 0.2, 4.2, 0.6, 'NOTICE OF ARRIVAL', { b: true, size: 10, align: 'center', border: 'all' }), T(0, 1.8, 20, 0.5, 'Please refers to following details.', B)] },
  { h: 1.5, items: [
    T(0, 0, 2, 0.5, 'Vessel', { b: true, border: 'top,right,bottom' }), T(2, 0, 4.7, 0.5, '{vessel}', { border: 'bottom' }), T(6.7, 0, 2, 0.5, 'Voyage', { b: true, border: 'all' }), T(8.7, 0, 4.6, 0.5, '{voyage}', { border: 'bottom' }),
    T(13.3, 0, 2.4, 0.5, 'Due Arrival', { b: true, border: 'all' }), T(15.7, 0, 4.3, 0.5, '{ata}', { border: 'bottom' }),
    T(0, 0.5, 2, 0.5, 'HBL No.', { b: true, border: 'right,bottom' }), T(2, 0.5, 4.7, 0.5, '{hbl}', { border: 'bottom' }), T(6.7, 0.5, 2, 0.5, 'Index No', { b: true, border: 'left,right,bottom' }),
    T(8.7, 0.5, 4.6, 0.5, '{index}', { border: 'bottom' }), T(13.3, 0.5, 2.4, 0.5, 'IGM No', { b: true, border: 'left,right,bottom' }), T(15.7, 0.5, 4.3, 0.5, '{igm}', { border: 'bottom' }),
    T(0, 1, 2, 0.5, 'From', { b: true, border: 'right,bottom' }), T(2, 1, 4.7, 0.5, '{pol}', { border: 'bottom' }), T(6.7, 1, 2, 0.5, 'Terminal', { b: true, border: 'left,right,bottom' }),
    T(8.7, 1, 4.6, 0.5, '{terminal}', { border: 'bottom' }), T(13.3, 1, 2.4, 0.5, 'D.O Validity Date', { b: true, border: 'left,right,bottom' }), T(15.7, 1, 4.3, 0.5, '{do_validity}', { border: 'bottom' })] },
  { h: 0.4, items: [] },
  { h: 0.6, items: [T(0, 0, 6.6, 0.6, 'Marks & Nos', { b: true, align: 'center', border: 'top,right,bottom' }), T(6.6, 0, 5.4, 0.6, 'No. of Pkgs.', { b: true, align: 'center', border: 'top,right,bottom' }),
    T(12, 0, 8, 0.6, 'Description', { b: true, align: 'center', border: 'top,bottom' })] },
  { h: 1, items: [T(0, 0, 6.6, 1, '{marks}', { align: 'center', border: 'right' }), T(6.6, 0, 5.4, 1, '{pack}', { align: 'center', border: 'right' }), T(12, 0, 8, 1, '{description}')] },
  { h: 1.2, items: [T(0, 0.5, 2, 0.5, 'Containers', B), T(2, 0.5, 0.2, 0.5, ':', B), T(2.2, 0.5, 17.6, 0.7, '{container_info}')] },
  { h: 9, items: [T(0.3, 0, 19.4, 9, '{notice_terms}')] },
  { h: 2.4, items: [T(13.4, 0.2, 3, 0.4, 'Your faithfully,', B), T(13.4, 0.6, 6.2, 0.6, '{company.name}'), T(13.4, 1.2, 6.2, 0.4, 'As Agents', B), T(13.4, 1.6, 6.2, 0.8, '{agent}')] },
] };

const DO: Layout = { title: 'Delivery Order', bands: [
  { h: 3, items: [T(5.4, 0.1, 9.2, 0.6, '{company.name}', { b: true, size: 14, align: 'center' }), T(5, 0.7, 10, 0.8, '{company.address}', { size: 9, align: 'center' }), I(0.2, 0.2, 4.2, 2.2),
    T(8.4, 1.7, 3, 0.6, 'Delivery Order', { b: true, size: 10, align: 'center', border: 'all' }), T(16, 0.1, 1.2, 0.4, 'Dated', B), T(17.2, 0.1, 0.2, 0.4, ':', B), T(17.4, 0.1, 2.6, 0.4, '{printed_date}'),
    T(0.2, 2.5, 1.2, 0.4, 'Ref No', B), T(1.4, 2.5, 0.2, 0.4, ':', B), T(1.6, 2.5, 4, 0.4, '{do_number}'), T(7.9, 2.5, 1, 0.4, 'Line', B), T(8.9, 2.5, 0.2, 0.4, ':', B), T(9.1, 2.5, 4, 0.4, '{shipping_line}'),
    T(16, 2.5, 1.2, 0.4, 'Validity', B), T(17.2, 2.5, 0.2, 0.4, ':', B), T(17.4, 2.5, 2.6, 0.4, '{do_validity}')] },
  { h: 2.8, items: [T(0.2, 0.2, 11.8, 1.2, '{terminal_full}', B), T(0.2, 1.6, 11.2, 0.4, 'Please deliver the under-mentioned cargo to: {clearing_agent}'),
    T(0.2, 2.2, 2.2, 0.4, 'On Account of :'), T(2.4, 2.2, 5.6, 0.4, '{consignee}')] },
  { h: 3.2, items: [
    ...([['Vessel', '{vessel}'], ['Index', '{index}'], ['From', '{origin}'], ['Net Wt', '{net}'], ['VIR No', '{vir}']] as const).flatMap(([l, v], i) => [T(0, 0.1 + i * 0.6, 2, 0.4, l, B), T(2, 0.1 + i * 0.6, 0.2, 0.4, ':', B), T(2.2, 0.1 + i * 0.6, 4.5, 0.4, v)]),
    ...([['Voyage', '{voyage}'], ['B/L No', '{hbl}'], ['IGM No', '{igm}'], ['Gross Wt', '{gross}'], ['Destuffing Date', '']] as const).flatMap(([l, v], i) => [T(6.8, 0.1 + i * 0.6, 2.2, 0.4, l, B), T(9, 0.1 + i * 0.6, 0.2, 0.4, ':', B), T(9.2, 0.1 + i * 0.6, 4.1, 0.4, v)]),
    ...([['Arrived', '{ata}'], ['B\\L Dated', '{bl_date}'], ['IGM Dated', '{igm_date}'], ['Unit of Meas', '{gross_uom}']] as const).flatMap(([l, v], i) => [T(13.4, 0.1 + i * 0.6, 2.2, 0.4, l, B), T(15.6, 0.1 + i * 0.6, 0.2, 0.4, ':', B), T(15.8, 0.1 + i * 0.6, 4.2, 0.4, v)]),
    L(6.7, 0, 3.2), L(13.3, 0, 3.2)] },
  { h: 0.5, items: [T(0, 0, 3.4, 0.5, 'Marks & Nos', { b: true, border: 'top,right,bottom' }), T(3.4, 0, 3.3, 0.5, 'No. of Pkgs.', { b: true, border: 'all' }),
    T(6.7, 0, 6.6, 0.5, 'Mode Of Packing', { b: true, border: 'all' }), T(13.3, 0, 6.7, 0.5, 'Description', { b: true, border: 'all' })] },
  { h: 1, items: [T(0, 0, 3.4, 1, '{marks}', { border: 'right' }), T(3.4, 0, 3.3, 1, '{total_pack}', { border: 'right' }), T(6.7, 0, 6.6, 1, '{pack_mode}', { border: 'right' }), T(13.3, 0, 6.7, 1, '{description}', { border: 'right' })] },
  { h: 0.4, items: [] },
  { h: 0.5, items: [T(0, 0, 20, 0.5, 'Container(s)', { b: true, border: 'all' })] },
  { h: 0.8, items: [T(0, 0, 20, 0.8, '{container_info}', { border: 'all' })] },
  { h: 6.2, items: [T(0, 0.2, 15.6, 2, '{do_notes}', B), T(14.8, 2.3, 5, 0.6, '{company.name}', B), T(9, 4.8, 5.2, 0.3, 'AS AGENTS', B), T(9, 5.2, 5.2, 0.6, '{shipping_line}')] },
] };

async function bookingCtx(c: Db, id: number, co: any) {
  const b = await readOne(c, 'nvocc.pre.booking', id);
  const parties = await all(c, `select upper(t.code) code, p.name from nvocc_job_partner jp join res_partner_type t on t.id = jp.partner_type_id join res_partner p on p.id = jp.partner_id where jp.pre_booking_id = $1`, [id]);
  const pn = (code: string) => parties.find((p) => p.code === code)?.name ?? '';
  const pol = await portWithCountry(c, b.port_of_loading_id?.[0]), pod = await portWithCountry(c, b.port_of_discharge_id?.[0]);
  const counts = b.pre_booking_container_line_ids.map((l: any) => `${l.count} x ${nm(l.container_type_id)}`);
  const commodity = [...new Set([...b.pre_booking_container_line_ids.map((l: any) => nm(l.commodity)), ...b.pre_booking_cargo_line_ids.map((l: any) => nm(l.commodity_id))].filter(Boolean))].join(', ');
  return {
    company: await companyCtx(c, co), name: b.name, cro: b.cro_no ?? '', date: d10(b.date), empty_depot: nm(b.empty_depot_id), pol_full: pol.full, pod_full: pod.full,
    vessel: nm(b.vessel_id), voyage: nm(b.voyage_id), due: d10(b.booking_expiry_date), commodity: [commodity, b.remarks].filter(Boolean).join(' '), egm: b.egm_number ?? '',
    containers: b.pre_booking_cargo_line_ids.map((l: any) => ({ no: [l.container_number, nm(l.container_type_id)].filter(Boolean).join(' - ') })),
    container_list: b.pre_booking_cargo_line_ids.map((l: any) => l.container_number).filter(Boolean).join(', '), container_count: counts.join(', '),
    shipper: pn('SHIPPER') || nm(b.client_id), clearing_agent: pn('CLEARING_AGENT'), transporter: pn('TRANSPORTER'), client: nm(b.client_id),
    special_note: strip(b.note) || '1) Gross weight of cargo must not exceed the weight limit on the container\'s CSC plate.\n2) Containers must be returned to the port with cargo within the free period stated below.',
  };
}
const CRO: Layout = { title: 'CRO', bands: [
  { h: 3, items: [T(5.4, 0.1, 9.2, 0.6, '{company.name}', { b: true, size: 14, align: 'center' }), T(5.2, 0.7, 9.8, 0.6, '{company.address}', { size: 9, align: 'center' }),
    T(8.6, 1.5, 2.6, 0.6, 'CY LETTER', { b: true, size: 10, align: 'center', border: 'all' }), T(0.2, 2.3, 2, 0.4, 'Booking No. :', B), T(2.2, 2.3, 5.8, 0.4, '{name}'),
    T(16.2, 2.3, 1.1, 0.4, 'Dated:', B), T(17.3, 2.3, 2.4, 0.4, '{date}'), T(16.2, 0.1, 3.6, 0.4, 'CRO {cro}', B), I(0.2, 0, 4.2, 2.2)] },
  { h: 7.3, items: [T(0.2, 0, 3.4, 0.6, 'The Deputy Manager,'), T(0.2, 0.6, 9.8, 0.6, '{pol_full}'), T(0.2, 1.4, 1.7, 0.6, 'Empty From', B), T(1.9, 1.4, 9.8, 0.6, '{empty_depot}', { border: 'bottom' }),
    T(0.2, 2.4, 1.6, 0.6, 'Dear Sir,'), T(0.2, 3, 1.6, 0.6, 'Subject :'),
    T(0.2, 3.6, 1.6, 0.6, 'C.V.'), T(1.8, 3.6, 0.2, 0.6, ':', B), T(2, 3.6, 8.5, 0.6, '{vessel}'), T(10.9, 3.6, 1.4, 0.6, 'VOY'), T(12.3, 3.6, 0.2, 0.6, ':', B), T(12.5, 3.6, 7.2, 0.6, '{voyage}'),
    T(0.2, 4.2, 1.6, 0.6, 'DUE'), T(1.8, 4.2, 0.2, 0.6, ':', B), T(2, 4.2, 8.5, 0.6, '{due}'), T(10.9, 4.2, 1.4, 0.6, 'POD'), T(12.3, 4.2, 0.2, 0.6, ':', B), T(12.5, 4.2, 7.2, 0.6, '{pod_full}'),
    T(0.2, 4.8, 1.6, 0.6, 'Commodity'), T(1.8, 4.8, 0.2, 0.6, ':', B), T(2, 4.8, 8.5, 0.6, '{commodity}'), T(10.9, 4.8, 1.4, 0.6, 'EGM No.'), T(12.3, 4.8, 0.2, 0.6, ':', B), T(12.5, 4.8, 7.2, 0.6, '{egm}'),
    T(0.2, 5.7, 19.4, 1.2, 'Kindly refer to our Guarantee dated ____________________ for the removal of the following export container(s) out of the port area for stuffing cargo.')] },
  { h: 0.5, items: [T(0, 0, 9.9, 0.5, 'Container No.', { b: true, border: 'top,right,bottom' }), T(9.9, 0, 10.1, 0.5, 'Container Count', { b: true, border: 'top,left,bottom' })] },
  { h: 0.8, items: [T(0, 0, 9.9, 0.8, '{container_list}', { border: 'right' }), T(9.9, 0, 10.1, 0.8, '{container_count}')] },
  { h: 0.5, items: [T(0, 0, 9.9, 0.5, 'Shipper', { b: true, border: 'top,right,bottom' }), T(9.9, 0, 10.1, 0.5, 'Clearing Agent', { b: true, border: 'top,left,bottom' })] },
  { h: 0.6, items: [T(0, 0, 9.9, 0.6, '{shipper}', { border: 'right' }), T(9.9, 0, 10.1, 0.6, '{clearing_agent}')] },
  { h: 0.5, items: [T(0, 0, 20, 0.5, 'Transporter', { b: true, border: 'top,bottom' })] },
  { h: 0.6, items: [T(0, 0, 20, 0.6, '{transporter}')] },
  { h: 1.1, items: [T(0.2, 0.1, 19, 0.8, 'We appreciate if you would kindly grant them permission for the same.')] },
  { h: 5.4, items: [T(0.2, 0, 17.6, 0.6, 'Special Note:', B), T(0.2, 0.6, 19.4, 4.8, '{special_note}')] },
  { h: 3.8, items: [T(0.2, 0.7, 3.2, 0.5, 'Thanking you,'), T(0.2, 1.2, 3.2, 0.5, 'Yours faithfully,'), T(0.2, 1.7, 0.8, 0.5, 'For :'), T(1, 1.7, 11, 0.5, '{client}'),
    T(0.2, 2.2, 1.6, 0.6, 'As Agent :', B), T(1.8, 2.2, 10.2, 0.6, '{company.name}'), T(14.2, 0.3, 5.6, 0.6, 'IMPORTANT NOTICE', { b: true, size: 9, align: 'center', border: 'all' }),
    T(14.2, 1, 5.6, 2.6, 'Please ensure that the above-noted containers return with cargo within the allowed free days from delivery of the empty, failing which detention will be charged.')] },
] };

async function invoiceCtx(c: Db, id: number, co: any) {
  const m = await readOne(c, 'account.move', id);
  const job = m.nvocc_service_job_id ? await readOne(c, 'nvocc.service.job', m.nvocc_service_job_id[0]) : null;
  const jp = job ? await all(c, `select upper(t.code) code, p.name from nvocc_job_partner jp join res_partner_type t on t.id = jp.partner_type_id join res_partner p on p.id = jp.partner_id where jp.nvocc_service_job_id = $1`, [job.id]) : [];
  const pn = (code: string) => jp.find((p) => p.code === code)?.name ?? '';
  const cur = nm(m.currency_id);
  const lines = await Promise.all(m.invoice_line_ids.map(async (l: any, i: number) => {
    const gross = Number(l.quantity) * Number(l.price_unit), disc = gross * Number(l.discount ?? 0) / 100;
    return { n: i + 1, name: l.name, qty: l.quantity, rate: money(l.price_unit), cur, amount: money(gross), ex: m.currency_exchange_rate ?? 1, disc: money(disc), tax: money(Number(l.price_total) - Number(l.price_subtotal)), total: money(l.price_total) };
  }));
  const discount = m.invoice_line_ids.reduce((s: number, l: any) => s + Number(l.quantity) * Number(l.price_unit) * Number(l.discount ?? 0) / 100, 0);
  const bank = await one(c, `select b.acc_number, b.acc_holder_name, bk.name bank, bk.bic, bk.iban_number, bk.street, bk.city, cur.name currency from account_journal j
    join res_partner_bank b on b.id = j.bank_account_id left join res_bank bk on bk.id = b.bank_id left join res_currency cur on cur.id = b.currency_id where j.type = 'bank' and j.bank_account_id is not null order by j.sequence, j.id limit 1`);
  const p = await partner(c, m.partner_id?.[0]);
  return {
    company: await companyCtx(c, co), title: m.move_type === 'out_refund' ? 'Credit Note' : m.move_type === 'in_invoice' ? 'Vendor Bill' : 'Job Invoice',
    partner: [p?.name, addr(p)].filter(Boolean).join(', '), shipper_consignee: [pn('SHIPPER'), pn('CONSIGNEE')].filter(Boolean).join(' / ') || nm(job?.customer_id),
    name: m.name ?? 'Draft', date: d10(m.invoice_date ?? m.date), ref: m.label || m.ref || '', sales_rep: nm(job?.user_id) || nm(m.invoice_user_id),
    mbl: job?.mbl_number ?? '', hbl: job?.hbl_number ?? '', job: job?.name ?? '', job_date: d10(job?.shipment_date), vessel_voyage: [nm(job?.vessel_id), nm(job?.voyage_id)].filter(Boolean).join(' / '),
    sailing: d10(job?.sailing_date ?? job?.etd_time), pol: nm(job?.origin_port_un_location_id), pod: nm(job?.destination_port_un_location_id), shipping_line: nm(job?.shipping_line_id), currency: cur,
    containers: (job?.container_ids ?? []).map((x: any) => x.container_number).filter(Boolean).join(', '),
    cntr_summary: Object.entries((job?.container_ids ?? []).reduce((a: any, x: any) => { const k = nm(x.container_type_id) || '?'; a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([k, v]) => `${v} x ${k}`).join(', '),
    volume: job ? `${job.volume_unit ?? ''} ${nm(job.volume_unit_uom_id)}`.trim() : '', weight: job ? `${job.gross_weight_unit ?? ''} ${nm(job.gross_weight_unit_uom_id)}`.trim() : '',
    lines, total: `${cur} ${money(m.amount_untaxed)}`, tax: `${cur} ${money(m.amount_tax)}`, discount: `${cur} ${money(discount)}`, credit: `${cur} ${money(0)}`, round: `${cur} 0.00`,
    net: `${cur} ${money(m.amount_total)}`, words: amountInWords(Number(m.amount_total), cur), note: strip(m.narration),
    bank: { title: bank?.acc_holder_name ?? co?.name ?? '', name: bank?.bank ?? '', iban: bank?.iban_number ?? '', acc: bank?.acc_number ?? '', branch: [bank?.street, bank?.city].filter(Boolean).join(', '), swift: bank?.bic ?? '', currency: bank?.currency ?? '' },
  };
}
const row = (y: number, a: string, av: string, b: string, bv: string, wide = false): Item[] => wide
  ? [T(0, y, 2.6, 0.5, a, { b: true, border: 'all' }), T(2.6, y, 17.4, 0.5, av, { border: 'top,right,bottom' })]
  : [T(0, y, 2.6, 0.5, a, { b: true, border: 'all' }), T(2.6, y, 7.4, 0.5, av, { border: 'top,right,bottom' }), T(10, y, 3, 0.5, b, { b: true, border: 'top,right,bottom' }), T(13, y, 7, 0.5, bv, { border: 'top,right,bottom' })];
const COLS: [number, number, string, string, ('left' | 'center' | 'right')?][] = [[0, 1, 'S No.', '{row.n}'], [1, 3.2, 'Charges', '{row.name}'], [4.2, 1.1, 'Qty', '{row.qty}', 'center'], [5.3, 1.7, 'Rate', '{row.rate}', 'right'],
  [7, 2.6, 'Charge Currency', '{row.cur}', 'center'], [9.6, 1.9, 'Amount', '{row.amount}', 'right'], [11.5, 2, 'Ex. Rate', '{row.ex}', 'right'], [13.5, 1.85, 'Discount', '{row.disc}', 'right'],
  [15.35, 2.07, 'Tax', '{row.tax}', 'right'], [17.42, 2.58, 'Total Amount', '{row.total}', 'right']];
const INVOICE: Layout = { title: 'Invoice', bands: [
  { h: 2.9, items: [T(12, 0.3, 7.8, 0.6, '{company.name}', { b: true, size: 12, align: 'right' }), T(12, 1.1, 7.8, 0.8, '{company.address}', { size: 9, align: 'right' }), I(0.2, 0.2, 6.4, 2.2)] },
  { h: 1.3, items: [T(8.1, 0.1, 4, 0.7, '{title}', { b: true, size: 12, align: 'center', border: 'all' })] },
  { h: 4.5, items: [...row(0, 'INVOICE TO', '{partner}', 'Shipper / Consignee', '{shipper_consignee}'), ...row(0.5, 'Invoice No.', '{name}', 'Invoice Date', '{date}'),
    ...row(1, 'Reference No.', '{ref}', 'Sales Representative', '{sales_rep}'), ...row(1.5, 'MBL No.', '{mbl}', 'HBL No.', '{hbl}'), ...row(2, 'Job No.', '{job}', 'Job Date', '{job_date}'),
    ...row(2.5, 'Vessel / Voyage', '{vessel_voyage}', 'Sailing Date', '{sailing}'), ...row(3, 'Port of Loading', '{pol}', 'Port of Discharge', '{pod}'),
    ...row(3.5, 'Destination Port', '{pod}', 'Shipping Line', '{shipping_line}'), ...row(4, 'Invoice Currency', '{currency}', '', '', true)] },
  { h: 0.6, items: [] },
  { h: 1.1, items: [T(0, 0, 2.4, 0.5, 'Container #', { b: true, border: 'all' }), T(2.4, 0, 7.6, 0.5, '{containers}', { border: 'top,right,bottom' }), T(10, 0, 3, 0.5, 'CNTRN', { b: true, border: 'top,right,bottom' }),
    T(13, 0, 7, 0.5, '{cntr_summary}', { border: 'top,right,bottom' }), T(0, 0.5, 2.4, 0.5, 'Volume', { b: true, border: 'left,right,bottom' }), T(2.4, 0.5, 7.6, 0.5, '{volume}', { border: 'right,bottom' }),
    T(10, 0.5, 3, 0.5, 'Weight', { b: true, border: 'right,bottom' }), T(13, 0.5, 7, 0.5, '{weight}', { border: 'right,bottom' })] },
  { h: 0.6, items: [] },
  { h: 0.7, items: COLS.map(([x, w, l]) => T(x, 0, w, 0.7, l, { b: true, align: 'center', border: 'all' })) },
  { h: 0.5, ds: 'lines', items: COLS.map(([x, w, , v, a]) => T(x, 0, w, 0.5, v, { align: a ?? 'left', border: x === 0 ? 'left,right,bottom' : 'right,bottom' })) },
  { h: 4, items: [...([['Invoice Total', '{total}'], ['Tax Amount', '{tax}'], ['Total Discount', '{discount}'], ['Credit Amount', '{credit}'], ['Round Off', '{round}'], ['Net Amount', '{net}']] as const)
    .flatMap(([l, v], i) => [T(13.3, 0.1 + i * 0.62, 2.7, 0.5, l, B), T(16, 0.1 + i * 0.62, 4, 0.5, v, { align: 'right' })])] },
  { h: 1.2, items: [T(0, 0, 10, 0.4, 'Note', { b: true, border: 'right' }), T(10, 0, 10, 0.4, 'In-Words', { b: true, border: 'left' }), T(0, 0.4, 10, 0.8, '{note}', { border: 'right' }), T(10, 0.4, 10, 0.8, '{words}', { border: 'left' })] },
  { h: 5.6, items: [T(0.2, 1.34, 10, 0.5, 'Bank Details', { b: true, size: 10 }),
    ...([['TITLE', '{bank.title}'], ['BANK NAME', '{bank.name}'], ['IBAN', '{bank.iban}'], ['ACCOUNT NO.', '{bank.acc}'], ['BRANCH NAME', '{bank.branch}'], ['SWIFT CODE', '{bank.swift}'], ['CURRENCY', '{bank.currency}']] as const)
      .flatMap(([l, v], i) => [T(0.2, 1.84 + i * 0.5, 3, 0.5, l, { b: true, border: 'all' }), T(3.2, 1.84 + i * 0.5, 7, 0.5, v, { border: 'top,right,bottom' })])] },
] };

const html = (layout: Layout, ctxFn: (c: Db, id: number, co: any) => Promise<any>) => async (c: Db, id: number, co: any) => ({ type: 'text/html', body: renderLayout(layout, await ctxFn(c, id, co)) });
registerPrints({
  hbl: html(BL, jobCtx), arrival_notice: html(ARRIVAL, jobCtx), delivery_order: html(DO, jobCtx), cro: html(CRO, bookingCtx), invoice: html(INVOICE, invoiceCtx),
});
export const LAYOUTS = { BL, ARRIVAL, DO, CRO, INVOICE };
