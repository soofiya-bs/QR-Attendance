import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { can, slugFromHost, type Permission, type RoleGrant } from '@att/core';
import { resolveTenant, schema, withTenant, type ResolvedTenant, type Tx } from '@att/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import Fastify, { type FastifyRequest } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import type { Config } from './config.ts';
import { Codes } from './crypto-codes.ts';
import { AppError, forbidden, notFound } from './errors.ts';
import { Events } from './events.ts';
import { authRoutes } from './routes/auth.ts';
import { branchRoutes } from './routes/branches.ts';
import { classRoutes } from './routes/classes.ts';
import { sessionRoutes } from './routes/sessions.ts';
import { signupRoutes } from './routes/signup.ts';
import { studentAppRoutes } from './routes/student-app.ts';
import { studentRoutes } from './routes/students.ts';
import { tenantRoutes } from './routes/tenant.ts';
import { userRoutes } from './routes/users.ts';
import { hashToken, RateLimiter } from './security.ts';

/**
 * Who may call a route. Every route must declare one; startup fails otherwise.
 * - open:   no institution, no login (health checks, sign-up)
 * - tenant: on an institution's subdomain, before login
 * - user:   staff logged in to that institution
 * - student: a student logged in to that institution, never interchangeable with staff
 */
export type Access = 'open' | 'tenant' | 'user' | 'student';

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
    permission?: Permission;
  }
  interface FastifyRequest {
    tenant: ResolvedTenant;
    actor: { id: string; sessionId: string; name: string; email: string; roles: RoleGrant[] };
    student: { id: string; sessionId: string; name: string; rollNo: string };
    /** One transaction, limited to the current institution by RLS. */
    db<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
    audit(tx: Tx, action: string, target?: { type: string; id: string }, metadata?: Record<string, unknown>, actorId?: string): Promise<void>;
  }
}

export interface Deps {
  config: Config;
  pool: pg.Pool;
  redis: Redis;
}
export interface RouteDeps extends Deps {
  limiter: RateLimiter;
  codes: Codes;
  events: Events;
}

