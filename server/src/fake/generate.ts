/**
 * Fake data shaped like the source app (record counts + status mix from profile.json), with invented names.
 * Nothing here comes from the source app's records — names, numbers and amounts are generated.
 *
 *   npm run fake                 # scale 0.05 of the source volumes (~15,000+ records incl. lines/entries)
 *   npm run fake -- --scale 0.2  # bigger; --seed 7 for a different but repeatable data set
 *   npm run fake -- --jobs 500   # only add 500 jobs (with invoices, movements, deposits) to the existing masters
 *
 * Additive: running it twice adds a second batch.
 */
import fs from 'node:fs';
import { pool, tx, one, all, type Db } from '../db.ts';
import { syncSchema } from '../meta.ts';
import '../models/index.ts';
import '../logic/index.ts';
import { write, hooks, type Ctx } from '../orm.ts';
import { setState } from '../logic/util.ts';
import { ensureData } from '../logic/parity.ts';
import { ensureScreensData } from '../logic/screens.ts';
import { demoBanking } from './banking.ts';

const arg = (k: string, d: number) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const SCALE = arg('scale', 0.05), SEED = arg('seed', 42), MORE = arg('jobs', 0);
const profile = JSON.parse(fs.readFileSync(new URL('./profile.json', import.meta.url), 'utf8'));
const N = (model: string, min = 1) => Math.max(min, Math.round((profile[model]?.n ?? 0) * SCALE));

// ---------------- deterministic random ----------------
let s = SEED >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const chance = (p: number) => rnd() < p;
/** pick a key by weight, e.g. { draft: 2814, accept: 79 } */
const weighted = (w: Record<string, number>) => { const tot = Object.values(w).reduce((a, b) => a + b, 0); let r = rnd() * tot; for (const [k, v] of Object.entries(w)) { r -= v; if (r <= 0) return k; } return Object.keys(w)[0]; };
const iso = (d: Date) => d.toISOString();
const day = (d: Date) => d.toLocaleDateString('sv');
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
/** a date in 2024 / 2025 / 2026 weighted like the source's yearly volumes, never in the future */
const docDate = () => {
  const y = Number(weighted({ 2024: 39, 2025: 46, 2026: 15 }));
  const now = new Date();
  const end = y === now.getFullYear() ? now.getTime() : new Date(y, 11, 31).getTime();
  return new Date(new Date(y, 0, 1).getTime() + rnd() * (end - new Date(y, 0, 1).getTime()));
};

// ---------------- invented names ----------------
const W1 = ['Indus', 'Crescent', 'Al Noor', 'Sapphire', 'Falcon', 'Orient', 'Meridian', 'Zenith', 'Pioneer', 'Horizon', 'Summit', 'Evergreen', 'Royal', 'Prime', 'Delta',
  'Apex', 'Silverline', 'Bluewater', 'Starlight', 'Coastal', 'Northern', 'Eastern', 'United', 'Allied', 'Premier', 'Crown', 'Liberty', 'Unity', 'Kohinoor', 'Mehran', 'Ravi', 'Chenab'];
const W2 = ['Textile', 'Rice', 'Leather', 'Surgical', 'Sports', 'Chemical', 'Steel', 'Foods', 'Agro', 'Cotton', 'Garments', 'Paper', 'Plastics', 'Marble', 'Fruit', 'Seafood',
  'Pharma', 'Electric', 'Auto Parts', 'Ceramics', 'Spinning', 'Denim', 'Towel', 'Salt'];
const W3 = ['Mills', 'Industries', 'Exports', 'Traders', 'International', 'Enterprises', 'Corporation', '(Pvt) Ltd', 'Trading Co', 'Group', 'Impex', 'Associates'];
const FIRST = ['Ahmed', 'Sara', 'Bilal', 'Ayesha', 'Usman', 'Fatima', 'Hamza', 'Zainab', 'Omar', 'Hira', 'Imran', 'Nadia', 'Kashif', 'Rabia', 'Faisal', 'Sana', 'Tariq', 'Mehwish', 'Adnan', 'Saima'];
const LAST = ['Khan', 'Malik', 'Qureshi', 'Siddiqui', 'Sheikh', 'Butt', 'Chaudhry', 'Raza', 'Hussain', 'Iqbal', 'Abbasi', 'Mirza', 'Farooq', 'Javed', 'Aslam'];
const LINES = ['Atlas Feeder Line', 'Blue Anchor Shipping', 'Coral Sea Lines', 'Dolphin Container Line', 'Eastwind Maritime', 'Fairway Shipping', 'Gulfstream Lines', 'Harbour Star Line',
  'Ivory Coast Feeders', 'Jade Ocean Lines', 'Kestrel Shipping', 'Lighthouse Container Line', 'Monsoon Maritime', 'Northstar Feeder', 'Oceanic Bridge Line', 'Pearl Gulf Shipping'];
