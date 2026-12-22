import { schema, withTenant } from '@att/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { harness, type RouteOptions } from './harness.ts';

const h = await harness();
const { call } = h;
type Inst = Awaited<ReturnType<typeof h.institution>>;
let a: Inst, b: Inst;
let ids: { tenant: string; branch: string; user: string; course: string; batch: string; student: string; session: string };
let aTenant: string;

beforeAll(async () => {
  [a, b] = await Promise.all([h.institution(), h.school()]);
  const sb = b as Awaited<ReturnType<typeof h.school>>;
  const branch = sb.branchId;
  const session = await h.start(sb);
  const user = (await h.member(b, 'trainer', branch)).id;
  const { rows } = await h.owner.query('SELECT id, slug FROM tenants WHERE slug = ANY($1)', [[a.slug, b.slug]]);
  ids = { tenant: rows.find((r) => r.slug === b.slug).id, branch, user, course: sb.courseId, batch: sb.batchId, student: sb.students[0]!.id, session };
  aTenant = rows.find((r) => r.slug === a.slug).id;
});

/** Every route the server knows, read from its own OpenAPI document. */
function apiRoutes() {
  const doc = h.app.swagger() as { paths: Record<string, Record<string, unknown>> };
  return Object.entries(doc.paths).flatMap(([url, methods]) => Object.keys(methods).map((m) => ({ method: m.toUpperCase(), url })));
}
// Adding a route that works without login means consciously adding it here.
const NO_LOGIN = [
  'GET /api/signup/address/{slug}', 'POST /api/signup', 'GET /api/tenant', 'POST /api/auth/login', 'POST /api/auth/verify-email',
  'POST /api/auth/resend-verification', 'POST /api/auth/forgot-password', 'POST /api/auth/reset-password', 'POST /api/auth/accept-invite',
  'POST /api/student/activate', 'POST /api/student/login',
];

describe('routes', () => {
  it('refuses a login from another institution on every protected route', async () => {
    const guarded = apiRoutes().filter((r) => !NO_LOGIN.includes(`${r.method} ${r.url}`));
    expect(guarded.length).toBeGreaterThan(12);
    for (const r of guarded) {
      const url = r.url.replace(/\{\w+\}/g, randomUUID());
      const body = r.method === 'GET' ? undefined : {};
      expect((await call(r.method, b.slug, url, { cookie: a.cookie, body })).status, `${r.method} ${r.url} with another institution's login`).toBe(401);
      expect((await call(r.method, b.slug, url, { body })).status, `${r.method} ${r.url} without login`).toBe(401);
    }
  });

  it("treats another institution's ids as missing", async () => {
    const o = { cookie: a.cookie };
    // One entry for every route that takes an id. A new route without an entry fails this test.
    const why = { reason: 'Testing' };
    const bodies: Record<string, unknown> = {
      'PATCH /api/branches/{id}': { name: 'Stolen' }, 'POST /api/branches/{id}/archive': {},
      'PUT /api/users/{id}/role': { role: 'trainer' }, 'PUT /api/users/{id}/disabled': { disabled: true }, 'POST /api/users/{id}/resend-invite': {},
      'PATCH /api/courses/{id}': { name: 'Stolen' }, 'POST /api/courses/{id}/archive': {},
      'PATCH /api/batches/{id}': { name: 'Stolen' }, 'POST /api/batches/{id}/archive': {}, 'POST /api/batches/{id}/activation-codes': {},
      'PATCH /api/students/{id}': { name: 'Stolen', batchIds: [] }, 'PUT /api/students/{id}/disabled': { disabled: true },
      'POST /api/students/{id}/reset-device': why, 'POST /api/students/{id}/activation-code': {},
      'GET /api/sessions/{id}': undefined, 'GET /api/sessions/{id}/live': undefined, 'POST /api/sessions/{id}/close': {},
      'PUT /api/sessions/{id}/records/{studentId}': { status: 'present', ...why }, 'GET /api/sessions/{id}/records/{studentId}/changes': undefined,
    };
    const real = { branches: ids.branch, users: ids.user, courses: ids.course, batches: ids.batch, students: ids.student, sessions: ids.session };
    for (const r of apiRoutes().filter((r) => r.url.includes('{id}'))) {
      const name = `${r.method} ${r.url}`;
      expect(Object.keys(bodies), 'add this route to the list above').toContain(name);
      const id = real[r.url.split('/')[2] as keyof typeof real];
      expect((await call(r.method, a.slug, r.url.replace('{id}', id).replace('{studentId}', ids.student), { ...o, body: bodies[name] })).status, name).toBe(404);
    }
    const start = await call('POST', a.slug, '/api/sessions', { ...o, body: { batchId: ids.batch } });
    expect(start.status).toBe(404);
    const inv = await call('POST', a.slug, '/api/users/invite', { ...o, body: { name: 'N', email: 'n@x.test', role: 'trainer', branchId: ids.branch } });
    expect(inv.json.error.fields.branchId).toBeTruthy();
  });

  it('never lists another institution’s data', async () => {
    for (const url of ['/api/branches', '/api/users', '/api/audit-log', '/api/auth/me', '/api/courses', '/api/batches', '/api/students', '/api/sessions', '/api/rejected-scans', '/api/dashboard', '/api/feed']) {
      const text = (await call('GET', a.slug, url, { cookie: a.cookie })).raw.body;
      expect(text).toContain('{');
      for (const secret of [b.slug, ...Object.values(ids)]) expect(text, url).not.toContain(secret);
    }
  });

  it("does not accept another institution's emailed links", async () => {
    await call('POST', b.slug, '/api/auth/forgot-password', { body: { email: b.email } });
    const { token } = (await h.linkFor(b.slug, b.email))!;
    expect((await call('POST', a.slug, '/api/auth/reset-password', { body: { token, password: 'a long enough one' } })).status).toBe(400);
  });

  it('answers 404 on an address nobody uses', async () => {
    expect((await call('GET', 'nobody-here', '/api/tenant')).json.error.code).toBe('unknown_institution');
    expect((await call('GET', null, '/api/tenant')).status).toBe(404);
  });
});

