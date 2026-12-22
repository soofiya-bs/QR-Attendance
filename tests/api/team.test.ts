import { describe, expect, it } from 'vitest';
import { harness, PASSWORD, rnd } from './harness.ts';

const h = await harness();
const { call } = h;

describe('branches', () => {
  it('creates, renames, refuses duplicates and archives', async () => {
    const a = await h.institution();
    const o = { cookie: a.cookie };
    const id = await h.branch(a, 'Main Campus');
    expect((await call('POST', a.slug, '/api/branches', { ...o, body: { name: 'main campus' } })).status).toBe(409);
    expect((await call('PATCH', a.slug, `/api/branches/${id}`, { ...o, body: { name: 'North', code: '' } })).json.branch).toMatchObject({ name: 'North', code: null });
    const m = await h.member(a, 'trainer', id);
    expect((await call('POST', a.slug, `/api/branches/${id}/archive`, o)).json.error.code).toBe('branch_in_use');
    const id2 = await h.branch(a, 'South');
    await call('PUT', a.slug, `/api/users/${m.id}/role`, { ...o, body: { role: 'trainer', branchId: id2 } });
    expect((await call('POST', a.slug, `/api/branches/${id}/archive`, o)).status).toBe(200);
    expect((await call('GET', a.slug, '/api/branches', o)).json.branches.map((b: any) => b.name)).toEqual(['South']);
    expect((await call('POST', a.slug, '/api/branches', { ...o, body: { name: 'North' } })).status).toBe(201);
  });
});

describe('roles', () => {
  it('limits a branch admin to their own branch', async () => {
    const a = await h.institution();
    const [b1, b2] = [await h.branch(a), await h.branch(a)];
    const ba = await h.member(a, 'branch_admin', b1);
    const t2 = await h.member(a, 'trainer', b2);
    const o = { cookie: ba.cookie };
    expect((await call('GET', a.slug, '/api/branches', o)).json.branches.map((b: any) => b.id)).toEqual([b1]);
    expect((await call('GET', a.slug, '/api/users', o)).json.users.map((u: any) => u.id)).toEqual([ba.id]);
    expect((await call('PATCH', a.slug, `/api/branches/${b2}`, { ...o, body: { name: 'X' } })).status).toBe(403);
    expect((await call('PUT', a.slug, `/api/users/${t2.id}/disabled`, { ...o, body: { disabled: true } })).status).toBe(403);
    const inv = (role: string, branchId: string | null) => call('POST', a.slug, '/api/users/invite', { ...o, body: { name: 'N', email: `${rnd()}@x.test`, role, branchId } });
    expect((await inv('trainer', b1)).status).toBe(201);
    expect((await inv('trainer', b2)).status).toBe(403);
    expect((await inv('admin', null)).status).toBe(403);
    for (const [m, url] of [['POST', '/api/branches'], ['GET', '/api/audit-log'], ['PATCH', '/api/tenant']] as const) {
      expect((await call(m, a.slug, url, { ...o, body: m === 'GET' ? undefined : { name: 'Name' } })).status).toBe(403);
    }
  });

  it('stops admins touching owners and trainers touching anyone', async () => {
    const a = await h.institution();
    const admin = await h.member(a, 'admin');
    const owner2 = await h.member(a, 'owner');
    const trainer = await h.member(a, 'trainer');
    const put = (cookie: string, id: string, role: string) => call('PUT', a.slug, `/api/users/${id}/role`, { cookie, body: { role } });
    expect((await put(admin.cookie, owner2.id, 'trainer')).status).toBe(403);
    expect((await put(admin.cookie, trainer.id, 'owner')).status).toBe(403);
    expect((await put(admin.cookie, admin.id, 'admin')).json.error.code).toBe('cannot_change_self');
    expect((await put(trainer.cookie, admin.id, 'trainer')).status).toBe(403);
    expect((await call('GET', a.slug, '/api/users', { cookie: trainer.cookie })).status).toBe(403);
  });

  it('applies role changes and disabling immediately', async () => {
    const a = await h.institution();
    const m = await h.member(a, 'admin');
    expect((await call('GET', a.slug, '/api/users', { cookie: m.cookie })).status).toBe(200);
    await call('PUT', a.slug, `/api/users/${m.id}/role`, { cookie: a.cookie, body: { role: 'trainer' } });
    expect((await call('GET', a.slug, '/api/users', { cookie: m.cookie })).status).toBe(403);
    await call('PUT', a.slug, `/api/users/${m.id}/disabled`, { cookie: a.cookie, body: { disabled: true } });
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: m.cookie })).status).toBe(401);
    expect((await call('POST', a.slug, '/api/auth/login', { body: { email: m.email, password: PASSWORD } })).status).toBe(401);
  });

  it('always keeps one owner, even when two owners remove each other at once', async () => {
    const a = await h.institution();
    const o2 = await h.member(a, 'owner');
    const me = (await call('GET', a.slug, '/api/auth/me', { cookie: a.cookie })).json.user.id;
    const r = await Promise.all([
      call('PUT', a.slug, `/api/users/${o2.id}/disabled`, { cookie: a.cookie, body: { disabled: true } }),
      call('PUT', a.slug, `/api/users/${me}/disabled`, { cookie: o2.cookie, body: { disabled: true } }),
    ]);
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    const { rows } = await h.owner.query(`SELECT count(*)::int n FROM users u JOIN role_assignments r ON r.user_id = u.id JOIN tenants t ON t.id = u.tenant_id WHERE t.slug = $1 AND r.role = 'owner' AND u.status = 'active'`, [a.slug]);
    expect(rows[0].n).toBe(1);
  });
});

describe('invitations', () => {
  it('replaces the old link when resent, and works once', async () => {
    const a = await h.institution();
    const email = `new@${a.slug}.test`;
    const body = { name: 'New', email, role: 'trainer' };
    const { id } = (await call('POST', a.slug, '/api/users/invite', { cookie: a.cookie, body })).json;
    expect((await call('POST', a.slug, '/api/users/invite', { cookie: a.cookie, body })).json.error.code).toBe('user_exists');
    const first = (await h.linkFor(a.slug, email))!.token;
    await call('POST', a.slug, `/api/users/${id}/resend-invite`, { cookie: a.cookie });
    const second = (await h.linkFor(a.slug, email))!.token;
    const accept = (token: string) => call('POST', a.slug, '/api/auth/accept-invite', { body: { token, password: PASSWORD } });
    expect((await accept(first)).status).toBe(400);
    expect((await accept(second)).status).toBe(200);
    expect((await accept(second)).status).toBe(400);
  });
});

describe('audit log', () => {
  it('records who did what, and pages through it', async () => {
    const a = await h.institution();
    await h.branch(a, 'Audited');
    const p1 = (await call('GET', a.slug, '/api/audit-log?limit=2', { cookie: a.cookie })).json;
    expect(p1.entries[0]).toMatchObject({ action: 'branch.created', actorName: 'Test Owner', targetName: 'Audited' });
    const p2 = (await call('GET', a.slug, `/api/audit-log?limit=2&before=${p1.next}`, { cookie: a.cookie })).json;
    expect(p2.entries.map((e: any) => e.action)).toEqual(['tenant.created']);
    expect(p2.next).toBeNull();
  });
});