const SHIP1 = ['OCEAN', 'SEA', 'BLUE', 'GOLDEN', 'SILVER', 'NORTHERN', 'PACIFIC', 'ARABIAN', 'INDUS', 'CORAL', 'EMERALD', 'MONSOON'];
const SHIP2 = ['STAR', 'PRIDE', 'SPIRIT', 'VOYAGER', 'EXPRESS', 'HARMONY', 'PIONEER', 'FALCON', 'DAWN', 'TRADER', 'GLORY', 'QUEEN', 'BREEZE', 'HORIZON'];
const COMMODITIES = ['Cotton Yarn', 'Basmati Rice', 'Leather Garments', 'Surgical Instruments', 'Sports Goods', 'Frozen Fish', 'Marble Slabs', 'Polyester Fabric', 'Terry Towels', 'Bed Linen',
  'Denim Fabric', 'Kinnow Citrus', 'Dates', 'Pink Salt', 'Cement', 'Steel Coils', 'Machinery Parts', 'Household Electronics', 'Auto Parts', 'Plastic Granules', 'Paper Rolls', 'Ceramic Tiles',
  'Wooden Furniture', 'Spices', 'Cotton Fabric', 'Knitted Garments', 'Football', 'Gloves', 'Mangoes', 'Sesame Seeds'];
const PK_CITIES = ['Karachi', 'Lahore', 'Faisalabad', 'Sialkot', 'Multan', 'Gujranwala', 'Hyderabad', 'Peshawar'];
/** public UN/LOCODE reference ports (geography, not business data) */
const PORTS: [string, string, string][] = [['PKKHI', 'Karachi', 'PK'], ['PKBQM', 'Port Qasim', 'PK'], ['AEJEA', 'Jebel Ali', 'AE'], ['SGSIN', 'Singapore', 'SG'], ['CNSHA', 'Shanghai', 'CN'],
  ['CNNGB', 'Ningbo', 'CN'], ['CNSZX', 'Shenzhen', 'CN'], ['MYPKG', 'Port Klang', 'MY'], ['LKCMB', 'Colombo', 'LK'], ['INNSA', 'Nhava Sheva', 'IN'], ['INMUN', 'Mundra', 'IN'],
  ['OMSLL', 'Salalah', 'OM'], ['SAJED', 'Jeddah', 'SA'], ['NLRTM', 'Rotterdam', 'NL'], ['BEANR', 'Antwerp', 'BE'], ['DEHAM', 'Hamburg', 'DE'], ['GBFXT', 'Felixstowe', 'GB'],
  ['USNYC', 'New York', 'US'], ['TRMER', 'Mersin', 'TR'], ['EGPSD', 'Port Said', 'EG'], ['KEMBA', 'Mombasa', 'KE'], ['BDCGP', 'Chittagong', 'BD'], ['VNSGN', 'Ho Chi Minh', 'VN'],
  ['THLCH', 'Laem Chabang', 'TH'], ['ESVLC', 'Valencia', 'ES'], ['ITGOA', 'Genoa', 'IT']];
const LOCAL_PORTS = ['PKKHI', 'PKBQM'];

const used = new Set<string>();
const unique = (make: () => string) => { for (let i = 0; i < 50; i++) { const v = make(); if (!used.has(v)) { used.add(v); return v; } } const v = `${make()} ${used.size}`; used.add(v); return v; };
const companyName = () => unique(() => `${pick(W1)} ${pick(W2)} ${pick(W3)}`);
const person = () => `${pick(FIRST)} ${pick(LAST)}`;
const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18);
const phone = () => `+92-${pick(['21', '42', '41', '52', '61'])}-${int(3000000, 9999999)}`;

/** ISO 6346 container number with a valid check digit */
const LETTER: Record<string, number> = {};
{ let v = 10; for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { if (v % 11 === 0) v++; LETTER[ch] = v++; } }
const containerNo = (owner: string) => {
  const base = owner + String(int(0, 999999)).padStart(6, '0');
  let sum = 0; for (let i = 0; i < 10; i++) sum += (/\d/.test(base[i]) ? Number(base[i]) : LETTER[base[i]]) * 2 ** i;
  return base + ((sum % 11) % 10);
};
const ownerCode = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + int(0, 25))).join('') + 'U';

// ---------------- helpers ----------------
const act = (model: string, name: string, c: Db, id: number, ctx: Ctx, p: any = {}) => hooks[model].actions![name](c, id, ctx, p);
const idBy = async (c: Db, table: string, col: string, v: string) => (await one(c, `select id from ${table} where ${col} = $1 limit 1`, [v]))?.id as number;
const stats: Record<string, number> = {};
const bump = (k: string, n = 1) => { stats[k] = (stats[k] ?? 0) + n; };
const fails: string[] = [];
async function safely(label: string, fn: (c: any) => Promise<void>) {
  try { await tx(fn); } catch (e) { fails.push(`${label}: ${(e as Error).message}`); }
}

