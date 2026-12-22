import { canGrant, canManage, scopeOf, STAFF_ROLES, type Member, type RoleGrant } from '@att/core';
import { pgCode, schema, type Tx } from '@att/db';
import { and, asc, eq, exists, inArray, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, forbidden, notFound } from '../errors.ts';
import { email, emailLink, idParam, personName, type Routes } from './shared.ts';

const { users, roleAssignments: roles, branches, authSessions, tenants } = schema;

const grantShape = { role: z.enum(STAFF_ROLES), branchId: z.uuid().nullable().default(null) };
const checkGrant = (g: { role: string; branchId: string | null }, ctx: z.RefinementCtx) => {
  if (g.role === 'branch_admin' && !g.branchId) ctx.addIssue({ code: 'custom', path: ['branchId'], message: 'Choose a branch' });
  if ((g.role === 'owner' || g.role === 'admin') && g.branchId) ctx.addIssue({ code: 'custom', path: ['branchId'], message: 'This role covers all branches' });
};

async function requireBranch(tx: Tx, branchId: string | null) {
  if (!branchId) return;
  const [b] = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.id, branchId), isNull(branches.archivedAt)));
  if (!b) throw new AppError(400, 'invalid_input', 'Please check the highlighted fields.', { branchId: 'Choose a branch from the list' });
}

/** Loads a person the caller may change. Locking the institution row stops two requests removing the last two owners at once. */
async function loadManaged(tx: Tx, req: FastifyRequest, id: string) {
  await tx.select({ id: tenants.id }).from(tenants).for('update');
  const [user] = await tx.select().from(users).where(eq(users.id, id));
  if (!user) throw notFound('Person');
  const grants: RoleGrant[] = await tx.select({ role: roles.role, branchId: roles.branchId }).from(roles).where(eq(roles.userId, id));
  if (!canManage(req.actor.roles, grants)) throw forbidden();
  if (id === req.actor.id) throw new AppError(400, 'cannot_change_self', 'Ask another administrator to change your own access.');
  return { user, grants };
}

async function requireAnotherOwner(tx: Tx, grants: RoleGrant[], id: string) {
  if (!grants.some((g) => g.role === 'owner')) return;
  const owners = await tx.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.userId, users.id)).where(and(eq(roles.role, 'owner'), eq(users.status, 'active')));
  if (!owners.some((o) => o.id !== id)) throw new AppError(409, 'last_owner', 'An institution needs at least one active owner.');
}

export const userRoutes: Routes = async (app, { config, limiter }) => {
  app.get('/api/users', { config: { access: 'user', permission: 'user.read' } }, async (req): Promise<{ users: Member[] }> => {
    const scope = scopeOf(req.actor.roles, 'user.read');
    return req.db(async (tx) => {
      const inScope = scope === 'all' ? undefined : exists(tx.select({ id: roles.id }).from(roles).where(and(eq(roles.userId, users.id), inArray(roles.branchId, scope))));
      const people = await tx.select().from(users).where(inScope).orderBy(asc(users.name));
      const all = await tx.select({ userId: roles.userId, role: roles.role, branchId: roles.branchId }).from(roles);
      return {
        users: people.flatMap((u) => {
          const grants = all.filter((r) => r.userId === u.id);
          const main = grants[0];
          if (!main || main.role === 'student') return [];
          return [{
            id: u.id, name: u.name, email: u.email, status: u.status, role: main.role, branchId: main.branchId,
            lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
            canManage: u.id !== req.actor.id && canManage(req.actor.roles, grants),
          }];
        }),
      };
    });
  });

  app.post('/api/users/invite', {
    config: { access: 'user', permission: 'user.manage' },
    schema: { body: z.object({ name: personName, email, ...grantShape }).superRefine(checkGrant) },
  }, async (req, reply) => {
    const { name, email, role, branchId } = req.body;
    if (!canGrant(req.actor.roles, { role, branchId })) throw forbidden();
    await limiter.hit(`invite:${req.tenant.id}`, 200, 3600);
    try {
      const id = await req.db(async (tx) => {
        await requireBranch(tx, branchId);
        const [u] = await tx.insert(users).values({ tenantId: req.tenant.id, name, email }).returning();
        await tx.insert(roles).values({ tenantId: req.tenant.id, userId: u!.id, role, branchId });
        await emailLink(tx, config, req.tenant, u!, 'invite');
        await req.audit(tx, 'user.invited', { type: 'user', id: u!.id }, { role });
        return u!.id;
      });
      return reply.status(201).send({ id });
    } catch (e) {
      if (pgCode(e) === '23505') throw new AppError(409, 'user_exists', 'Someone with this email is already on your team.', { email: 'Already on your team' });
      throw e;
    }
  });

  app.post('/api/users/:id/resend-invite', { config: { access: 'user', permission: 'user.manage' }, schema: { params: idParam } }, async (req) => {
    await limiter.hit(`resend:${req.params.id}`, 5, 3600);
    await req.db(async (tx) => {
      const { user } = await loadManaged(tx, req, req.params.id);
      if (user.status !== 'invited') throw new AppError(409, 'already_joined', 'This person has already joined.');
      await emailLink(tx, config, req.tenant, user, 'invite');
      await req.audit(tx, 'user.invite_resent', { type: 'user', id: user.id });
    });
    return { ok: true };
  });

  app.put('/api/users/:id/role', {
    config: { access: 'user', permission: 'user.manage' },
    schema: { params: idParam, body: z.object(grantShape).superRefine(checkGrant) },
  }, async (req) => {
    const next = req.body;
    if (!canGrant(req.actor.roles, next)) throw forbidden();
    await req.db(async (tx) => {
      const { user, grants } = await loadManaged(tx, req, req.params.id);
      if (next.role !== 'owner') await requireAnotherOwner(tx, grants, user.id);
      await requireBranch(tx, next.branchId);
      await tx.delete(roles).where(eq(roles.userId, user.id));
      await tx.insert(roles).values({ tenantId: req.tenant.id, userId: user.id, ...next });
      await req.audit(tx, 'user.role_changed', { type: 'user', id: user.id }, { from: grants.map((g) => g.role), to: next.role });
    });
    return { ok: true };
  });

  app.put('/api/users/:id/disabled', {
    config: { access: 'user', permission: 'user.manage' },
    schema: { params: idParam, body: z.object({ disabled: z.boolean() }) },
  }, async (req) => {
    const { disabled } = req.body;
    await req.db(async (tx) => {
      const { user, grants } = await loadManaged(tx, req, req.params.id);
      if (disabled) await requireAnotherOwner(tx, grants, user.id);
      // Someone who never accepted their invitation goes back to "invited", not "active".
      await tx.update(users).set({ status: disabled ? 'disabled' : user.passwordHash ? 'active' : 'invited' }).where(eq(users.id, user.id));
      if (disabled) await tx.delete(authSessions).where(eq(authSessions.userId, user.id));
      await req.audit(tx, disabled ? 'user.disabled' : 'user.enabled', { type: 'user', id: user.id });
    });
    return { ok: true };
  });
};
