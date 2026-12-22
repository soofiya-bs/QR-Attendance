import { can, scopeOf, type Batch, type Course } from '@att/core';
import { pgCode, schema, type Tx } from '@att/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, forbidden, notFound } from '../errors.ts';
import { batchScope } from '../scope.ts';
import { idParam, type Routes } from './shared.ts';

const { courses, batches, batchTrainers, branches, users } = schema;
const name = z.string().trim().min(1, 'Enter a name').max(120);
const department = z.string().trim().max(120).transform((s) => s || null).nullable().optional();
const taken = (e: unknown, what: string) => (pgCode(e) === '23505' ? new AppError(409, 'name_taken', `A ${what} with this name already exists here.`, { name: 'Already used' }) : e);

async function manageable(tx: Tx, req: FastifyRequest, kind: 'course' | 'batch', id: string) {
  const t = kind === 'course' ? courses : batches;
  const [row] = await tx.select({ id: t.id, branchId: t.branchId }).from(t).where(and(eq(t.id, id), isNull(t.archivedAt)));
  if (!row) throw notFound(kind === 'course' ? 'Course' : 'Batch');
  if (!can(req.actor.roles, 'class.manage', row.branchId)) throw forbidden();
  return row;
}

async function setTrainers(tx: Tx, tenantId: string, batchId: string, trainerIds: string[]) {
  const ids = [...new Set(trainerIds)];
  if (ids.length) {
    const found = await tx.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), sql`${users.status} <> 'disabled'`));
    if (found.length !== ids.length) throw new AppError(400, 'invalid_input', 'Please check the highlighted fields.', { trainerIds: 'Choose people from your team' });
  }
  await tx.delete(batchTrainers).where(eq(batchTrainers.batchId, batchId));
  if (ids.length) await tx.insert(batchTrainers).values(ids.map((userId) => ({ tenantId, batchId, userId })));
}

