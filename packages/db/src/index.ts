import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.ts';

export * as schema from './schema.ts';
export type Tx = NodePgDatabase<typeof schema>;

export interface DbTarget {
  host: string;
  port: number;
  database: string;
}

export function dbTarget(env: NodeJS.ProcessEnv = process.env): DbTarget {
  return { host: env.DB_HOST ?? 'localhost', port: Number(env.DB_PORT ?? 5433), database: env.DB_NAME ?? 'attendance' };
}

export function createPool(user: 'att_app' | 'att_worker' | 'att_owner', password: string | undefined, target = dbTarget(), max = 20) {
  if (!password) throw new Error(`Missing database password for ${user}. Run "npm run setup".`);
  const pool = new pg.Pool({ ...target, user, password, max, connectionTimeoutMillis: 15_000 });
  // A dropped idle connection must not crash the process; the next query opens a new one.
  pool.on('error', (e) => console.error('Idle database connection failed:', e.message));
  return pool;
}

export async function transaction<T>(pool: pg.Pool, fn: (tx: Tx) => Promise<T>, tenantId = ''): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    // Local to this transaction, so a pooled connection never carries a tenant into the next request.
    // Sent together with BEGIN to save a round trip on every request.
    await client.query(`BEGIN; SELECT set_config('app.tenant_id', ${pg.escapeLiteral(tenantId)}, true)`);
    const result = await fn(drizzle(client, { schema }));
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch((r: Error) => (broken = r));
    throw e;
  } finally {
    client.release(broken);
  }
}

/** Runs fn with RLS scoped to one tenant. */
export function withTenant<T>(pool: pg.Pool, tenantId: string, fn: (tx: Tx) => Promise<T>) {
  if (!/^[0-9a-f-]{36}$/.test(tenantId)) throw new Error('withTenant needs a tenant id');
  return transaction(pool, fn, tenantId);
}

export interface ResolvedTenant {
  id: string;
  slug: string;
  name: string;
  status: 'pending' | 'active' | 'suspended';
  timezone: string;
}

export async function resolveTenant(pool: pg.Pool, slug: string): Promise<ResolvedTenant | null> {
  const { rows } = await pool.query<ResolvedTenant>('SELECT * FROM resolve_tenant($1)', [slug]);
  return rows[0] ?? null;
}

/** Postgres error code, unwrapping Drizzle's wrapper error. */
export function pgCode(e: unknown): string | undefined {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.cause?.code ?? err?.code;
}