export async function buildApp(deps: Deps) {
  const { config, pool, redis } = deps;
  const app = Fastify({
    // Exactly one proxy (our own web server or load balancer) sits in front of this process.
    trustProxy: (_address, hop) => hop === 0,
    bodyLimit: 256 * 1024,
    logger: config.logger && { redact: ['req.headers.cookie', 'req.headers.authorization'] },
  }).withTypeProvider<ZodTypeProvider>();
  const limiter = new RateLimiter(redis);

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  await app.register(cookie);
  await app.register(swagger, {
    openapi: { info: { title: 'SBS Attendance API', version: '0.1.0', description: 'Internal API used by the web app. Public API keys arrive in Phase 5.' } },
    transform: jsonSchemaTransform,
  });

  app.addHook('onRoute', (r) => {
    if (r.url.startsWith('/api/docs')) r.config = { ...r.config, access: 'open' };
    if (!r.config?.access) throw new Error(`Route ${String(r.method)} ${r.url} does not declare who may use it.`);
    if (r.config.permission && r.config.access !== 'user') throw new Error(`Route ${r.url} needs login to check a permission.`);
  });

  app.decorateRequest('tenant', null as never);
  app.decorateRequest('actor', null as never);
  app.decorateRequest('student', null as never);
  app.decorateRequest('db', function <T>(this: FastifyRequest, fn: (tx: Tx) => Promise<T>) {
    return withTenant(pool, this.tenant.id, fn);
  });
  app.decorateRequest('audit', async function (this: FastifyRequest, tx, action, target, metadata = {}, actorId) {
    await tx.insert(schema.auditLog).values({
      tenantId: this.tenant.id,
      actorUserId: actorId ?? this.actor?.id ?? null,
      action,
      targetType: target?.type,
      targetId: target?.id,
      metadata,
      ip: this.ip,
    });
  });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store');
    const { access, permission } = req.routeOptions.config;

    // Browsers always send Origin on writes. Requiring our own host blocks cross-site requests.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      let origin: string | null = null;
      try {
        origin = new URL(req.headers.origin ?? '').host;
      } catch {}
      if (origin !== req.host) throw new AppError(403, 'bad_origin', 'This request came from another site.');
    }
    if (access === 'open' || !access) return;

    const slug = slugFromHost(req.host, config.rootUrl.host);
    const tenant = slug ? await resolveTenant(pool, slug) : null;
    if (!tenant) throw new AppError(404, 'unknown_institution', 'No institution uses this address.');
    if (tenant.status === 'suspended') throw new AppError(403, 'institution_suspended', 'This institution is suspended. Contact support.');
    req.tenant = tenant;
    if (access === 'tenant') return;

    if (access === 'student') {
      const t = req.cookies[studentCookieName(config)];
      const student = t ? await req.db((tx) => findStudent(tx, hashToken(t))) : null;
      if (!student) throw new AppError(401, 'not_logged_in', 'Please log in.');
      req.student = student;
      return;
    }
    const token = req.cookies[sessionCookieName(config)];
    // Looked up inside this institution only, so a cookie from another one finds nothing.
    const actor = token ? await req.db((tx) => findActor(tx, hashToken(token))) : null;
    if (!actor) throw new AppError(401, 'not_logged_in', 'Please log in.');
    req.actor = actor;
    if (permission && !can(actor.roles, permission)) throw forbidden();
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, fields: err.fields } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const fields: Record<string, string> = {};
      for (const v of err.validation) fields[v.instancePath.replace(/^\//, '').replaceAll('/', '.') || 'form'] ??= v.message ?? 'Invalid value';
      return reply.status(400).send({ error: { code: 'invalid_input', message: 'Please check the highlighted fields.', fields } });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return reply.status(status).send({ error: { code: 'bad_request', message: 'The request could not be read.' } });
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'server_error', message: 'Something went wrong on our side. Please try again.' } });
  });
  app.setNotFoundHandler(() => {
    throw notFound();
  });

  app.get('/healthz', { config: { access: 'open' }, schema: { hide: true } }, async () => ({ ok: true }));
  app.get('/readyz', { config: { access: 'open' }, schema: { hide: true } }, async () => {
    await pool.query('SELECT 1'); // Redis is optional: rate limits fall back to memory
    return { ok: true };
  });

  const events = new Events(redis);
  app.addHook('onClose', async () => events.close());
  const d: RouteDeps = { ...deps, limiter, events, codes: new Codes(config.appSecret) };
  await app.register(signupRoutes, d);
  await app.register(authRoutes, d);
  await app.register(tenantRoutes, d);
  await app.register(branchRoutes, d);
  await app.register(userRoutes, d);
  await app.register(classRoutes, d);
  await app.register(studentRoutes, d);
  await app.register(sessionRoutes, d);
  await app.register(studentAppRoutes, d);
  await app.register(swaggerUi, { routePrefix: '/api/docs' });
  return app;
}

/** The __Host- prefix makes browsers refuse the cookie unless it is secure and tied to this exact subdomain. */
export const sessionCookieName = (c: Config) => (c.cookieSecure ? '__Host-att_session' : 'att_session');

export const studentCookieName = (c: Config) => (c.cookieSecure ? '__Host-att_student' : 'att_student');

async function findStudent(tx: Tx, tokenHash: string) {
  const { studentSessions: s, students: st } = schema;
  const [row] = await tx.select({ id: st.id, sessionId: s.id, name: st.name, rollNo: st.rollNo }).from(s).innerJoin(st, eq(st.id, s.studentId))
    .where(and(eq(s.tokenHash, tokenHash), gt(s.expiresAt, sql`now()`), eq(st.status, 'active')));
  return row ?? null;
}

async function findActor(tx: Tx, tokenHash: string) {
  const { authSessions: s, users: u, roleAssignments: r } = schema;
  const [row] = await tx
    .select({ id: u.id, sessionId: s.id, name: u.name, email: u.email, lastSeenAt: s.lastSeenAt })
    .from(s)
    .innerJoin(u, eq(u.id, s.userId))
    .where(and(eq(s.tokenHash, tokenHash), gt(s.expiresAt, sql`now()`), eq(u.status, 'active')));
  if (!row) return null;
  if (Date.now() - row.lastSeenAt.getTime() > 5 * 60_000) {
    await tx.update(s).set({ lastSeenAt: sql`now()` }).where(eq(s.id, row.sessionId));
  }
  const roles = await tx.select({ role: r.role, branchId: r.branchId }).from(r).where(eq(r.userId, row.id));
  return { id: row.id, sessionId: row.sessionId, name: row.name, email: row.email, roles };
}
