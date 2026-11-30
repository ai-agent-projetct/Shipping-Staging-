/** Actions behind the section buttons seen in the source app's screens, plus partner codes and Discuss seed data. */
import { hook, hooks, write, log } from '../orm.ts';
import { registerPrints } from '../prints.ts';
import type { Db } from '../db.ts';
import { models } from '../meta.ts';
import { get, one, all, UserError } from './util.ts';

// ---------------- partner code: initials + per-prefix counter, e.g. "Sea Trade" → ST-15 ----------------
async function partnerCode(c: Db, name: string) {
  const prefix = String(name).split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 4).map((w) => w[0].toUpperCase()).join('') || 'P';
  const n = (await one(c, `select coalesce(max(nullif(substring(customer_code from '-(\\d+)$'), '')::int), 0) + 1 n from res_partner where customer_code like $1`, [`${prefix}-%`]))!.n;
  return `${prefix}-${n}`;
}
hook('res.partner', {
  async defaults(c, v) { if (!v.customer_code && v.name) v.customer_code = await partnerCode(c, v.name); },
});

// ---------------- container upload (booking container details / job container lines) ----------------
const TEMPLATE_COLS = ['container_number', 'container_type', 'seal_number', 'commodity', 'pack_type', 'packages', 'gross_weight', 'volume', 'temperature', 'ventilation', 'goods_description'];
registerPrints({
  async __container_template() { return { type: 'text/csv; charset=utf-8', body: '﻿' + TEMPLATE_COLS.join(',') + '\r\n', filename: 'container_upload_template.csv' }; },
});

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let cur: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; continue; }
    if (ch === '"') quoted = true;
    else if (ch === ',') { cur.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; cur.push(cell); rows.push(cur); cur = []; cell = ''; }
    else cell += ch;
  }
  if (cell || cur.length) { cur.push(cell); rows.push(cur); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  if (!head) return [];
  const keys = head.map((h) => h.replace(/^﻿/, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
const byCodeOrName = async (c: Db, table: string, v: string, col = 'name') =>
  v ? (await one(c, `select id from ${table} where upper(code) = upper($1) or upper(${col}) = upper($1) order by id limit 1`, [v]))?.id ?? null : null;

async function containerRows(c: Db, csv: string) {
  const rows = parseCsv(String(csv ?? ''));
  if (!rows.length) throw new UserError('The file has no container rows (first line must be the column header)');
  const out = [];
  for (const [i, r] of rows.entries()) {
    const number = (r.container_number || r.container || '').toUpperCase();
    const reg = number ? await one(c, `select id, container_type_id from container_registry where upper(name) = $1`, [number]) : null;
    const typeId = (await byCodeOrName(c, 'freight_container_type', r.container_type || r.size_type)) ?? reg?.container_type_id ?? null;
    if (!typeId) throw new UserError(`Row ${i + 2}: unknown container type "${r.container_type ?? ''}"`);
    out.push({ number, registry: reg?.id ?? null, typeId, seal: r.seal_number || null, commodity: await byCodeOrName(c, 'freight_commodity', r.commodity),
      packType: r.pack_type ? (await one(c, `select id from uom_uom where upper(name) = upper($1) limit 1`, [r.pack_type]))?.id ?? null : null,
      packages: Number(r.packages) || null, weight: Number(r.gross_weight) || null, volume: Number(r.volume) || null,
      temp: r.temperature === '' || r.temperature === undefined ? null : Number(r.temperature), vent: r.ventilation || null, desc: r.goods_description || null });
  }
  return out;
}

// ---------------- booking ----------------
async function fetchTariff(c: Db, id: number, kind: 'buy_tariff' | 'sell_tariff', ctx: any) {
  const b = await get(c, 'nvocc.pre.booking', id);
  const tariffs = await all(c, `select t.* from charges_tariff t where t.state = 'approved' and t.tariff_type = $1 and t.transport_mode_id is not distinct from coalesce($2, t.transport_mode_id)
    and (t.operation_id is null or t.operation_id = $3) and (t.shipping_line_id is null or t.shipping_line_id = $4)
    and (t.valid_from is null or t.valid_from <= coalesce($5, current_date)) and (t.valid_to is null or t.valid_to >= coalesce($5, current_date))
    and (not exists (select 1 from rel_charges_tariff_cargo_type_ids r where r.a = t.id) or exists (select 1 from rel_charges_tariff_cargo_type_ids r where r.a = t.id and r.b = $6))
    order by t.shipping_line_id nulls last, t.id desc`, [kind, b.transport_mode_id, b.shipment_type_id, b.carrier_id, b.date, b.cargo_type_id]);
  if (!tariffs.length) throw new UserError(`No approved ${kind === 'buy_tariff' ? 'buy' : 'sell'} tariff matches this booking`);
  const summary = await all(c, `select container_type_id, coalesce(count, 1) n from nvocc_pre_booking_container_lines where pre_booking_id = $1`, [id]);
  const lines = await all(c, `select * from nvocc_pre_booking_line where pre_booking_id = $1`, [id]);
  let added = 0, updated = 0;
  for (const t of tariffs) {
    for (const tl of await all(c, `select tl.*, (select array_agg(b) from rel_charges_tariff_line_container_type_ids where a = tl.id) types,
        (select name from product_product where id = tl.charge_id) charge_name, (select name from freight_measurement_basis where id = tl.measurement_basis_id) basis
        from charges_tariff_line tl where tl.charge_tariff_id = $1 order by tl.id`, [t.id])) {
      const perContainer = /cont|teu|unit/i.test(tl.basis ?? '') || (tl.types?.length ?? 0) > 0;
      const targets = perContainer ? summary.filter((s) => !tl.types?.length || tl.types.includes(s.container_type_id)) : [{ container_type_id: null, n: 1 }];
      for (const s of targets) {
        const ex = lines.find((l) => l.product_id === tl.charge_id && (l.container_type_id ?? null) === (s.container_type_id ?? null));
        const vals: any = kind === 'buy_tariff'
          ? { cost_amount_rate: tl.shipment_rate ?? 0, cost_currency_id: t.currency_id, creditor_partner_id: t.client_id ?? ex?.creditor_partner_id ?? null }
          : { sell_amount_rate: tl.shipment_rate ?? 0, sell_currency_id: t.currency_id, debtor_partner_id: ex?.debtor_partner_id ?? b.client_id };
        if (ex) { await write(c, 'nvocc.pre.booking.line', ex.id, vals, ctx); updated++; continue; }
        const other = kind === 'buy_tariff' ? { sell_currency_id: t.currency_id, sell_amount_rate: 0 } : { cost_currency_id: t.currency_id, cost_amount_rate: 0 };
        await write(c, 'nvocc.pre.booking.line', null, { pre_booking_id: id, product_id: tl.charge_id, service_name: tl.charge_name ?? 'Charge', measurement_basis_id: tl.measurement_basis_id,
          container_type_id: s.container_type_id, quantity: s.n, tariff_type: kind, ...other, ...vals }, ctx);
        added++;
      }
    }
  }
  if (!added && !updated) throw new UserError('The matching tariff has no charge lines');
  await write(c, 'nvocc.pre.booking', id, {}, ctx); // recompute totals
  await log(c, 'nvocc.pre.booking', id, `${kind === 'buy_tariff' ? 'Buy' : 'Sell'} tariff fetched: ${added} added, ${updated} updated`, ctx);
  return { added, updated };
}

hook('nvocc.pre.booking', {
  actions: {
    async action_upload_containers(c, id, ctx, p) {
      const rows = await containerRows(c, p?.csv);
      for (const r of rows) {
        await c.query(`insert into nvocc_pre_booking_cargo_lines (pre_booking_id, container_registry_id, container_number, container_type_id, seal_number, commodity_id, pack_type_id, quantity,
          weight, volume, container_temperature, vent, notes, create_uid, write_uid) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`,
          [id, r.registry, r.number || null, r.typeId, r.seal, r.commodity, r.packType, r.packages, r.weight, r.volume, r.temp, r.vent, r.desc, ctx.uid]);
      }
      await write(c, 'nvocc.pre.booking', id, {}, ctx);
      await log(c, 'nvocc.pre.booking', id, `${rows.length} container(s) uploaded`, ctx);
      return { count: rows.length };
    },
    async action_update_commodity(c, id, ctx, p) {
      if (!p?.commodity_id) throw new UserError('Choose a commodity');
      const r = await c.query(`update nvocc_pre_booking_cargo_lines set commodity_id = $1 where pre_booking_id = $2`, [Number(p.commodity_id), id]);
      await c.query(`update nvocc_pre_booking_container_lines set commodity = $1 where pre_booking_id = $2`, [Number(p.commodity_id), id]);
      return { count: r.rowCount };
    },
    async action_fetch_buy_tariff(c, id, ctx) { return fetchTariff(c, id, 'buy_tariff', ctx); },
    async action_fetch_sell_tariff(c, id, ctx) { return fetchTariff(c, id, 'sell_tariff', ctx); },
    async action_detach_charges(c, id, ctx) {
      const b = await get(c, 'nvocc.pre.booking', id);
      if (['accept', 'cancel', 'expire', 'reject'].includes(b.state)) throw new UserError('Charges cannot be removed in this status');
      const r = await c.query(`delete from nvocc_pre_booking_line where pre_booking_id = $1`, [id]);
      await write(c, 'nvocc.pre.booking', id, {}, ctx);
      await log(c, 'nvocc.pre.booking', id, `${r.rowCount} charge line(s) detached`, ctx);
      return { count: r.rowCount };
    },
  },
});

// ---------------- service job ----------------
hook('nvocc.service.job', {
  actions: {
    async action_upload_containers(c, id, ctx, p) {
      const rows = await containerRows(c, p?.csv);
      for (const r of rows) {
        await write(c, 'nvocc.shipment.container', null, { nvocc_service_job_id: id, container_registry_id: r.registry, container_number: r.number || null, container_type_id: r.typeId,
          seal_number: r.seal, quantity: r.packages, weight_unit: r.weight, volume_unit: r.volume, container_temperature: r.temp, vent: r.vent, soc: 'N',
          package_group_ids: r.commodity || r.packType ? [{ commodity_id: r.commodity, package_type_id: r.packType, quantity: r.packages, weight_unit: r.weight, volume_unit: r.volume, description: r.desc }] : [] }, ctx);
      }
      await write(c, 'nvocc.service.job', id, {}, ctx);
      await log(c, 'nvocc.service.job', id, `${rows.length} container(s) uploaded`, ctx);
      return { count: rows.length };
    },
    async action_update_commodity(c, id, ctx, p) {
      if (!p?.commodity_id) throw new UserError('Choose a commodity');
      const r = await c.query(`update nvocc_shipment_package set commodity_id = $1 where nvocc_shipment_container_id in (select id from nvocc_shipment_container where nvocc_service_job_id = $2)`, [Number(p.commodity_id), id]);
      return { count: r.rowCount };
    },
    async action_delete_packages(c, id, ctx) {
      const r = await c.query(`delete from nvocc_shipment_package where nvocc_shipment_container_id in (select id from nvocc_shipment_container where nvocc_service_job_id = $1)`, [id]);
      await log(c, 'nvocc.service.job', id, `${r.rowCount} package group(s) deleted`, ctx);
      return { count: r.rowCount };
    },
    /** One maintenance request per container of the job that has a registry entry and no open request. */
    async action_send_repair(c, id, ctx) {
      const job = await get(c, 'nvocc.service.job', id);
      const conts = await all(c, `select sc.container_registry_id rid, coalesce(sc.container_number, cr.name) num from nvocc_shipment_container sc join container_registry cr on cr.id = sc.container_registry_id
        where sc.nvocc_service_job_id = $1 and not exists (select 1 from maintenance_request m where m.container_id = sc.container_registry_id and m.job_id = $1 and m.state <> 'done')`, [id]);
      if (!conts.length) throw new UserError('No registered containers without an open maintenance request');
      const team = (await one(c, `select id from maintenance_team order by id limit 1`))?.id ?? null;
      const type = (await one(c, `select id from maintenance_request_type order by id limit 1`))?.id ?? null;
      const ids = [];
      for (const k of conts) ids.push(await write(c, 'maintenance.request', null, { name: `${k.num} - ${job.name}`, container_id: k.rid, job_id: id, team_id: team, request_type_id: type, request_user_id: ctx.uid }, ctx));
      await log(c, 'nvocc.service.job', id, `${ids.length} maintenance request(s) sent for repair`, ctx);
      return { count: ids.length };
    },
  },
});

// ---------------- maintenance request default team ----------------
hook('maintenance.request', {
  async defaultGet(c, ctx) { return { request_user_id: ctx.uid, team_id: (await one(c, `select id from maintenance_team order by id limit 1`))?.id ?? null, request_date: new Date().toLocaleDateString('sv') }; },
});

// ---------------- seed data for Discuss / Apps / currency display ----------------
export async function ensureScreensData(c: Db) {
  if (!(await one(c, `select 1 from res_company limit 1`))) return;
  if (!(await one(c, `select 1 from discuss_channel where name = 'general'`))) {
    await c.query(`insert into discuss_channel (name, description, channel_type) values ('general', 'General announcements for all employees.', 'channel')`);
  }
  await c.query(`update res_currency set symbol = 'Rs.', position = 'after' where name = 'PKR' and symbol = 'PKR'`);
  for (const [code, sym] of [['USD', '$'], ['EUR', '€'], ['GBP', '£']]) await c.query(`update res_currency set symbol = $2 where name = $1 and symbol = $1`, [code, sym]);
  const { MENU } = await import('../menu.ts');
  for (const m of MENU) {
    if (m.label === 'Apps') continue;
    await c.query(`insert into ir_module (name, summary, category, state) select $1::varchar, $2::varchar, 'SearatesERP', 'installed' where not exists (select 1 from ir_module where name = $1)`,
      [m.label, `${m.label} application`]);
  }
}

// ---------------- calendar: start on the next hour, stop = start + duration ----------------
hook('calendar.event', {
  async defaultGet() {
    const s = new Date(); s.setMinutes(0, 0, 0); s.setHours(s.getHours() + 1);
    return { start: s.toISOString(), stop: new Date(s.getTime() + 3600000).toISOString(), duration: 1 };
  },
  beforeWrite(_c, v) {
    if (v.start && (v.duration !== undefined || !v.stop || new Date(v.stop) <= new Date(v.start))) {
      const hours = v.allday ? 24 : Number(v.duration ?? 1) || 1;
      v.stop = new Date(new Date(v.start).getTime() + hours * 3600000 - (v.allday ? 60000 : 0)).toISOString();
    }
  },
});

// ---------------- contacts: company type ↔ is_company; invoice warning ----------------
hook('res.partner', {
  beforeWrite(_c, v) {
    if (v.company_type !== undefined) v.is_company = v.company_type === 'company';
    else if (v.is_company !== undefined) v.company_type = v.is_company ? 'company' : 'person';
  },
});
{
  // wrap (not replace) the existing post action: block posting when the partner's invoice warning is "Blocking Message"
  const post = hooks['account.move'].actions!.action_post;
  hook('account.move', {
    actions: {
      async action_post(c, id, ctx, params) {
        const p = await one(c, `select p.invoice_warn, p.invoice_warn_msg, p.name from account_move m join res_partner p on p.id = m.partner_id where m.id = $1 and m.move_type <> 'entry'`, [id]);
        if (p?.invoice_warn === 'block') throw new UserError(p.invoice_warn_msg || `${p.name}: invoicing is blocked for this partner`);
        return post(c, id, ctx, params);
      },
    },
  });
}

// ---------------- SD refund requisition payment details ----------------
hook('security.deposit.refund.requisition', {
  async afterWrite(c, id) {
    await c.query(`update security_deposit_refund_requisition r set
      security_deposit_received = coalesce(j.deposit_received, 0), adjusted_sd_deposit_amount = coalesce(j.deposit_adjusted_amount, 0),
      invoice_balance_amount = coalesce((select sum(m.amount_residual) from account_move m where m.nvocc_service_job_id = j.id and m.state = 'posted' and m.move_type = 'out_invoice'), 0),
      refund_amount = greatest(coalesce(j.deposit_received, 0) - coalesce(j.deposit_adjusted_amount, 0) - coalesce(j.deposit_refunded_amount, 0), 0)
      from nvocc_service_job j where r.id = $1 and j.id = r.nvocc_service_job_id`, [id]);
  },
});

// ---------------- sailing schedule: IMO follows the vessel; sea mode + manual source by default ----------------
hook('freight.schedule', {
  async defaultGet(c) { return { transport_mode_id: (await one(c, `select id from transport_mode where code = 'SEA' limit 1`))?.id ?? null, source: 'manual', exchange_rate: 1 }; },
  async afterWrite(c, id) {
    await c.query(`update freight_schedule s set imo_number = coalesce((select imo_number from freight_vessel where id = s.vessel_id), s.imo_number),
      transport_mode_id = coalesce(s.transport_mode_id, (select id from transport_mode where code = 'SEA' limit 1)) where id = $1`, [id]);
  },
});

// ---------------- contacts: SMS + portal access (Action menu) ----------------
hook('res.partner', {
  actions: {
    /** No SMS provider is configured in this build: the text is recorded on the contact, not sent. */
    async action_send_sms(c, id, ctx, p) {
      const r = await get(c, 'res.partner', id);
      const to = r.mobile || r.phone;
      if (!to) throw new UserError('This contact has no mobile or phone number');
      const text = String(p?.text ?? '').trim();
      if (!text) throw new UserError('Write the message first');
      const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!);
      await log(c, 'res.partner', id, `SMS to ${esc(to)} (not sent: no SMS provider configured): ${esc(text)}`, ctx);
    },
    async action_grant_portal(c, id, ctx) {
      const r = await get(c, 'res.partner', id);
      if (!r.email) throw new UserError('Set an email address on the contact first: it becomes the portal login');
      if (await one(c, `select 1 from res_users where login = $1`, [r.email])) throw new UserError(`A user with login ${r.email} already exists`);
      const gid = (await one(c, `select id from res_groups where name = 'Portal' and category = 'User types'`))?.id;
      const uid = await write(c, 'res.users', null, { name: r.name, login: r.email, email: r.email, company_id: ctx.company_id, groups_id: gid ? [gid] : [] }, ctx);
      await log(c, 'res.partner', id, `Portal access granted (login ${r.email}). Set a password from Settings › Users before sharing it.`, ctx);
      return { user_id: uid };
    },
  },
});

/** Odoo base data for the contact configuration lists, plus the party types seen in the source. */
export async function ensureContactConfig(c: Db) {
  if (!(await one(c, `select 1 from res_company limit 1`))) return;
  if (!(await one(c, `select 1 from res_partner_title limit 1`))) {
    for (const [name, shortcut] of [['Doctor', 'Dr.'], ['Madam', 'Mrs.'], ['Miss', 'Miss'], ['Mister', 'Mr.'], ['Professor', 'Prof.']]) await c.query(`insert into res_partner_title (name, shortcut) values ($1, $2)`, [name, shortcut]);
  }
  if (!(await one(c, `select 1 from res_partner_industry limit 1`))) {
    for (const [name, full] of [['Administrative', 'N ADMINISTRATIVE AND SUPPORT SERVICE ACTIVITIES'], ['Agriculture', 'A AGRICULTURE, FORESTRY AND FISHING'], ['Construction', 'F CONSTRUCTION'],
      ['Education', 'P EDUCATION'], ['Energy supply', 'D ELECTRICITY,GAS,STEAM AND AIR CONDITIONING SUPPLY'], ['Entertainment', 'R ARTS, ENTERTAINMENT AND RECREATION'],
      ['Extraterritorial', 'U ACTIVITIES OF EXTRA TERRITORIAL ORGANISATIONS AND BODIES'], ['Finance/Insurance', 'K FINANCIAL AND INSURANCE ACTIVITIES'], ['Food', 'I ACCOMMODATION AND FOOD SERVICE ACTIVITIES'],
      ['Health/Social', 'Q HUMAN HEALTH AND SOCIAL WORK ACTIVITIES'], ['Households', 'T ACTIVITIES OF HOUSEHOLDS AS EMPLOYERS;UNDIFFERENTIATED GOODS- AND SERVICES-PRODUCING ACTIVITIES OF HOUSEHOLDS FOR OWN USE'],
      ['IT/Communication', 'J INFORMATION AND COMMUNICATION'], ['Manufacturing', 'C MANUFACTURING'], ['Mining', 'B MINING AND QUARRYING'], ['Other Services', 'S OTHER SERVICE ACTIVITIES'],
      ['Public Administration', 'O PUBLIC ADMINISTRATION AND DEFENCE;COMPULSORY SOCIAL SECURITY'], ['Real Estate', 'L REAL ESTATE ACTIVITIES'], ['Scientific', 'M PROFESSIONAL, SCIENTIFIC AND TECHNICAL ACTIVITIES'],
      ['Transportation', 'H TRANSPORTATION AND STORAGE'], ['Water supply', 'E WATER SUPPLY;SEWERAGE,WASTE MANAGEMENT AND REMEDIATION ACTIVITIES'], ['Wholesale/Retail', 'G WHOLESALE AND RETAIL TRADE;REPAIR OF MOTOR VEHICLES AND MOTORCYCLES']]) {
      await c.query(`insert into res_partner_industry (name, full_name, active) values ($1, $2, true)`, [name, full]);
    }
  }
  for (const [code, name, color] of [['AGENT', 'Agent', 4], ['CUSTOMS_EXP', 'Customs Agent Export', 7], ['CUSTOMS_IMP', 'Customs Agent Import', 7], ['ISSUING_AGENT', 'Issuing Carrier Agent', 8]] as const) {
    await c.query(`insert into res_partner_type (code, name, color) select $1::varchar, $2::varchar, $3::int where not exists (select 1 from res_partner_type where code = $1)`, [code, name, color]);
  }
  // tag colours like the source (Principal orange, Customer red, Consignee yellow, Shipper/Notify blue)
  for (const [code, color] of [['PRINCIPAL', 2], ['CUSTOMER', 1], ['CONSIGNEE', 3], ['SHIPPER', 4], ['NOTIFY', 4], ['CLEARING_AGENT', 10], ['VENDOR', 5], ['OVERSEAS_AGENT', 11]] as const) {
    await c.query(`update res_partner_type set color = $2 where code = $1 and color is null`, [code, color]);
  }
  // contacts created before codes existed get one too
  for (const r of await all(c, `select id, name from res_partner where customer_code is null and parent_id is null order by id`)) {
    await c.query(`update res_partner set customer_code = $1 where id = $2`, [await partnerCode(c, r.name), r.id]);
  }
  await c.query(`insert into res_groups (name, category, full_name) select 'Portal', 'User types', 'User types / Portal' where not exists (select 1 from res_groups where name = 'Portal' and category = 'User types')`);
}

/**
 * Countries, states and country groups as in the source (public ISO 3166 data from its exports; currency = ISO 4217,
 * calling code = ITU). Runs once: countries are upserted by ISO code so existing references keep working.
 */
export async function ensureGeo(c: Db) {
  if (!(await one(c, `select 1 from res_company limit 1`)) || (await one(c, `select 1 from res_country where code3 is not null limit 1`))) return;
  const { readFileSync } = await import('node:fs');
  const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
  const countries: { name: string; code: string; code3: string; numeric_code: string; currency: string | null; phone_code: number | null }[] = load('countries.json');
  const cur = new Map((await all(c, `select id, name from res_currency`)).map((r) => [r.name, r.id]));
  for (const k of countries) {
    const vals = [k.name, k.code3, k.numeric_code, k.phone_code, (k.currency && cur.get(k.currency)) ?? null, k.code];
    const r = await c.query(`update res_country set name = $1, code3 = $2, numeric_code = $3, phone_code = $4, currency_id = coalesce($5, currency_id), enforce_cities = true, zip_required = true,
      state_required = coalesce(state_required, false), vat_report_label = coalesce(vat_report_label, 'VAT') where code = $6`, vals);
    if (!r.rowCount) await c.query(`insert into res_country (name, code3, numeric_code, phone_code, currency_id, code, enforce_cities, zip_required, state_required, vat_report_label)
      values ($1, $2, $3, $4, $5, $6, true, true, false, 'VAT')`, vals);
  }
  // obsolete duplicate codes (BU, DD, SU, UK, YU…) go away — only when nothing points at them, since optional links are ON DELETE SET NULL
  const refs = await all(c, `select k.conrelid::regclass::text t, a.attname col from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
    where k.contype = 'f' and k.confrelid = 'res_country'::regclass`);
  const used = refs.map((r) => `exists (select 1 from ${r.t} where "${r.col}" = x.id)`).join(' or ') || 'false';
  await c.query(`delete from res_country x where x.code3 is null and not (${used})`);
  const byCode = new Map((await all(c, `select id, code from res_country`)).map((r) => [r.code, r.id]));
  if (!(await one(c, `select 1 from res_country_state limit 1`))) {
    const states: { name: string; code: string; country: string }[] = load('states.json');
    for (let i = 0; i < states.length; i += 500) {
      const chunk = states.slice(i, i + 500).filter((s) => byCode.has(s.country));
      await c.query(`insert into res_country_state (name, code, country_id) select * from unnest($1::varchar[], $2::varchar[], $3::int[])`,
        [chunk.map((s) => s.name), chunk.map((s) => s.code), chunk.map((s) => byCode.get(s.country))]);
    }
  }
  if (!(await one(c, `select 1 from res_country_group limit 1`))) {
    for (const g of load('country-groups.json') as { name: string; countries: string[] }[]) {
      const gid = (await one(c, `insert into res_country_group (name) values ($1) returning id`, [g.name]))!.id;
      await c.query(`insert into rel_res_country_group_country_ids (a, b) select $1, unnest($2::int[]) on conflict do nothing`, [gid, g.countries.map((k) => byCode.get(k)).filter(Boolean)]);
    }
  }
}

// ---------------- Product JSON Specifications: export a spec to a .json file; the JSON Spec Importer reads it back ----------------
type SpecFile = { name: string; json_type?: string; model?: string; model_id?: string; description?: string; product_domain?: string; keep_structure?: boolean; empty_string_for_non_bool?: boolean;
  properties?: { name: string; property_type?: string; field?: string; is_required?: boolean; description?: string }[]; dependencies?: { field_name?: string; dependency?: string }[] };
registerPrints({
  async __json_spec(c, id) {
    const s = await get(c, 'product.json.specification', id);
    const props = await all(c, `select name, property_type, field, is_required, description from product_json_specification_property where specification_id = $1 order by id`, [id]);
    const deps = await all(c, `select d.field_name, s.name dependency from product_json_specification_dependency d left join product_json_specification s on s.id = d.dependency_id where d.specification_id = $1 order by d.id`, [id]);
    const out: SpecFile = { name: s.name, json_type: s.json_type, model: s.model, model_id: s.model_id, description: s.description, product_domain: s.product_domain,
      keep_structure: !!s.keep_structure, empty_string_for_non_bool: !!s.empty_string_for_non_bool, properties: props, dependencies: deps };
    return { type: 'application/json; charset=utf-8', body: JSON.stringify(out, null, 2), filename: `${String(s.name).replace(/[^\w.-]+/g, '_')}.json` };
  },
});
/** Create or update specifications from an exported file (one spec object or a list of them). */
export async function importJsonSpecs(c: Db, text: string, ctx: Parameters<typeof write>[4]) {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new UserError('The file is not valid JSON'); }
  const specs = (Array.isArray(data) ? data : [data]) as SpecFile[];
  if (!specs.length || specs.some((s) => !s || typeof s !== 'object' || !s.name)) throw new UserError('Each specification needs a "name"');
  const ids: number[] = [];
  for (const s of specs) {
    const vals = { name: s.name, json_type: s.json_type ?? 'general', model: s.model ?? s.model_id ?? s.name, model_id: s.model_id ?? (s.model && models[s.model] ? s.model : null), description: s.description ?? null,
      product_domain: s.product_domain ?? null, keep_structure: !!s.keep_structure, empty_string_for_non_bool: !!s.empty_string_for_non_bool,
      property_ids: (s.properties ?? []).filter((p) => p?.name).map((p) => ({ name: p.name, property_type: p.property_type ?? 'field', field: p.field ?? null, is_required: !!p.is_required, description: p.description ?? null })) };
    const existing = (await one(c, `select id from product_json_specification where name = $1 order by id limit 1`, [s.name]))?.id;
    const id = await write(c, 'product.json.specification', existing ?? null, vals, ctx);
    ids.push(id);
  }
  // dependencies point at other specs by name, so link them once every spec exists
  for (const [i, s] of specs.entries()) {
    const deps = [];
    for (const d of s.dependencies ?? []) deps.push({ field_name: d.field_name ?? null, dependency_id: d.dependency ? (await one(c, `select id from product_json_specification where name = $1 limit 1`, [d.dependency]))?.id ?? null : null });
    await write(c, 'product.json.specification', ids[i], { dependency_spec_ids: deps }, ctx);
  }
  return ids;
}