export const classRoutes: Routes = async (app) => {
  app.get('/api/courses', { config: { access: 'user', permission: 'class.read' } }, async (req): Promise<{ courses: Course[] }> => {
    const scope = scopeOf(req.actor.roles, 'class.read');
    const own = scope === 'all' ? sql`true` : sql`(${scope.length ? sql`c.branch_id IN ${scope}` : sql`false`} OR EXISTS (SELECT 1 FROM batches b WHERE b.course_id = c.id AND ${batchScope(req.actor, 'class.read', 'b')}))`;
    const { rows } = await req.db((tx) => tx.execute<Course & Record<string, unknown>>(sql`
      SELECT c.id, c.name, c.department, c.branch_id AS "branchId", br.name AS "branchName",
             (SELECT count(*)::int FROM batches b WHERE b.course_id = c.id AND b.archived_at IS NULL) AS batches
      FROM courses c JOIN branches br ON br.id = c.branch_id
      WHERE c.archived_at IS NULL AND ${own} ORDER BY lower(c.name), c.id`));
    return { courses: rows };
  });

  app.post('/api/courses', { config: { access: 'user', permission: 'class.manage' }, schema: { body: z.object({ name, department, branchId: z.uuid('Choose a branch') }) } }, async (req, reply) => {
    if (!can(req.actor.roles, 'class.manage', req.body.branchId)) throw forbidden();
    try {
      const id = await req.db(async (tx) => {
        const [br] = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.id, req.body.branchId), isNull(branches.archivedAt)));
        if (!br) throw new AppError(400, 'invalid_input', 'Please check the highlighted fields.', { branchId: 'Choose a branch from the list' });
        const [c] = await tx.insert(courses).values({ ...req.body, tenantId: req.tenant.id }).returning({ id: courses.id });
        await req.audit(tx, 'course.created', { type: 'course', id: c!.id });
        return c!.id;
      });
      return reply.status(201).send({ id });
    } catch (e) {
      throw taken(e, 'course');
    }
  });

  app.patch('/api/courses/:id', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam, body: z.object({ name, department }) } }, async (req) => {
    try {
      await req.db(async (tx) => {
        await manageable(tx, req, 'course', req.params.id);
        await tx.update(courses).set(req.body).where(eq(courses.id, req.params.id));
        await req.audit(tx, 'course.updated', { type: 'course', id: req.params.id });
      });
      return { ok: true };
    } catch (e) {
      throw taken(e, 'course');
    }
  });

  app.post('/api/courses/:id/archive', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam } }, async (req) => {
    await req.db(async (tx) => {
      await manageable(tx, req, 'course', req.params.id);
      const [b] = await tx.select({ id: batches.id }).from(batches).where(and(eq(batches.courseId, req.params.id), isNull(batches.archivedAt))).limit(1);
      if (b) throw new AppError(409, 'course_in_use', 'Archive this course’s batches first.');
      await tx.update(courses).set({ archivedAt: sql`now()` }).where(eq(courses.id, req.params.id));
      await req.audit(tx, 'course.archived', { type: 'course', id: req.params.id });
    });
    return { ok: true };
  });

  app.get('/api/batches', { config: { access: 'user', permission: 'class.read' } }, async (req): Promise<{ batches: Batch[] }> => {
    const { rows } = await req.db((tx) => tx.execute<Omit<Batch, 'canManage'> & Record<string, unknown>>(sql`
      SELECT b.id, b.name, b.course_id AS "courseId", c.name AS "courseName", b.branch_id AS "branchId", br.name AS "branchName",
        (SELECT count(*)::int FROM enrolments e JOIN students s ON s.id = e.student_id WHERE e.batch_id = b.id AND e.ended_at IS NULL AND s.status = 'active') AS students,
        (SELECT coalesce(json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name), '[]') FROM batch_trainers bt JOIN users u ON u.id = bt.user_id WHERE bt.batch_id = b.id) AS trainers,
        (SELECT s.id FROM attendance_sessions s WHERE s.batch_id = b.id AND s.closed_at IS NULL AND s.ends_at > clock_timestamp()) AS "openSessionId"
      FROM batches b JOIN courses c ON c.id = b.course_id JOIN branches br ON br.id = b.branch_id
      WHERE b.archived_at IS NULL AND ${batchScope(req.actor, 'class.read', 'b')} ORDER BY lower(c.name), lower(b.name), b.id`));
    return { batches: rows.map((b) => ({ ...b, canManage: can(req.actor.roles, 'class.manage', b.branchId) })) };
  });

  const trainerIds = z.array(z.uuid()).max(50).default([]);
  app.post('/api/batches', { config: { access: 'user', permission: 'class.manage' }, schema: { body: z.object({ name, courseId: z.uuid('Choose a course'), trainerIds }) } }, async (req, reply) => {
    try {
      const id = await req.db(async (tx) => {
        const course = await manageable(tx, req, 'course', req.body.courseId);
        const [b] = await tx.insert(batches).values({ tenantId: req.tenant.id, branchId: course.branchId, courseId: course.id, name: req.body.name }).returning({ id: batches.id });
        await setTrainers(tx, req.tenant.id, b!.id, req.body.trainerIds);
        await req.audit(tx, 'batch.created', { type: 'batch', id: b!.id });
        return b!.id;
      });
      return reply.status(201).send({ id });
    } catch (e) {
      throw taken(e, 'batch');
    }
  });

  app.patch('/api/batches/:id', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam, body: z.object({ name, trainerIds }) } }, async (req) => {
    try {
      await req.db(async (tx) => {
        await manageable(tx, req, 'batch', req.params.id);
        await tx.update(batches).set({ name: req.body.name }).where(eq(batches.id, req.params.id));
        await setTrainers(tx, req.tenant.id, req.params.id, req.body.trainerIds);
        await req.audit(tx, 'batch.updated', { type: 'batch', id: req.params.id });
      });
      return { ok: true };
    } catch (e) {
      throw taken(e, 'batch');
    }
  });

  app.post('/api/batches/:id/archive', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam } }, async (req) => {
    await req.db(async (tx) => {
      const { id } = req.params;
      await manageable(tx, req, 'batch', id);
      const open = await tx.execute(sql`SELECT 1 FROM attendance_sessions WHERE batch_id = ${id} AND closed_at IS NULL AND ends_at > clock_timestamp()`);
      if (open.rows.length) throw new AppError(409, 'session_open', 'Attendance is open for this batch. Close it first.');
      await tx.update(batches).set({ archivedAt: sql`now()` }).where(eq(batches.id, id));
      await tx.update(schema.enrolments).set({ endedAt: sql`now()` }).where(and(eq(schema.enrolments.batchId, id), isNull(schema.enrolments.endedAt)));
      await req.audit(tx, 'batch.archived', { type: 'batch', id });
    });
    return { ok: true };
  });
};
