import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { pool, tx, one, all, UserError } from './db.ts';
import { syncSchema, publicMeta, models } from './meta.ts';
import './models/index.ts';
import './logic/index.ts';
import { menuFor } from './menu.ts';
import { search, readOne, readGroup, write, remove, check, hooks, nameSearch, defaultsFor, getModel, sumOf, type Ctx, type Domain } from './orm.ts';
import { login, logout, sessionCtx } from './auth.ts';
import { runReport } from './reports.ts';
import { renderPrint } from './prints.ts';
import './print-layouts.ts';
import './print-templates.ts';
import { ensureData } from './logic/parity.ts';
import { ensureAccountingParity, journalDashboard, createBankAccount, bankRecLines, bankRecValidate } from './logic/accounting.ts';
import { ensureScreensData, ensureContactConfig, ensureGeo, importJsonSpecs } from './logic/screens.ts';
import { models as registry } from './meta.ts';

/** Values for duplicating a record: editable fields only, children copied without ids, name marked "(copy)". */
function copyVals(model: string, rec: any): any {
  const mo = registry[model];
  const out: any = {};
  for (const [k, f] of Object.entries(mo.fields)) {
    if (f.readonly || rec[k] === undefined || k === mo.state) continue;
    if (f.type === 'o2m') { out[k] = (rec[k] ?? []).map((r: any) => { const v = copyVals(f.relation!, r); delete v[f.inverse!]; return v; }); continue; }
    out[k] = rec[k];
  }
  if (mo.fields[mo.rec]?.type === 'char' && !mo.fields[mo.rec].readonly && out[mo.rec]) out[mo.rec] = `${out[mo.rec]} (copy)`;
  return out;
}

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' }, bodyLimit: 30 * 1024 * 1024 });
  await app.register(cookie);
  await syncSchema(pool);
  await ensureData(pool);
  await ensureScreensData(pool);
  await ensureContactConfig(pool);
  await ensureGeo(pool);
  await ensureAccountingParity(pool);

  app.setErrorHandler((err: any, req, reply) => {
    const pgFk = err.code === '23503', pgDup = err.code === '23505';
    const status = err instanceof UserError ? (err as any).status : pgFk || pgDup || err.code === '22P02' || err.code === '22007' ? 400 : err.statusCode ?? 500;
    const msg = pgFk ? 'Operation blocked: this record is linked to other records.' : pgDup ? `Duplicate value: ${err.detail ?? ''}` : err.message;
    if (status >= 500) req.log.error(err);
    reply.status(status).send({ error: msg });
  });

  const ctxOf = (req: any) => req.ctx as Ctx;
  app.addHook('preHandler', async (req: any) => {
    if (req.url === '/api/login' || !req.url.startsWith('/api/')) return;
    req.ctx = await sessionCtx(req.cookies.sid);
  });
  const P = (req: any) => req.params as Record<string, string>;
  const Q = (req: any) => req.query as Record<string, string | undefined>;
  const json = <T>(s: string | undefined, d: T): T => { try { return s ? JSON.parse(s) : d; } catch { throw new UserError('Bad JSON parameter'); } };

  app.post('/api/login', async (req: any, reply) => {
    const token = await login(req.body?.login, req.body?.password);
    reply.setCookie('sid', token, { path: '/', httpOnly: true, sameSite: 'lax' });
    return { ok: true };
  });
  app.post('/api/logout', async (req: any, reply) => { await logout(req.cookies.sid); reply.clearCookie('sid', { path: '/' }); return { ok: true }; });

  app.get('/api/meta', async (req) => {
    const ctx = ctxOf(req);
    const company = await one(pool, `select c.id, c.name, cur.name currency from res_company c left join res_currency cur on cur.id = c.currency_id where c.id = $1`, [ctx.company_id]);
    const currencies = Object.fromEntries((await all(pool, `select id, name, symbol, position from res_currency where active is not false`)).map((r) => [r.id, [r.symbol || r.name, r.position || 'before']]));
    company.currency_id = (await one(pool, `select currency_id from res_company where id = $1`, [ctx.company_id]))?.currency_id;
    company.lock_date = (await one(pool, `select fiscalyear_lock_date::text d from res_company where id = $1`, [ctx.company_id]))?.d ?? null;
    // per-model rights for non-admins ("rwcd"): the UI hides Create / Edit / Delete the user may not use
    const perms = ctx.admin ? null : Object.fromEntries((await all(pool, `select a.model, bool_or(a.perm_read) r, bool_or(a.perm_write) w, bool_or(a.perm_create) c, bool_or(a.perm_unlink) d
      from model_access_config a join rel_res_users_groups_id ug on ug.b = a.group_id where ug.a = $1 and a.active is not false group by a.model`, [ctx.uid]))
      .map((r) => [r.model, ['r', 'w', 'c', 'd'].filter((k) => r[k]).join('')]));
    return { models: publicMeta(), menu: await menuFor(pool, ctx), user: { id: ctx.uid, name: ctx.name, login: ctx.login, admin: ctx.admin }, company, currencies, perms };
  });
  /** Job Summary card under the job form: receivable / payable × expected / invoiced / due (company currency). */
  app.get('/api/m/nvocc.service.job/:id/summary', async (req) => {
    await check(pool, 'nvocc.service.job', 'read', ctxOf(req));
    const id = Number(P(req).id);
    const side = async (charge: string, types: string[]) => {
      const exp = await one(pool, `select coalesce(sum(total_amount), 0)::float n from (${charge.split(',').map((t) => `select total_amount from ${t} where nvocc_service_job_id = $1`).join(' union all ')}) x`, [id]);
      const inv = await one(pool, `select coalesce(sum(case when move_type like '%refund' then -amount_total_signed else amount_total_signed end), 0)::float inv,
        coalesce(sum(case when move_type like '%refund' then -amount_residual else amount_residual end), 0)::float due
        from account_move where nvocc_service_job_id = $1 and state = 'posted' and move_type = any($2::varchar[])`, [id, types]);
      return { expected: exp!.n, invoiced: Math.abs(inv!.inv), due: inv!.due };
    };
    return { receivable: await side('nvocc_revenue_charge', ['out_invoice', 'out_refund']), payable: await side('nvocc_cost_charge,nvocc_principal_charge', ['in_invoice', 'in_refund']) };
  });

  app.get('/api/m/:model', async (req) => {
    const { model } = P(req), q = Q(req), ctx = ctxOf(req);
    await check(pool, model, 'read', ctx);
    return search(pool, model, {
      domain: json<Domain>(q.domain, []), q: q.q, order: q.order, limit: q.limit ? Number(q.limit) : 80, offset: Number(q.offset ?? 0),
      fields: q.fields ? q.fields.split(',').filter(Boolean) : undefined,
    });
  });
  app.get('/api/m/:model/name_search', async (req) => {
    const { model } = P(req), q = Q(req);
    await check(pool, model, 'read', ctxOf(req));
    return nameSearch(pool, model, q.q ?? '', json<Domain>(q.domain, []), Number(q.limit ?? 10));
  });
  app.get('/api/m/:model/group', async (req) => {
    const { model } = P(req), q = Q(req);
    await check(pool, model, 'read', ctxOf(req));
    return readGroup(pool, model, {
      domain: json<Domain>(q.domain, []), q: q.q,
      groupby: (q.groupby ?? '').split(',').filter(Boolean), measures: (q.measures ?? '').split(',').filter(Boolean),
    });
  });
  app.get('/api/m/:model/defaults', async (req) => {
    const { model } = P(req);
    await check(pool, model, 'create', ctxOf(req));
    return defaultsFor(pool, model, ctxOf(req), json(Q(req).ctx, {}));
  });
  app.get('/api/m/:model/:id', async (req) => {
    const { model, id } = P(req);
    await check(pool, model, 'read', ctxOf(req));
    return readOne(pool, model, Number(id));
  });
  app.get('/api/m/:model/:id/smart', async (req) => {
    const { model, id } = P(req);
    const mo = getModel(model);
    return Promise.all((mo.smart ?? []).map(async (s) => {
      const domain: Domain = [[s.field, '=', Number(id)], ...(s.domain ?? [])];
      return { ...s, count: s.sum ? await sumOf(pool, s.model, domain, s.sum) : (await search(pool, s.model, { domain, limit: 1, fields: [] })).total };
    }));
  });
  app.post('/api/m/:model', async (req: any) => {
    const { model } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'create', ctx);
    const id = await tx((c) => write(c, model, null, req.body ?? {}, ctx));
    return readOne(pool, model, id);
  });
  app.put('/api/m/:model/:id', async (req: any) => {
    const { model, id } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'write', ctx);
    await tx((c) => write(c, model, Number(id), req.body ?? {}, ctx));
    return readOne(pool, model, Number(id));
  });
  app.post('/api/m/:model/:id/copy', async (req) => {
    const { model, id } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'create', ctx);
    const vals = copyVals(model, await readOne(pool, model, Number(id)));
    const nid = await tx((c) => write(c, model, null, vals, ctx));
    return readOne(pool, model, nid);
  });
  app.delete('/api/m/:model/:id', async (req) => {
    const { model, id } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'unlink', ctx);
    await tx((c) => remove(c, model, Number(id), ctx));
    return { ok: true };
  });
  app.post('/api/m/:model/:id/do/:action', async (req: any) => {
    const { model, id, action } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'write', ctx);
    const fn = hooks[model]?.actions?.[action];
    if (!fn) throw new UserError(`Unknown action ${action}`);
    const result = await tx((c) => fn(c, Number(id), ctx, req.body ?? {}));
    return { result: result ?? null, record: await readOne(pool, model, Number(id)) };
  });

  // chatter
  app.get('/api/m/:model/:id/messages', async (req) => {
    const { model, id } = P(req);
    await check(pool, model, 'read', ctxOf(req));
    return all(pool, `select m.id, m.body, m.message_type, m.is_note, m.tracking, m.create_date, m.author_id, u.name author,
      exists (select 1 from mail_notification n where n.message_id = m.id and n.user_id = $3 and n.starred) starred
      from mail_message m left join res_users u on u.id = m.author_id
      where m.res_model = $1 and m.res_id = $2 order by m.id desc limit 200`, [model, Number(id), ctxOf(req).uid]);
  });
  /** Send message (notifies followers) or Log note (is_note: no notifications). Channels notify their members. */
  app.post('/api/m/:model/:id/messages', async (req: any) => {
    const { model, id } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'read', ctx);
    const body = String(req.body?.body ?? '').trim();
    if (!body) throw new UserError('Empty message');
    const note = !!req.body?.note;
    const esc = body.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!).replace(/\n/g, '<br>');
    return tx(async (c) => {
      const mid = (await one(c, `insert into mail_message (res_model, res_id, body, author_id, message_type, is_note, create_uid, write_uid) values ($1,$2,$3,$4,'comment',$5,$4,$4) returning id`,
        [model, Number(id), esc, ctx.uid, note]))!.id;
      if (!note) {
        const to = model === 'discuss.channel'
          ? `select b user_id from rel_discuss_channel_member_ids where a = $2 and $1::text is not null union select id from res_users where active is not false and (select channel_type from discuss_channel where id = $2) = 'channel'`
          : `select user_id from mail_followers where res_model = $1 and res_id = $2`;
        await c.query(`insert into mail_notification (message_id, user_id, is_read, starred) select $3, t.user_id, false, false from (${to}) t where t.user_id <> $4`, [model, Number(id), mid, ctx.uid]);
        if (model !== 'discuss.channel') await c.query(`insert into mail_followers (res_model, res_id, user_id) select $1::varchar, $2::int, $3::int where not exists (select 1 from mail_followers where res_model = $1 and res_id = $2 and user_id = $3)`, [model, Number(id), ctx.uid]);
      }
      return { id: mid };
    });
  });
  /** earliest open activity per record, for the list/kanban "Next Activity" clock */
  app.get('/api/activities/:model', async (req) => {
    const { model } = P(req), ids = String(Q(req).ids ?? '').split(',').map(Number).filter(Boolean);
    await check(pool, model, 'read', ctxOf(req));
    if (!ids.length) return {};
    const rows = await all(pool, `select res_id, min(date_deadline)::text d, (array_agg(coalesce(summary, '') order by date_deadline))[1] s from mail_activity
      where res_model = $1 and res_id = any($2::int[]) and done is not true group by res_id`, [model, ids]);
    return Object.fromEntries(rows.map((r) => [r.res_id, { date: r.d, summary: r.s }]));
  });
  app.get('/api/m/:model/:id/followers', async (req) => {
    const { model, id } = P(req);
    await check(pool, model, 'read', ctxOf(req));
    return all(pool, `select f.id, f.user_id, u.name from mail_followers f join res_users u on u.id = f.user_id where f.res_model = $1 and f.res_id = $2 order by u.name`, [model, Number(id)]);
  });
  app.post('/api/m/:model/:id/follow', async (req: any) => {
    const { model, id } = P(req), ctx = ctxOf(req);
    await check(pool, model, 'read', ctx);
    const uid = Number(req.body?.user_id ?? ctx.uid);
    if (req.body?.follow === false) await pool.query(`delete from mail_followers where res_model = $1 and res_id = $2 and user_id = $3`, [model, Number(id), uid]);
    else await pool.query(`insert into mail_followers (res_model, res_id, user_id) select $1::varchar, $2::int, $3::int where not exists (select 1 from mail_followers where res_model = $1 and res_id = $2 and user_id = $3)`, [model, Number(id), uid]);
    return { ok: true };
  });
  /** Discuss boxes: inbox = unread notifications, starred, history = read notifications. */
  app.get('/api/inbox', async (req) => {
    const ctx = ctxOf(req), box = Q(req).box ?? 'inbox';
    const cond = box === 'starred' ? 'n.starred' : box === 'history' ? 'n.is_read' : 'not n.is_read';
    const rows = await all(pool, `select m.id, m.res_model, m.res_id, m.body, m.message_type, m.is_note, m.create_date, u.name author, n.starred, n.is_read
      from mail_notification n join mail_message m on m.id = n.message_id left join res_users u on u.id = m.author_id
      where n.user_id = $1 and ${cond} order by m.id desc limit 200`, [ctx.uid]);
    for (const r of rows) {
      const mo = registry[r.res_model];
      r.record_name = mo ? (await nameSearch(pool, r.res_model, '', [['id', '=', r.res_id]], 1))[0]?.[1] ?? '' : '';
      r.model_label = mo?.label ?? r.res_model;
    }
    return rows;
  });
  app.post('/api/inbox/mark', async (req: any) => {
    const ctx = ctxOf(req), b = req.body ?? {};
    const ids: number[] | null = Array.isArray(b.ids) ? b.ids.map(Number) : null;
    const scope = ids ? ` and message_id = any($2::int[])` : '';
    if ('starred' in b) {
      for (const mid of ids ?? []) await pool.query(`insert into mail_notification (message_id, user_id, is_read, starred) select $2, $1, true, false where not exists (select 1 from mail_notification where message_id = $2 and user_id = $1)`, [ctx.uid, mid]);
      await pool.query(`update mail_notification set starred = $${ids ? 3 : 2} where user_id = $1${scope}`, ids ? [ctx.uid, ids, !!b.starred] : [ctx.uid, !!b.starred]);
    } else await pool.query(`update mail_notification set is_read = true where user_id = $1${scope}`, ids ? [ctx.uid, ids] : [ctx.uid]);
    return { ok: true };
  });
  /** Systray counters: unread inbox + my open activities grouped by model (late / today / future). */
  app.get('/api/systray', async (req) => {
    const ctx = ctxOf(req);
    const inbox = Number((await one(pool, `select count(*) n from mail_notification where user_id = $1 and not is_read`, [ctx.uid]))!.n);
    const starred = Number((await one(pool, `select count(*) n from mail_notification where user_id = $1 and starred`, [ctx.uid]))!.n);
    const acts = await all(pool, `select res_model, count(*) filter (where date_deadline < current_date) late, count(*) filter (where date_deadline = current_date) today,
      count(*) filter (where date_deadline > current_date) future from mail_activity where user_id = $1 and done is not true group by res_model order by res_model`, [ctx.uid]);
    for (const a of acts) { a.label = registry[a.res_model]?.label ?? a.res_model; for (const k of ['late', 'today', 'future']) a[k] = Number(a[k]); }
    return { inbox, starred, activities: acts };
  });

  app.get('/api/journal-dashboard', async (req: any) => {
    const ctx = ctxOf(req);
    await check(pool, 'account.journal', 'read', ctx);
    return journalDashboard(pool, ctx.company_id);
  });
  app.post('/api/journal-dashboard/bank-account', async (req: any) => {
    const ctx = ctxOf(req);
    await check(pool, 'res.partner.bank', 'create', ctx);
    return tx((c) => createBankAccount(c, req.body ?? {}, ctx));
  });
  app.get('/api/bank-rec/:journal', async (req: any) => {
    const ctx = ctxOf(req);
    await check(pool, 'account.bank.statement', 'read', ctx);
    return bankRecLines(pool, Number(P(req).journal));
  });
  app.post('/api/bank-rec/validate', async (req: any) => {
    const ctx = ctxOf(req);
    await check(pool, 'account.move', 'create', ctx);
    return tx((c) => bankRecValidate(c, req.body ?? {}, ctx));
  });
  app.post('/api/json-spec/import', async (req: any) => {
    const ctx = ctxOf(req);
    await check(pool, 'product.json.specification', 'create', ctx);
    return { ids: await tx((c) => importJsonSpecs(c, String(req.body?.content ?? ''), ctx)) };
  });
  app.get('/api/report/:name', async (req) => runReport(pool, P(req).name, Q(req), ctxOf(req)));
  app.get('/api/print/:model/:id/:name', async (req, reply) => {
    const { model, id, name } = P(req);
    await check(pool, model, 'read', ctxOf(req));
    const out = await renderPrint(pool, model, Number(id), name, ctxOf(req));
    reply.type(out.type).header('content-disposition', out.filename ? `attachment; filename="${out.filename}"` : 'inline');
    return out.body;
  });
  app.get('/api/export/:model', async (req, reply) => {
    const { model } = P(req), q = Q(req);
    await check(pool, model, 'read', ctxOf(req));
    const mo = models[model];
    const fields = q.fields ? q.fields.split(',') : mo.list;
    const { rows } = await search(pool, model, { domain: json<Domain>(q.domain, []), q: q.q, limit: 5000, fields });
    const cell = (v: any) => { const s = Array.isArray(v) ? (Array.isArray(v[0]) ? v.map((x: any) => x[1]).join('; ') : v[1]) : v ?? ''; return `"${String(s).replace(/"/g, '""')}"`; };
    const csv = [fields.map((f) => cell(mo.fields[f]?.label ?? f)).join(','), ...rows.map((r: any) => fields.map((f) => cell(r[f])).join(','))].join('\r\n');
    reply.type('text/csv').header('content-disposition', `attachment; filename="${model}.csv"`);
    return '﻿' + csv;
  });
  return app;
}

if (import.meta.main) {
  const app = await buildApp();
  const port = Number(process.env.PORT ?? 3001);
  await app.listen({ port, host: '127.0.0.1' });
  console.log(`API on http://127.0.0.1:${port}`);
}
