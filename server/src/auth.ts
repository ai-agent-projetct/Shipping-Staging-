import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { pool, one, UserError } from './db.ts';

export function hashPassword(p: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(p, salt, 32).toString('hex')}`;
}

function verify(p: string, stored: string | null) {
  const [salt, key] = (stored ?? '').split(':');
  if (!salt || !key) return false;
  return timingSafeEqual(scryptSync(p, salt, 32), Buffer.from(key, 'hex'));
}

const unauthorized = (msg = 'Not logged in') => Object.assign(new UserError(msg), { status: 401 });

// ponytail: sessions never expire and login has no rate limit; add TTL + throttling before exposing beyond localhost.
export async function login(loginName: string, password: string) {
  const u = await one(pool, `select id, password from res_users where login = $1 and active is not false`, [String(loginName ?? '')]);
  if (!u || !verify(String(password ?? ''), u.password)) throw unauthorized('Wrong login/password');
  const token = randomBytes(32).toString('hex');
  await pool.query(`insert into sessions (token, uid) values ($1, $2)`, [token, u.id]);
  await pool.query(`update res_users set login_date = now(), state = 'active' where id = $1`, [u.id]);
  return token;
}

export async function logout(token?: string) {
  if (token) await pool.query(`delete from sessions where token = $1`, [token]);
}

export async function sessionCtx(token?: string) {
  if (!token) throw unauthorized();
  const u = await one(pool, `select u.id, u.company_id, coalesce(u.is_admin, false) admin, u.name, u.login
    from sessions s join res_users u on u.id = s.uid where s.token = $1 and u.active is not false`, [token]);
  if (!u) throw unauthorized();
  return { uid: u.id as number, company_id: u.company_id as number, admin: u.admin as boolean, name: u.name as string, login: u.login as string };
}
