import { execFileSync } from 'node:child_process';
import pg from 'pg';

export const DB_NAME = process.env.SOLDEO_IT_DB ?? 'soldeo_it';
const connection = {
  host: process.env.PGHOST ?? '/var/lib/soldeo-pg',
  port: Number(process.env.PGPORT ?? 54329),
  user: process.env.PGUSER ?? 'postgres',
  database: DB_NAME,
};

/** Recrée la base d'intégration (simulation Supabase + migrations). */
export function resetDatabase(): void {
  execFileSync('./scripts/db-test.sh', ['--no-tests'], { env: { ...process.env, SOLDEO_TEST_DB: DB_NAME }, stdio: 'pipe' });
}

export function newPool(): pg.Pool {
  return new pg.Pool({ ...connection, max: 10 });
}

let phoneSeq = 0;
export async function createUser(pool: pg.Pool, firstName = 'Test'): Promise<string> {
  phoneSeq += 1;
  const phone = `22507${String(Date.now() % 1_000_000).padStart(6, '0')}${String(phoneSeq).padStart(2, '0')}`.slice(0, 13);
  const { rows } = await pool.query<{ id: string }>('select tests.create_user($1, $2) as id', [phone, firstName]);
  return rows[0]!.id;
}

/** Exécute une requête comme un utilisateur connecté (rôle authenticated), dans sa propre transaction. */
export async function asUser<T = Record<string, unknown>>(pool: pg.Pool, uid: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await client.query('set local role authenticated');
    const res = await client.query(sql, params);
    await client.query('commit');
    return res.rows as T[];
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function asService<T = Record<string, unknown>>(pool: pg.Pool, sql: string, params: unknown[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('set local role service_role');
    const res = await client.query(sql, params);
    await client.query('commit');
    return res.rows as T[];
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function errorCode(err: unknown): string {
  return (err as { message?: string }).message ?? String(err);
}