describe('database', () => {
  it('protects every table with row-level security', async () => {
    const { rows } = await h.owner.query(`
      SELECT c.relname, c.relrowsecurity,
             EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) AS has_policy
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname <> 'schema_migrations'`);
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.filter((r) => !r.relrowsecurity || !r.has_policy)).toEqual([]);
  });

  it('gives the app no way around it', async () => {
    const { rows } = await h.owner.query(`SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ('att_app', 'att_worker') ORDER BY 1`);
    expect(rows).toEqual([
      { rolname: 'att_app', rolsuper: false, rolbypassrls: false },
      { rolname: 'att_worker', rolsuper: false, rolbypassrls: false },
    ]);
    const owned = await h.owner.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'att_owner'`);
    expect(owned.rows).toEqual([]);
  });

  it('returns nothing when no institution is set', async () => {
    for (const t of ['tenants', 'users', 'branches', 'role_assignments', 'auth_sessions', 'auth_tokens', 'audit_log', 'courses', 'batches', 'students', 'enrolments', 'device_bindings', 'student_sessions', 'attendance_sessions', 'session_roster', 'attendance_records', 'scan_attempts']) {
      expect((await h.pool.query(`SELECT 1 FROM ${t}`)).rowCount, t).toBe(0);
    }
  });

  it('blocks reading, changing and inserting across institutions with raw queries', async () => {
    await withTenant(h.pool, aTenant, async (tx) => {
      expect(await tx.select().from(schema.branches).where(eq(schema.branches.id, ids.branch))).toEqual([]);
      expect(await tx.update(schema.branches).set({ name: 'x' }).where(eq(schema.branches.id, ids.branch)).returning()).toEqual([]);
    });
    await expect(withTenant(h.pool, aTenant, (tx) => tx.insert(schema.branches).values({ tenantId: ids.tenant, name: 'x' }))).rejects.toMatchObject({ cause: { code: '42501' } });
    // Pointing one of our own rows at their branch fails too.
    const [me] = (await h.owner.query('SELECT id FROM users WHERE tenant_id = $1', [aTenant])).rows;
    await expect(
      withTenant(h.pool, aTenant, (tx) => tx.insert(schema.roleAssignments).values({ tenantId: aTenant, userId: me.id, role: 'trainer', branchId: ids.branch })),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
  });

  it('does not leak the institution to the next user of a pooled connection', async () => {
    for (let i = 0; i < 10; i++) {
      await withTenant(h.pool, aTenant, (tx) => tx.select().from(schema.users));
      expect((await h.pool.query('SELECT app_tenant_id() AS t')).rows[0].t).toBeNull();
    }
  });

  it('keeps the audit log append-only', async () => {
    for (const q of ["UPDATE audit_log SET action = 'x'", 'DELETE FROM audit_log', 'SELECT payload FROM email_outbox']) {
      await expect(h.pool.query(q)).rejects.toMatchObject({ code: '42501' });
    }
    await expect(h.workerPool.query('SELECT * FROM users')).rejects.toMatchObject({ code: '42501' });
  });
});
