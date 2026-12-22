import { can, scopeOf, type Branch } from '@att/core';
import { pgCode, schema } from '@att/db';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError, forbidden, notFound } from '../errors.ts';
import { idParam, type Routes } from './shared.ts';

const { branches, roleAssignments } = schema;
const optional = (max: number) => z.string().trim().max(max).transform((s) => s || null).nullable().optional();
const fields = z.object({ name: z.string().trim().min(1, 'Enter a branch name').max(120), code: optional(20), address: optional(300) });
const view = (b: typeof branches.$inferSelect): Branch => ({ id: b.id, name: b.name, code: b.code, address: b.address, createdAt: b.createdAt.toISOString() });
const nameTaken = (e: unknown) =>
  pgCode(e) === '23505' ? new AppError(409, 'branch_exists', 'A branch with this name already exists.', { name: 'Already used' }) : e;

export const branchRoutes: Routes = async (app) => {
  app.get('/api/branches', { config: { access: 'user' } }, async (req): Promise<{ branches: Branch[] }> => {
    const scope = scopeOf(req.actor.roles, 'branch.read');
    if (scope !== 'all' && scope.length === 0) return { branches: [] };
    const rows = await req.db((tx) =>
      tx.select().from(branches).where(and(isNull(branches.archivedAt), scope === 'all' ? undefined : inArray(branches.id, scope))).orderBy(asc(branches.name)),
    );
    return { branches: rows.map(view) };
  });

  app.post('/api/branches', { config: { access: 'user', permission: 'branch.create' }, schema: { body: fields } }, async (req, reply) => {
    try {
      const row = await req.db(async (tx) => {
        const [b] = await tx.insert(branches).values({ ...req.body, tenantId: req.tenant.id }).returning();
        await req.audit(tx, 'branch.created', { type: 'branch', id: b!.id });
        return b!;
      });
      return reply.status(201).send({ branch: view(row) });
    } catch (e) {
      throw nameTaken(e);
    }
  });

  app.patch('/api/branches/:id', {
    config: { access: 'user', permission: 'branch.update' },
    schema: { params: idParam, body: fields.partial().refine((b) => Object.keys(b).length > 0, 'Nothing to change') },
  }, async (req) => {
    if (!can(req.actor.roles, 'branch.update', req.params.id)) throw forbidden();
    try {
      const row = await req.db(async (tx) => {
        const [b] = await tx.update(branches).set(req.body).where(and(eq(branches.id, req.params.id), isNull(branches.archivedAt))).returning();
        if (!b) throw notFound('Branch');
        await req.audit(tx, 'branch.updated', { type: 'branch', id: b.id }, { changed: Object.keys(req.body) });
        return b;
      });
      return { branch: view(row) };
    } catch (e) {
      throw nameTaken(e);
    }
  });

  app.post('/api/branches/:id/archive', { config: { access: 'user', permission: 'branch.create' }, schema: { params: idParam } }, async (req) => {
    await req.db(async (tx) => {
      const { id } = req.params;
      const [staff] = await tx.select({ n: sql<number>`count(*)::int` }).from(roleAssignments).where(eq(roleAssignments.branchId, id));
      if (staff!.n > 0) throw new AppError(409, 'branch_in_use', 'Move this branch’s staff to another branch first.');
      const [course] = await tx.select({ id: schema.courses.id }).from(schema.courses).where(and(eq(schema.courses.branchId, id), isNull(schema.courses.archivedAt))).limit(1);
      if (course) throw new AppError(409, 'branch_has_courses', 'Archive this branch’s courses first.');
      const [b] = await tx.update(branches).set({ archivedAt: sql`now()` }).where(and(eq(branches.id, id), isNull(branches.archivedAt))).returning();
      if (!b) throw notFound('Branch');
      await req.audit(tx, 'branch.archived', { type: 'branch', id });
    });
    return { ok: true };
  });
};
