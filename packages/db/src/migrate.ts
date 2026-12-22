import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { dbTarget, type DbTarget } from './index.ts';

export interface MigrateOptions {
  target?: DbTarget;
  ownerPassword?: string;
  appPassword?: string;
  workerPassword?: string;
  dir: string;
}

export async function migrate(o: MigrateOptions): Promise<string[]> {
  const { ownerPassword = process.env.DB_OWNER_PASSWORD, appPassword = process.env.DB_APP_PASSWORD, workerPassword = process.env.DB_WORKER_PASSWORD } = o;
  if (!ownerPassword || !appPassword || !workerPassword) throw new Error('Missing database passwords. Run "npm run setup".');
  const db = new pg.Client({ ...(o.target ?? dbTarget()), user: 'att_owner', password: ownerPassword });
  await db.connect();
  const applied: string[] = [];
  try {
    await db.query('SELECT pg_advisory_lock(727274)'); // one migrator at a time
    for (const [role, password] of [['att_app', appPassword], ['att_worker', workerPassword]] as const) {
      const exists = await db.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
      const verb = exists.rowCount ? 'ALTER' : 'CREATE';
      await db.query(`${verb} ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${pg.escapeLiteral(password)}`);
      await db.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    }
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const { rows } = await db.query<{ name: string; checksum: string }>('SELECT name, checksum FROM schema_migrations');
    const done = new Map(rows.map((r) => [r.name, r.checksum]));
    for (const name of readdirSync(o.dir).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = readFileSync(join(o.dir, name), 'utf8').replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (done.has(name)) {
        if (done.get(name) !== checksum) throw new Error(`${name} was changed after it was applied. Add a new migration instead.`);
        continue;
      }
      await db.query('BEGIN');
      try {
        await db.query(sql);
        await db.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [name, checksum]);
        await db.query('COMMIT');
      } catch (e) {
        await db.query('ROLLBACK');
        throw new Error(`Migration ${name} failed: ${(e as Error).message}`, { cause: e });
      }
      applied.push(name);
    }
  } finally {
    await db.end();
  }
  return applied;
}
