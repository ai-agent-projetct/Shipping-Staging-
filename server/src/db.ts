import pg from 'pg';

pg.types.setTypeParser(1700, parseFloat); // numeric -> number
pg.types.setTypeParser(20, (v) => parseInt(v, 10)); // bigint (count) -> number
pg.types.setTypeParser(1082, (v) => v); // date stays 'YYYY-MM-DD'

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://odoo@127.0.0.1:5433/cargo',
  // current_date / ::date follow the server's local offset, matching the dates the app writes.
  // The portable Postgres has no tz database, so a fixed POSIX offset is used (e.g. <+0530>-05:30).
  // ponytail: one fixed offset (no DST) for all users; use per-user tz + a full Postgres if offices span zones
  options: `-c TimeZone=${process.env.APP_TZ ?? posixOffset()}`,
});

function posixOffset() {
  const m = -new Date().getTimezoneOffset(), a = Math.abs(m);
  const hh = String(Math.floor(a / 60)).padStart(2, '0'), mm = String(a % 60).padStart(2, '0');
  return `<${m >= 0 ? '+' : '-'}${hh}${mm}>${m >= 0 ? '-' : '+'}${hh}:${mm}`;
}

export type Db = pg.Pool | pg.PoolClient;

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

/** Single row or undefined. */
export async function one<T = any>(c: Db, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await c.query(sql, params)).rows[0];
}

export async function all<T = any>(c: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await c.query(sql, params)).rows;
}

export class UserError extends Error {
  status = 400;
}
