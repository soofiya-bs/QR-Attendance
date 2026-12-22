import { describe, expect, it } from 'vitest';
import { harness, PASSWORD, rnd } from './harness.ts';

const h = await harness();
const { call } = h;

describe('sign-up', () => {
  it('blocks login until the email is confirmed, then starts the trial', async () => {
    const slug = `t-${rnd()}`;
    const email = `Owner@${slug}.TEST`;
    const lower = email.toLowerCase();
    expect((await call('GET', null, `/api/signup/address/${slug}`)).json).toEqual({ available: true });
    const s = await call('POST', null, '/api/signup', { body: { institutionName: 'My College', slug, name: 'Asha', email, password: PASSWORD } });
    expect(s.status).toBe(201);
    expect(s.json.url).toBe(`http://${slug}.localhost:3000/login`);
    expect((await call('GET', null, `/api/signup/address/${slug}`)).json).toEqual({ available: false, reason: 'taken' });

    const early = await call('POST', slug, '/api/auth/login', { body: { email, password: PASSWORD } });
    expect([early.status, early.json.error.code]).toEqual([403, 'email_unverified']);

    const { token } = (await h.linkFor(slug, lower))!;
    const v = await call('POST', slug, '/api/auth/verify-email', { body: { token } });
    expect(v.status).toBe(200);
    const me = (await call('GET', slug, '/api/auth/me', { cookie: v.cookie })).json;
    expect(me.user).toMatchObject({ email: lower, roles: [{ role: 'owner', branchId: null }] });
    const days = (Date.parse(me.tenant.trialEndsAt) - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);
    expect((await call('POST', slug, '/api/auth/verify-email', { body: { token } })).json.error.code).toBe('link_invalid');
  });

  it('refuses taken and reserved addresses and weak input', async () => {
    const a = await h.institution();
    const body = { institutionName: 'Copy', slug: a.slug, name: 'X', email: 'x@y.test', password: PASSWORD };
    expect((await call('POST', null, '/api/signup', { body })).json.error.code).toBe('address_taken');
    expect((await call('POST', null, '/api/signup', { body: { ...body, slug: 'admin' } })).json.error.fields.slug).toBeTruthy();
    const weak = await call('POST', null, '/api/signup', { body: { ...body, slug: `t-${rnd()}`, password: 'short', email: 'nope' } });
    expect(Object.keys(weak.json.error.fields).sort()).toEqual(['email', 'password']);
  });

  it('gives one address to only one of two simultaneous sign-ups', async () => {
    const slug = `t-${rnd()}`;
    const body = { institutionName: 'Race', slug, name: 'X', email: 'x@y.test', password: PASSWORD };
    const r = await Promise.all([1, 2, 3].map(() => call('POST', null, '/api/signup', { body })));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409]);
  });
});

describe('login', () => {
  it('logs in, sets a protected cookie and logs out', async () => {
    const a = await h.institution();
    const r = await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: PASSWORD } });
    expect(r.status).toBe(200);
    expect(r.raw.headers['set-cookie']).toMatch(/HttpOnly.*SameSite=Lax/);
    expect((await call('POST', a.slug, '/api/auth/logout', { cookie: r.cookie })).status).toBe(200);
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: r.cookie })).status).toBe(401);
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: a.cookie })).status).toBe(200);
  });

  it('answers the same for a wrong password and an unknown email', async () => {
    const a = await h.institution();
    const x = await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: 'wrong' } });
    const y = await call('POST', a.slug, '/api/auth/login', { body: { email: 'nobody@x.test', password: 'wrong' } });
    expect(x.status).toBe(401);
    expect(x.json).toEqual(y.json);
  });

  it('locks one account after repeated failures without locking others', async () => {
    const a = await h.institution();
    const m = await h.member(a, 'admin');
    for (let i = 0; i < 8; i++) expect((await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: 'wrong' } })).status).toBe(401);
    expect((await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: PASSWORD } })).status).toBe(429);
    expect((await call('POST', a.slug, '/api/auth/login', { body: { email: m.email, password: PASSWORD } })).status).toBe(200);
  });

  it('refuses expired sessions', async () => {
    const a = await h.institution();
    await h.owner.query(`UPDATE auth_sessions SET expires_at = now() - interval '1 second' WHERE tenant_id = (SELECT id FROM tenants WHERE slug = $1)`, [a.slug]);
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: a.cookie })).status).toBe(401);
  });
});

describe('passwords', () => {
  it('resets by email and signs out every device', async () => {
    const a = await h.institution();
    expect((await call('POST', a.slug, '/api/auth/forgot-password', { body: { email: 'nobody@x.test' } })).json).toEqual({ ok: true });
    await call('POST', a.slug, '/api/auth/forgot-password', { body: { email: a.email } });
    const old = (await h.linkFor(a.slug, a.email))!;
    await call('POST', a.slug, '/api/auth/forgot-password', { body: { email: a.email } });
    const fresh = (await h.linkFor(a.slug, a.email))!;
    const password = 'a brand new password';
    expect((await call('POST', a.slug, '/api/auth/reset-password', { body: { token: old.token, password } })).status).toBe(400);
    expect((await call('POST', a.slug, '/api/auth/verify-email', { body: { token: fresh.token } })).status).toBe(400);
    expect((await call('POST', a.slug, '/api/auth/reset-password', { body: { token: fresh.token, password } })).status).toBe(200);
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: a.cookie })).status).toBe(401);
    expect((await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: PASSWORD } })).status).toBe(401);
    expect((await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password } })).status).toBe(200);
  });

  it('refuses an expired link', async () => {
    const a = await h.institution();
    await call('POST', a.slug, '/api/auth/forgot-password', { body: { email: a.email } });
    const { token } = (await h.linkFor(a.slug, a.email))!;
    await h.owner.query(`UPDATE auth_tokens SET expires_at = now() - interval '1 second' WHERE purpose = 'reset_password' AND tenant_id = (SELECT id FROM tenants WHERE slug = $1)`, [a.slug]);
    expect((await call('POST', a.slug, '/api/auth/reset-password', { body: { token, password: PASSWORD } })).json.error.code).toBe('link_invalid');
  });

  it('changes a password while keeping only the current device signed in', async () => {
    const a = await h.institution();
    const other = (await call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: PASSWORD } })).cookie;
    const body = { current: PASSWORD, password: 'another good password' };
    expect((await call('POST', a.slug, '/api/auth/change-password', { cookie: a.cookie, body: { ...body, current: 'wrong' } })).status).toBe(400);
    expect((await call('POST', a.slug, '/api/auth/change-password', { cookie: a.cookie, body })).status).toBe(200);
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: a.cookie })).status).toBe(200);
    expect((await call('GET', a.slug, '/api/auth/me', { cookie: other })).status).toBe(401);
  });
});

describe('request origin', () => {
  it('refuses writes from other sites or without an origin', async () => {
    const a = await h.institution();
    const o = { cookie: a.cookie, body: { name: 'X' } };
    for (const origin of ['http://evil.test', 'http://other.localhost:3000', null]) {
      expect((await call('POST', a.slug, '/api/branches', { ...o, origin })).json.error.code).toBe('bad_origin');
    }
  });
});
