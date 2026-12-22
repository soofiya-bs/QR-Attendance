import { createPool } from '@att/db';
import { Redis } from 'ioredis';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { Codes, scanMessage } from '../../apps/api/src/crypto-codes.ts';
import pg from 'pg';
import { afterAll } from 'vitest';
import { buildApp } from '../../apps/api/src/app.ts';
import type { RouteOptions } from 'fastify';

export const PASSWORD = 'correct horse battery';
export const SECRET = 'test-secret-test-secret-test-secret';
export const codes = new Codes(SECRET);
/** Stands in for the key a phone's browser creates. */
export function phone() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  return { key: { x: x!, y: y! }, sign: (code: string) => sign('sha256', Buffer.from(scanMessage(code)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
}
export type Phone = ReturnType<typeof phone>;
export const rnd = () => randomBytes(5).toString('hex');

export async function harness(connections = 5) {
  const pool = createPool('att_app', process.env.DB_APP_PASSWORD, undefined, connections);
  const workerPool = createPool('att_worker', process.env.DB_WORKER_PASSWORD, undefined, 2);
  const owner = createPool('att_owner', process.env.DB_OWNER_PASSWORD, undefined, 2);
  const redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 1, keyPrefix: `test:${rnd()}:` });
  const deps = { config: { rootUrl: new URL('http://localhost:3000'), cookieSecure: false, signupsPerHour: 1000, logger: false, appSecret: SECRET }, pool, redis };
  const app = await buildApp(deps);
  await app.ready();
  afterAll(async () => {
    await app.close();
    await Promise.all([pool.end(), workerPool.end(), owner.end()]);
    redis.disconnect();
  });

  async function call(method: string, slug: string | null, url: string, o: { body?: unknown; cookie?: string; origin?: string | null; headers?: Record<string, string> } = {}) {
    const host = slug ? `${slug}.localhost:3000` : 'localhost:3000';
    const headers: Record<string, string> = { host, ...o.headers };
    if (o.origin !== null) headers.origin = o.origin ?? `http://${host}`;
    if (o.cookie) headers.cookie = o.cookie;
    const res = await app.inject({ method: method as 'GET', url, headers, ...(o.body !== undefined && { payload: o.body as object }) });
    const set = res.cookies.find((c) => /att_(session|student)$/.test(c.name));
    let json: any = null;
    try { json = res.json(); } catch {}
    return { status: res.statusCode, json, cookie: set?.value ? `${set.name}=${set.value}` : undefined, raw: res };
  }

  /** The newest link emailed to someone, read as the database owner (the app itself cannot). */
  async function linkFor(slug: string, email: string) {
    const { rows } = await owner.query<{ payload: { link: string }; template: string }>(
      `SELECT o.payload, o.template FROM email_outbox o JOIN tenants t ON t.id = o.tenant_id WHERE t.slug = $1 AND o.to_email = $2 ORDER BY o.id DESC LIMIT 1`,
      [slug, email],
    );
    return rows[0] && { template: rows[0].template, token: rows[0].payload.link.split('#token=')[1]! };
  }

  async function institution() {
    const slug = `t-${rnd()}`;
    const email = `owner@${slug}.test`;
    const s = await call('POST', null, '/api/signup', { body: { institutionName: `Institution ${slug}`, slug, name: 'Test Owner', email, password: PASSWORD } });
    if (s.status !== 201) throw new Error(`Sign-up failed: ${s.raw.body}`);
    const v = await call('POST', slug, '/api/auth/verify-email', { body: { token: (await linkFor(slug, email))!.token } });
    return { slug, email, cookie: v.cookie! };
  }

  async function member(inst: { slug: string; cookie: string }, role: string, branchId: string | null = null) {
    const email = `${role}-${rnd()}@${inst.slug}.test`;
    const inv = await call('POST', inst.slug, '/api/users/invite', { cookie: inst.cookie, body: { name: `Test ${role}`, email, role, branchId } });
    if (inv.status !== 201) throw new Error(`Invite failed: ${inv.raw.body}`);
    const acc = await call('POST', inst.slug, '/api/auth/accept-invite', { body: { token: (await linkFor(inst.slug, email))!.token, password: PASSWORD } });
    return { id: inv.json.id as string, email, cookie: acc.cookie! };
  }

  async function branch(inst: { slug: string; cookie: string }, name = `Branch ${rnd()}`) {
    const r = await call('POST', inst.slug, '/api/branches', { cookie: inst.cookie, body: { name } });
    return r.json.branch.id as string;
  }

  /** An institution with one branch, one batch and `n` students imported through the API. */
  async function school(n = 2) {
    const inst = await institution();
    const branchId = await branch(inst, 'Main');
    const rows = Array.from({ length: n }, (_, i) => ({ roll_no: `R${String(i + 1).padStart(4, '0')}`, name: `Student ${i + 1}`, branch: 'main', course: 'Python', batch: 'Batch A', email: '', phone: '' }));
    const imp = await call('POST', inst.slug, '/api/import/students', { cookie: inst.cookie, body: { commit: true, rows } });
    if (!imp.json.committed) throw new Error(`Import failed: ${imp.raw.body}`);
    const batch = (await call('GET', inst.slug, '/api/batches', { cookie: inst.cookie })).json.batches[0];
    const list = (await call('GET', inst.slug, '/api/students?limit=200', { cookie: inst.cookie })).json.students as { id: string; rollNo: string }[];
    return { ...inst, branchId, batchId: batch.id as string, courseId: batch.courseId as string, codes: imp.json.codes as { rollNo: string; code: string }[], students: list };
  }
  type School = Awaited<ReturnType<typeof school>>;

  async function student(s: School, i = 0, device = phone()) {
    const c = s.codes[i]!;
    const r = await call('POST', s.slug, '/api/student/activate', { body: { rollNo: c.rollNo, code: c.code, password: PASSWORD, device: device.key } });
    if (r.status !== 200) throw new Error(`Activation failed: ${r.raw.body}`);
    return { id: s.students[i]!.id, rollNo: c.rollNo, cookie: r.cookie!, device };
  }
  async function start(s: School, o: { batchId?: string; cookie?: string; windowMinutes?: number } = {}) {
    const r = await call('POST', s.slug, '/api/sessions', { cookie: o.cookie ?? s.cookie, body: { batchId: o.batchId ?? s.batchId, windowMinutes: o.windowMinutes } });
    if (r.status !== 201) throw new Error(`Start failed: ${r.raw.body}`);
    return r.json.id as string;
  }
  const codeNow = async (s: { slug: string; cookie: string }, sessionId: string) => ((await call('GET', s.slug, `/api/sessions/${sessionId}/live`, { cookie: s.cookie })).json.code.url as string).split('/m/')[1]!;
  const scan = async (s: { slug: string }, st: { cookie: string; device: Phone }, code: string, signature = st.device.sign(code)) =>
    (await call('POST', s.slug, '/api/student/scan', { cookie: st.cookie, body: { code, signature } })).json;

  return { school, student, start, codeNow, scan, deps, app, pool, workerPool, owner, redis, call, linkFor, institution, member, branch };
}
export type { RouteOptions, pg };
