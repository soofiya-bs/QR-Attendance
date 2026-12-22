import { can, PERMISSIONS, type Me } from '@att/core';
import { schema, type Tx } from '@att/db';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sessionCookieName } from '../app.ts';
import { AppError } from '../errors.ts';
import { checkPassword, hashPassword, hashToken, newToken } from '../security.ts';
import { consumeToken, email, emailLink, password, type Routes } from './shared.ts';

const { users, authSessions, tenants } = schema;
const SESSION_DAYS = 14;
const TRIAL_DAYS = 14;
const token = z.string().min(20).max(100);
const badLink = () => new AppError(400, 'link_invalid', 'This link has expired or was already used.');

export const authRoutes: Routes = async (app, { config, limiter }) => {
  const cookieName = sessionCookieName(config);

  async function startSession(tx: Tx, req: FastifyRequest, reply: FastifyReply, userId: string) {
    const t = newToken();
    await tx.insert(authSessions).values({
      tenantId: req.tenant.id, userId, tokenHash: hashToken(t), ip: req.ip,
      userAgent: req.headers['user-agent']?.slice(0, 300), expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000),
    });
    await tx.update(users).set({ lastLoginAt: sql`now()` }).where(eq(users.id, userId));
    reply.setCookie(cookieName, t, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: SESSION_DAYS * 86400 });
  }

  app.post('/api/auth/login', {
    config: { access: 'tenant' },
    schema: { body: z.object({ email, password: z.string().min(1).max(200) }) },
  }, async (req, reply) => {
    const accountKey = `login:${req.tenant.id}:${req.body.email}`;
    // A whole campus can share one IP address, so the tight limit is per account.
    await limiter.hit(`login-ip:${req.ip}`, 600, 600);
    await limiter.hit(accountKey, 8, 600);

    const user = await req.db(async (tx) => (await tx.select().from(users).where(eq(users.email, req.body.email)))[0]);
    // Checked outside the transaction: hashing is slow and must not hold a database connection.
    const ok = await checkPassword(req.body.password, user?.passwordHash);
    if (!user || !ok || user.status !== 'active') {
      await req.db((tx) => req.audit(tx, 'auth.login_failed', user && { type: 'user', id: user.id }));
      throw new AppError(401, 'wrong_credentials', 'Wrong email or password.');
    }
    if (!user.emailVerifiedAt) throw new AppError(403, 'email_unverified', 'Please confirm your email first. Check your inbox for the link.');
    await limiter.clear(accountKey);
    await req.db(async (tx) => {
      await startSession(tx, req, reply, user.id);
      await req.audit(tx, 'auth.login', { type: 'user', id: user.id }, {}, user.id);
    });
    return { ok: true };
  });

  app.post('/api/auth/logout', { config: { access: 'user' } }, async (req, reply) => {
    await req.db((tx) => tx.delete(authSessions).where(eq(authSessions.id, req.actor.sessionId)));
    reply.clearCookie(cookieName, { path: '/', secure: config.cookieSecure });
    return { ok: true };
  });

  app.get('/api/auth/me', { config: { access: 'user' } }, async (req): Promise<Me> => {
    const { id, name, email, roles } = req.actor;
    const [t] = await req.db((tx) => tx.select().from(tenants));
    return {
      user: { id, name, email, roles },
      permissions: PERMISSIONS.filter((p) => can(roles, p)),
      tenant: { slug: t!.slug, name: t!.name, timezone: t!.timezone, createdAt: t!.createdAt.toISOString(), trialEndsAt: t!.trialEndsAt?.toISOString() ?? null, windowMinutes: t!.windowMinutes, maxWindowMinutes: t!.maxWindowMinutes, rotateSeconds: t!.rotateSeconds },
    };
  });

  app.post('/api/auth/verify-email', { config: { access: 'tenant' }, schema: { body: z.object({ token }) } }, async (req, reply) => {
    await req.db(async (tx) => {
      const userId = await consumeToken(tx, req.body.token, 'verify_email');
      if (!userId) throw badLink();
      const [u] = await tx.update(users).set({ emailVerifiedAt: sql`now()` }).where(and(eq(users.id, userId), eq(users.status, 'active'))).returning();
      if (!u) throw badLink();
      // The trial starts when the owner confirms, not while the email waits in an inbox.
      await tx.update(tenants).set({ status: 'active', trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86400_000) }).where(eq(tenants.status, 'pending'));
      await startSession(tx, req, reply, userId);
      await req.audit(tx, 'auth.email_verified', { type: 'user', id: userId }, {}, userId);
    });
    return { ok: true };
  });

  // The next two always answer the same way, so they cannot be used to find out who has an account.
  app.post('/api/auth/resend-verification', { config: { access: 'tenant' }, schema: { body: z.object({ email }) } }, async (req) => {
    await limiter.hit(`mail:${req.tenant.id}:${req.body.email}`, 5, 3600);
    await req.db(async (tx) => {
      const [u] = await tx.select().from(users).where(and(eq(users.email, req.body.email), eq(users.status, 'active'), isNull(users.emailVerifiedAt)));
      if (u) await emailLink(tx, config, req.tenant, u, 'verify_email');
    });
    return { ok: true };
  });

  app.post('/api/auth/forgot-password', { config: { access: 'tenant' }, schema: { body: z.object({ email }) } }, async (req) => {
    await limiter.hit(`mail:${req.tenant.id}:${req.body.email}`, 5, 3600);
    await req.db(async (tx) => {
      const [u] = await tx.select().from(users).where(and(eq(users.email, req.body.email), eq(users.status, 'active')));
      if (u) await emailLink(tx, config, req.tenant, u, 'reset_password');
    });
    return { ok: true };
  });

  app.post('/api/auth/reset-password', { config: { access: 'tenant' }, schema: { body: z.object({ token, password }) } }, async (req) => {
    const passwordHash = await hashPassword(req.body.password);
    const userEmail = await req.db(async (tx) => {
      const userId = await consumeToken(tx, req.body.token, 'reset_password');
      if (!userId) throw badLink();
      const [u] = await tx.update(users).set({ passwordHash }).where(and(eq(users.id, userId), eq(users.status, 'active'))).returning();
      if (!u) throw badLink();
      await tx.delete(authSessions).where(eq(authSessions.userId, userId)); // sign out everywhere
      await req.audit(tx, 'auth.password_reset', { type: 'user', id: userId }, {}, userId);
      return u.email;
    });
    await limiter.clear(`login:${req.tenant.id}:${userEmail}`);
    return { ok: true };
  });

  app.post('/api/auth/change-password', {
    config: { access: 'user' },
    schema: { body: z.object({ current: z.string().max(200), password }) },
  }, async (req) => {
    await limiter.hit(`change-pw:${req.actor.id}`, 8, 600);
    const [u] = await req.db((tx) => tx.select().from(users).where(eq(users.id, req.actor.id)));
    if (!(await checkPassword(req.body.current, u?.passwordHash))) {
      throw new AppError(400, 'wrong_password', 'Your current password is wrong.', { current: 'Wrong password' });
    }
    const passwordHash = await hashPassword(req.body.password);
    await req.db(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, req.actor.id));
      await tx.delete(authSessions).where(and(eq(authSessions.userId, req.actor.id), ne(authSessions.id, req.actor.sessionId)));
      await req.audit(tx, 'auth.password_changed', { type: 'user', id: req.actor.id });
    });
    return { ok: true };
  });

  app.post('/api/auth/accept-invite', { config: { access: 'tenant' }, schema: { body: z.object({ token, password }) } }, async (req, reply) => {
    const passwordHash = await hashPassword(req.body.password);
    await req.db(async (tx) => {
      const userId = await consumeToken(tx, req.body.token, 'invite');
      if (!userId) throw badLink();
      const [u] = await tx
        .update(users)
        .set({ passwordHash, status: 'active', emailVerifiedAt: sql`now()` })
        .where(and(eq(users.id, userId), eq(users.status, 'invited')))
        .returning();
      if (!u) throw badLink();
      await startSession(tx, req, reply, userId);
      await req.audit(tx, 'user.joined', { type: 'user', id: userId }, {}, userId);
    });
    return { ok: true };
  });
};