async function main() {
  await syncSchema(pool); await ensureData(pool); await ensureScreensData(pool);
  const co = await one(pool, `select id, currency_id from res_company order by id limit 1`);
  if (!co) throw new Error('Run "npm run seed" first');
  const admin = (await one(pool, `select id, name, login from res_users where login = 'admin'`))!;
  const ctx: Ctx = { uid: admin.id, company_id: co.id, admin: true, name: admin.name, login: admin.login };
  const c0 = pool;
  const PKR = co.currency_id, USD = await idBy(c0, 'res_currency', 'name', 'USD');
  const country = async (code: string) => idBy(c0, 'res_country', 'code', code);
  const PK = await country('PK');
  const SEA = await idBy(c0, 'transport_mode', 'code', 'SEA'), FCL = await idBy(c0, 'cargo_type', 'code', 'FCL');
  const EXP = await idBy(c0, 'shipment_type', 'code', 'EXP'), IMP = await idBy(c0, 'shipment_type', 'code', 'IMP'), LA = await idBy(c0, 'shipment_job_type', 'code', 'LA');
  const ptype = Object.fromEntries((await all(c0, `select code, id from res_partner_type`)).map((r) => [r.code, r.id]));
  const ctypes = Object.fromEntries((await all(c0, `select code, id from freight_container_type`)).map((r) => [r.code, r.id]));
  const prod = Object.fromEntries((await all(c0, `select default_code, id from product_product where default_code is not null`)).map((r) => [r.default_code, r.id]));
  const basis = Object.fromEntries((await all(c0, `select name, id from freight_measurement_basis`)).map((r) => [r.name, r.id]));
  const uom = Object.fromEntries((await all(c0, `select name, id from uom_uom`)).map((r) => [r.name, r.id]));
  const actType = Object.fromEntries((await all(c0, `select code, id from container_activity_type`)).map((r) => [r.code, r.id]));
  const locType = Object.fromEntries((await all(c0, `select code, id from freight_location_type`)).map((r) => [r.code, r.id]));
  const bank = await idBy(c0, 'account_journal', 'code', 'BNK1');
  const CT_W = { '20GP': 45, '40HC': 35, '40GP': 10, '20RF': 3, '40RF': 3, '20OT': 1, '40OT': 1, '20FR': 1, '40FR': 1 };
  const PACKS = ['Cartons', 'Bags', 'Pallets', 'Bundles', 'Rolls', 'Packages'];

  // ---- users ----
  const users: number[] = [admin.id];
  if (MORE) users.push(...(await all(pool, `select id from res_users where id <> $1 and active is not false`, [admin.id])).map((r) => r.id));
  else await safely('users', async (c) => {
    for (let i = 0; i < Math.max(5, N('res.users')); i++) {
      const name = unique(person);
      users.push(await write(c, 'res.users', null, { name, login: `${slug(name)}${i}@agency.example`, company_id: co.id }, ctx)); bump('res.users');
    }
  });

  // ---- reference: ports, locations, carriers, vessels, voyages, commodities, depots ----
  const port: Record<string, number> = {}, loc: Record<string, number> = {};
  await safely('ports', async (c) => {
    for (const [code, name, cc] of PORTS) {
      const cid = await country(cc);
      loc[code] = (await one(c, `select id from freight_un_location where loc_code = $1`, [code]))?.id ?? await write(c, 'freight.un.location', null, { name, loc_code: code, country_id: cid, has_seaport: true, port_name: name }, ctx);
      port[code] = (await one(c, `select id from freight_port where code = $1`, [code]))?.id ?? await write(c, 'freight.port', null, { name, code, country_id: cid, transport_mode_id: SEA, un_location_id: loc[code] }, ctx);
    }
  });
  const foreign = PORTS.map((p) => p[0]).filter((c) => !LOCAL_PORTS.includes(c));

  // ---- partners ----
  const P = { customer: [] as number[], principal: [] as number[], vendor: [] as number[], agent: [] as number[], overseas: [] as number[], consignee: [] as number[] };
  if (MORE) {
    const byType = async (code: string) => (await all(pool, `select r.a id from rel_res_partner_category_ids r join res_partner_type t on t.id = r.b where t.code = $1`, [code])).map((r) => r.id as number);
    P.customer.push(...await byType('CUSTOMER')); P.consignee.push(...await byType('CONSIGNEE')); P.principal.push(...await byType('PRINCIPAL'));
    P.vendor.push(...await byType('VENDOR')); P.agent.push(...await byType('CLEARING_AGENT')); P.overseas.push(...await byType('OVERSEAS_AGENT'));
  } else await safely('partners', async (c) => {
    const n = N('res.partner', 120);
    for (let i = 0; i < n; i++) {
      const kind = weighted({ customer: 55, consignee: 15, principal: 5, vendor: 10, agent: 10, overseas: 5 }) as keyof typeof P;
      const local = kind !== 'consignee' && kind !== 'overseas' && kind !== 'principal';
      const name = kind === 'principal' ? unique(() => `${pick(LINES)} ${pick(['Pte Ltd', 'LLC', 'GmbH', 'Ltd', 'FZE'])}`) : companyName();
      const cc = local ? 'PK' : pick(PORTS.filter((p) => p[2] !== 'PK'))[2];
      const cats = { customer: ['CUSTOMER', 'SHIPPER'], consignee: ['CONSIGNEE', 'NOTIFY'], principal: ['PRINCIPAL'], vendor: ['VENDOR', 'TRANSPORTER'], agent: ['CLEARING_AGENT'], overseas: ['OVERSEAS_AGENT'] }[kind];
      const id = await write(c, 'res.partner', null, {
        name, company_type: 'company', street: `${int(1, 250)}, ${pick(['Block', 'Plot', 'Office'])} ${int(1, 40)}, ${pick(['Main Boulevard', 'Industrial Area', 'Trade Centre', 'Port Road', 'Business Park'])}`,
        city: local ? pick(PK_CITIES) : pick(PORTS.filter((p) => p[2] === cc))[1], country_id: await country(cc), phone: phone(), email: `info@${slug(name)}.example`,
        vat: local ? `${int(1000000, 9999999)}-${int(0, 9)}` : null, category_ids: cats.map((k) => ptype[k]).filter(Boolean),
      }, ctx);
      P[kind].push(id); bump('res.partner');
    }
  });
  if (!P.principal.length || !P.customer.length || !P.vendor.length) throw new Error('partner generation failed: ' + fails.join('; '));

  const carriers: number[] = [], vessels: { id: number; carrier: number }[] = [], voyages: { id: number; vessel: number; carrier: number; name: string }[] = [];
  if (MORE) {
    carriers.push(...(await all(pool, `select id from freight_carrier`)).map((r) => r.id));
    voyages.push(...(await all(pool, `select v.id, v.vessel_id vessel, s.carrier_id carrier, v.name from freight_voyage v join freight_vessel s on s.id = v.vessel_id`)) as any[]);
  } else await safely('carriers & vessels', async (c) => {
    for (const [i, name] of LINES.slice(0, Math.max(8, N('freight.carrier', 8))).entries()) {
      carriers.push(await write(c, 'freight.carrier', null, { name, transport_mode_id: SEA, is_sea_carrier: true, scac_code: `${name.replace(/[^A-Z]/g, '').slice(0, 3)}${'ABCDEFGHJKLMNPQR'[i]}`, partner_id: P.principal[i % P.principal.length] }, ctx));
    }
    for (let i = 0; i < N('freight.vessel', 25); i++) {
      const carrier = pick(carriers);
      const id = await write(c, 'freight.vessel', null, { name: unique(() => `${pick(SHIP1)} ${pick(SHIP2)}`), code: `V${String(int(100, 999))}${i}`, carrier_id: carrier,
        flag: pick(['PA', 'LR', 'MH', 'SG', 'MT', 'PK']), imo_number: String(int(9100000, 9899999)) }, ctx);
      vessels.push({ id, carrier }); bump('freight.vessel');
    }
    for (let i = 0; i < N('freight.voyage', 40); i++) {
      const v = pick(vessels), name = `${String(int(1, 999)).padStart(3, '0')}${pick(['E', 'W', 'N', 'S'])}`;
      voyages.push({ id: await write(c, 'freight.voyage', null, { name, vessel_id: v.id, shipment_type_ids: [EXP, IMP] }, ctx), vessel: v.id, carrier: v.carrier, name }); bump('freight.voyage');
    }
  });
  const commodities: number[] = [];
  const depots: number[] = [];
  if (MORE) {
    commodities.push(...(await all(pool, `select id from freight_commodity`)).map((r) => r.id));
    depots.push(...(await all(pool, `select id from freight_warehouse_depot`)).map((r) => r.id));
  } else await safely('commodities & depots', async (c) => {
    for (const [i, name] of COMMODITIES.entries()) commodities.push(await write(c, 'freight.commodity', null, { name, code: `C${String(i + 1).padStart(3, '0')}${SEED}` }, ctx));
    for (let i = 0; i < 6; i++) {
      const name = `${pick(W1)} Container Depot`;
      depots.push(await write(c, 'freight.warehouse.depot', null, { depot_name: unique(() => name), depot_code: `DP${SEED}${i}`, wd_type: 'depot', freight_port_id: port[pick(LOCAL_PORTS)] }, ctx));
    }
  });

  // ---- container fleet ----
  const fleet: { id: number; no: string; type: number; principal: number }[] = [];
  if (MORE) fleet.push(...(await all(pool, `select id, name no, container_type_id type, principal_id principal from container_registry`)) as any[]);
  else await safely('containers', async (c) => {
    const owners = P.principal.map((p) => ({ p, codes: Array.from({ length: 3 }, ownerCode) }));
    for (let i = 0; i < N('container.registry', 300); i++) {
      const o = pick(owners), code = weighted(CT_W), no = unique(() => containerNo(pick(o.codes)));
      const id = await write(c, 'container.registry', null, { name: no, container_type_id: ctypes[code], principal_id: o.p, yom: int(2008, 2024) }, ctx);
      fleet.push({ id, no, type: ctypes[code], principal: o.p }); bump('container.registry');
    }
  });

  // ---- schedules + tariffs ----
  const schedules: number[] = [];
  if (MORE) schedules.push(...(await all(pool, `select id from freight_schedule`)).map((r) => r.id));
  else await safely('schedules & tariffs', async (c) => {
    for (let i = 0; i < N('freight.schedule', 15); i++) {
      const v = pick(voyages), sail = docDate();
      schedules.push(await write(c, 'freight.schedule', null, { carrier_id: v.carrier, transport_mode_id: SEA, shipment_type_ids: [EXP, IMP], exchange_rate: 1, vessel_id: v.vessel, voyage_id: v.id, voyage_number: v.name,
        origin_port_id: port[pick(LOCAL_PORTS)], destination_port_id: port[pick(foreign)], sailing_date: day(sail), estimated_departure_date: iso(sail),
        estimated_arrival_date: iso(addDays(sail, int(5, 30))), service_name: pick(['PGX', 'IMX', 'GFS', 'AEX', 'CIX']), transit_time: int(5, 30) }, ctx));
      bump('freight.schedule');
    }
    const types = Object.keys(CT_W).slice(0, 3).map((k) => ctypes[k]);
    for (let i = 0; i < N('charges.tariff', 6); i++) {
      const sell = i % 2 === 0, from = new Date(2024, 0, 1);
      const t = await write(c, 'charges.tariff', null, { name: `${sell ? 'Sell' : 'Buy'} Tariff ${pick(['Gulf', 'Far East', 'Europe', 'Indian Sub-continent'])} ${2024 + (i % 3)}`,
        tariff_type: sell ? 'sell_tariff' : 'buy_tariff', transport_mode_id: SEA, currency_id: PKR, operation_id: pick([EXP, IMP]), valid_from: day(from), valid_to: '2026-12-31',
        client_id: sell ? null : pick(P.vendor), charge_tariff_line_ids: [
          { charge_id: prod.THC, measurement_basis_id: basis['Per Container'], container_type_ids: types, shipment_rate: int(18, 35) * 1000 },
          { charge_id: prod.BLF, measurement_basis_id: basis['Per BL'], shipment_rate: int(4, 8) * 1000 },
          { charge_id: prod.SEAL, measurement_basis_id: basis['Per Container'], shipment_rate: int(15, 30) * 100 },
        ] }, ctx);
      if (!chance(0.05)) await act('charges.tariff', 'action_approve', c, t, ctx);
      bump('charges.tariff');
    }
  });

  // ---- pre bookings ----
  const bookingStates = profile['nvocc.pre.booking'].state;
  for (let i = 0; i < (MORE ? 0 : N('nvocc.pre.booking', 40)); i++) {
    await safely(`booking ${i}`, async (c) => {
      const d = docDate(), client = pick(P.customer), sched = pick(schedules);
      const reqs = Array.from({ length: weighted({ 1: 80, 2: 20 }) === '1' ? 1 : 2 }, () => ({ container_type_id: ctypes[weighted(CT_W)], count: int(1, 4) }));
      const cargo = reqs.flatMap((r) => Array.from({ length: Math.min(r.count, 3) }, () => {
        const ct = fleet.find((f) => f.type === r.container_type_id) ?? pick(fleet);
        return { container_registry_id: ct.id, container_number: ct.no, container_type_id: r.container_type_id, seal_number: `SL${int(100000, 999999)}`, commodity_id: pick(commodities),
          quantity: int(100, 1500), pack_type_id: uom[pick(PACKS)], weight: int(8, 26) * 1000, weight_uom_id: uom.kg, volume: int(20, 67), volume_uom_id: uom.CBM };
      }));
      const id = await write(c, 'nvocc.pre.booking', null, {
        date: day(d), booking_expiry_date: day(addDays(d, 30)), client_id: client, user_id: pick(users), shipment_job_type_id: LA, transport_mode_id: SEA, cargo_type_id: FCL,
        shipment_type_id: EXP, port_of_loading_id: port[pick(LOCAL_PORTS)], port_of_discharge_id: port[pick(foreign)], carrier_id: pick(carriers), empty_depot_id: pick(depots),
        reference_number: `REF-${int(10000, 99999)}`, transit_time: int(5, 30), schedule_ids: [sched],
        pre_booking_container_line_ids: reqs, pre_booking_cargo_line_ids: cargo,
        shipment_partner_ids: [{ partner_type_id: ptype.SHIPPER, partner_id: client }, { partner_type_id: ptype.CONSIGNEE, partner_id: pick(P.consignee.length ? P.consignee : P.customer) }],
        pre_booking_line_ids: [{ product_id: prod.OFR, service_name: 'Ocean Freight', measurement_basis_id: basis['Per Container'], quantity: reqs.reduce((a, r) => a + r.count, 0),
          sell_currency_id: USD, sell_amount_rate: int(4, 18) * 100, sell_conversion_rate: 280, cost_currency_id: USD, cost_amount_rate: int(3, 14) * 100, cost_conversion_rate: 280,
          creditor_partner_id: pick(P.vendor), debtor_partner_id: client }],
      }, ctx);
      await c.query(`update nvocc_pre_booking set create_date = $1 where id = $2`, [d, id]);
      const st = weighted(bookingStates);
      if (st !== 'draft') await setState(c, 'nvocc.pre.booking', id, st, ctx);
      bump('nvocc.pre.booking'); bump('booking lines', reqs.length + cargo.length + 3);
    });
  }

  // ---- service jobs with containers, parties, charges, invoices, payments, activities, deposits ----
  const jobStates = profile['nvocc.service.job'].state;
  const importJobs: { id: number; voyage: typeof voyages[number]; customer: number; date: Date }[] = [];
  const nJobs = MORE || N('nvocc.service.job', 100);
  for (let i = 0; i < nJobs; i++) {
    if (i && i % 250 === 0) console.log(`  … ${i} / ${nJobs} jobs`);
    await safely(`job ${i}`, async (c) => {
      const d = docDate(), imp = chance(0.6), customer = pick(P.customer), principal = pick(P.principal), v = pick(voyages);
      // ~4.9 containers per job like the source; distinct boxes, preferring the principal's own fleet
      const nCont = Number(weighted({ 1: 25, 2: 25, 3: 15, 4: 10, 6: 10, 8: 8, 12: 7 }));
      const own = fleet.filter((f) => f.principal === principal), src = own.length >= nCont ? own : fleet;
      const conts = [...new Set(Array.from({ length: nCont * 3 }, () => pick(src)))].slice(0, nCont);
      const eta = addDays(d, int(3, 25)), etd = addDays(d, -int(10, 30));
      const local = port[pick(LOCAL_PORTS)], far = pick(foreign);
      const id = await write(c, 'nvocc.service.job', null, {
        shipment_date: day(d), shipment_type_id: imp ? IMP : EXP, cargo_type_id: FCL, transport_mode_id: SEA, job_type_id: LA, user_id: pick(users),
        customer_id: customer, principal_id: principal, vessel_id: v.vessel, voyage_id: v.id, shipping_line_id: v.carrier, empty_depot_id: pick(depots),
        origin_port_un_location_id: imp ? port[far] : local, destination_port_un_location_id: imp ? local : port[far], origin_un_location_id: imp ? loc[far] : null, destination_un_location_id: imp ? null : loc[far],
        etd_time: iso(etd), eta_time: iso(eta), sailing_date: day(etd), free_days: pick([7, 10, 14, 21]), mbl_number: `${pick(['MB', 'ML', 'BL'])}${int(10000000, 99999999)}`,
        hbl_number: chance(0.5) ? `HBL${String(d.getFullYear()).slice(2)}${int(100000, 999999)}` : null, customer_reference_number: `PO-${int(1000, 9999)}`, index_number: imp ? String(int(1, 400)) : null,
        container_ids: conts.map((k) => ({ container_registry_id: k.id, container_type_id: k.type, seal_number: `SL${int(100000, 999999)}`, soc: 'N', quantity: int(100, 1500),
          weight_unit: int(8, 26) * 1000, volume_unit: int(20, 67),
          package_group_ids: chance(0.6) ? [{ commodity_id: pick(commodities), package_type_id: uom[pick(PACKS)], quantity: int(100, 1500), weight_unit: int(8, 26) * 1000, volume_unit: int(20, 67) }] : [] })),
        shipment_partner_ids: [
          { partner_type_id: ptype.SHIPPER, partner_id: imp ? pick(P.consignee.length ? P.consignee : P.customer) : customer },
          { partner_type_id: ptype.CONSIGNEE, partner_id: imp ? customer : pick(P.consignee.length ? P.consignee : P.customer) },
          { partner_type_id: ptype.NOTIFY, partner_id: customer },
          ...(chance(0.7) ? [{ partner_type_id: ptype.CLEARING_AGENT, partner_id: pick(P.agent.length ? P.agent : P.vendor) }] : []),
          ...(chance(0.5) ? [{ partner_type_id: ptype.OVERSEAS_AGENT, partner_id: pick(P.overseas.length ? P.overseas : P.principal) }] : []),
        ],
        revenue_line_ids: [
          { product_id: prod.THC, charge_description: 'Terminal Handling Charges', partner_id: customer, measurement_basis_id: basis['Per Container'], quantity: nCont, amount_currency_id: PKR, amount_rate: int(18, 35) * 1000, amount_conversion_rate: 1 },
          { product_id: prod.BLF, charge_description: 'Bill of Lading Fee', partner_id: customer, measurement_basis_id: basis['Per BL'], quantity: 1, amount_currency_id: PKR, amount_rate: int(4, 8) * 1000, amount_conversion_rate: 1 },
          imp ? { product_id: prod.DOF, charge_description: 'Delivery Order Fee', partner_id: customer, measurement_basis_id: basis['Per BL'], quantity: 1, amount_currency_id: PKR, amount_rate: int(6, 12) * 1000, amount_conversion_rate: 1 }
            : { product_id: prod.OFR, charge_description: 'Ocean Freight', partner_id: customer, measurement_basis_id: basis['Per Container'], quantity: nCont, amount_currency_id: USD, amount_rate: int(4, 18) * 100, amount_conversion_rate: 280 },
          ...(chance(0.6) ? [{ product_id: prod.SEAL, charge_description: 'Seal Charges', partner_id: customer, measurement_basis_id: basis['Per Container'], quantity: nCont, amount_currency_id: PKR, amount_rate: int(15, 30) * 100, amount_conversion_rate: 1 }] : []),
          ...(chance(0.4) ? [{ product_id: prod.CLN, charge_description: 'Container Cleaning', partner_id: customer, measurement_basis_id: basis['Per Container'], quantity: nCont, amount_currency_id: PKR, amount_rate: int(2, 6) * 1000, amount_conversion_rate: 1 }] : []),
        ],
        cost_line_ids: chance(0.85) ? [{ product_id: prod.LOLO, charge_description: 'Lift On / Lift Off', partner_id: pick(P.vendor), measurement_basis_id: basis['Per Container'], quantity: nCont, amount_currency_id: PKR, amount_rate: int(8, 15) * 1000, amount_conversion_rate: 1 }] : [],
        principal_line_ids: [{ product_id: prod.OFR, charge_description: 'Ocean Freight (principal)', partner_id: principal, measurement_basis_id: basis['Per Container'], quantity: nCont, amount_currency_id: USD, amount_rate: int(2, 12) * 100, amount_conversion_rate: 280 }],
      }, ctx);
      await c.query(`update nvocc_service_job set create_date = $1 where id = $2`, [d, id]);
      bump('nvocc.service.job'); bump('job containers', conts.length); bump('job charges', 5);

      // invoices / bills dated like the job, then payments (source: ~98% invoiced, ~95% billed, most paid)
      const dated = async (ids: number[] | undefined, when: Date) => {
        for (const mid of ids ?? []) {
          await c.query(`update account_move set invoice_date = $1, date = $1, invoice_date_due = $2 where id = $3`, [day(when), day(addDays(when, 15)), mid]);
          await act('account.move', 'action_post', c, mid, ctx);
          bump('account.move');
          if (chance(0.93)) { await act('account.move', 'action_register_payment', c, mid, ctx, { journal_id: bank, date: day(addDays(when, int(0, 30))) }); bump('account.payment'); }
        }
      };
      if (chance(0.97)) await dated((await act('nvocc.service.job', 'action_create_invoices', c, id, ctx))?.move_ids, addDays(d, int(0, 5)));
      if (chance(0.95)) await dated((await act('nvocc.service.job', 'action_create_bills', c, id, ctx))?.move_ids, addDays(d, int(2, 12)));

      // container movements
      const seq = imp ? [['DS', 'TERMINAL', 'laden', 0], ['GO', 'CUSTOMER', 'laden', int(1, 6)], ['MR', 'DEPOT', 'empty', int(7, 25)]] : [['ER', 'DEPOT', 'empty', -int(8, 15)], ['GI', 'TERMINAL', 'laden', -int(2, 7)], ['LD', 'VESSEL', 'laden', 0]];
      const base = imp ? eta : etd;
      for (const k of conts) {
        for (const [code, lt, cst, off] of seq) {
          const when = addDays(base, off as number);
          if (when > new Date()) continue;
          await write(c, 'container.activity', null, { container_id: k.id, container_type_id: k.type, activity_id: actType[code as string], date: iso(when), location_type_id: locType[lt as string],
            container_status: cst, nvocc_service_job_id: id, shipment_type_id: imp ? IMP : EXP, vessel_id: v.vessel, voyage_id: v.id, principal_id: principal, depot_id: lt === 'DEPOT' ? pick(depots) : null }, ctx);
          bump('container.activity');
        }
      }
      const st = weighted(jobStates);
      if (st !== 'created') await setState(c, 'nvocc.service.job', id, st, ctx);
      if (imp) importJobs.push({ id, voyage: v, customer, date: d });
    });
  }

  // ---- security deposits (import jobs) → refund requisitions → refunds ----
  const sdStates = profile['security.deposit'].state;
  for (const j of importJobs.slice(0, Math.min(importJobs.length, MORE ? Math.round(MORE * 0.44) : N('security.deposit', 20)))) {
    await safely(`deposit job ${j.id}`, async (c) => {
      const amount = int(2, 12) * 25000;
      const sd = await write(c, 'security.deposit', null, { deposit_type: 'receive', partner_id: j.customer, journal_id: bank, currency_id: PKR, deposit_date: day(addDays(j.date, 2)), deposit_amount: amount, service_job_id: j.id }, ctx);
      bump('security.deposit');
      const st = weighted(sdStates);
      if (st === 'draft') return;
      await act('security.deposit', 'action_confirm', c, sd, ctx);
      if (st !== 'refunded') return;
      const req = await write(c, 'security.deposit.refund.requisition', null, { nvocc_service_job_id: j.id, client_id: j.customer, pay_to: 'client', date: day(addDays(j.date, 20)) }, ctx);
      await act('security.deposit.refund.requisition', 'action_approve', c, req, ctx);
      await act('security.deposit', 'action_refund', c, sd, ctx, { amount });
      bump('security.deposit.refund.requisition');
    });
  }

  // ---- import manifests: one per vessel/voyage ----
  const byVoyage = new Map<number, typeof importJobs>();
  for (const j of importJobs) byVoyage.set(j.voyage.id, [...(byVoyage.get(j.voyage.id) ?? []), j]);
  for (const [, jobs] of [...byVoyage].slice(0, MORE ? Math.max(1, Math.round(MORE * 0.043)) : N('nvocc.manifest', 10))) {
    await safely('manifest', async (c) => {
      const v = jobs[0].voyage;
      const mid = await write(c, 'nvocc.manifest', null, { shipment_type_id: IMP, country_id: PK, company_id: co.id, vessel_id: v.vessel, voyage_id: v.id, shipping_line_id: v.carrier,
        last_port_call_id: port[pick(foreign)], local_port_id: port.PKKHI, arrival_date: day(addDays(jobs[0].date, 10)), principal_id: pick(P.principal) }, ctx);
      await c.query(`update nvocc_service_job set job_manifest_id = $1 where id = any($2::int[])`, [mid, jobs.map((j) => j.id)]);
      await write(c, 'nvocc.manifest', mid, {}, ctx);
      bump('nvocc.manifest');
    });
  }

  // ---- calendar & maintenance samples (the source has none; a few so those screens are not empty) ----
  if (!MORE) await safely('calendar', async (c) => {
    for (let i = 0; i < 12; i++) {
      const s0 = addDays(new Date(), int(-10, 20)); s0.setHours(int(9, 16), 0, 0, 0);
      await write(c, 'calendar.event', null, { name: pick(['Vessel planning call', 'Customer review', 'Principal SOA review', 'Depot inspection', 'Weekly ops meeting', 'Rate negotiation']),
        start: iso(s0), duration: pick([0.5, 1, 1.5, 2]), user_id: pick(users), location: pick(['Head Office', 'Teams', 'Port Office', '']) }, ctx);
      bump('calendar.event');
    }
  });

  const counts = await all(pool, `select 'res_partner' t, count(*)::int n from res_partner union all select 'nvocc_service_job', count(*) from nvocc_service_job
    union all select 'nvocc_shipment_container', count(*) from nvocc_shipment_container union all select 'container_activity', count(*) from container_activity
    union all select 'account_move', count(*) from account_move union all select 'account_move_line', count(*) from account_move_line union all select 'mail_message', count(*) from mail_message`);
  console.log(`scale ${SCALE}, seed ${SEED}`);
  console.log('created:', JSON.stringify(stats));
  console.log('table totals now:', counts.map((r) => `${r.t}=${r.n}`).join(' '));
  if (fails.length) console.log(`${fails.length} item(s) skipped:\n  ` + fails.slice(0, 15).join('\n  '));
  await demoBanking(ctx);
  await pool.end();
}

await main();
