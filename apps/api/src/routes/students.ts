import { can, scopeOf, type ActivationCode, type ImportIssue, type ImportResult, type Student } from '@att/core';
import { pgCode, schema, type Tx } from '@att/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, forbidden, notFound } from '../errors.ts';
import { batchScope, studentScope } from '../scope.ts';
import { email, idParam, personName, type Routes } from './shared.ts';

const { students, enrolments, batches, branches, courses, deviceBindings, studentSessions } = schema;
const CODE_DAYS = 30;
export const rollNo = z.string().trim().min(1, 'Enter a roll number').max(40).transform((s) => s.toUpperCase());
const blankOr = <T extends z.ZodType>(s: T) => z.union([z.literal('').transform(() => null), s]).nullable().optional();
const contact = { email: blankOr(email), phone: blankOr(z.string().trim().max(30)) };
const reason = z.string().trim().min(3, 'Give a reason').max(300);

async function manageable(tx: Tx, req: FastifyRequest, id: string) {
  const [s] = await tx.select().from(students).where(eq(students.id, id));
  if (!s) throw notFound('Student');
  if (!can(req.actor.roles, 'class.manage', s.branchId)) throw forbidden();
  return s;
}

async function requireBatches(tx: Tx, req: FastifyRequest, ids: string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return wanted;
  const ok = await tx.select({ id: batches.id }).from(batches).where(and(inArray(batches.id, wanted), isNull(batches.archivedAt), batchScope(req.actor, 'class.manage')));
  if (ok.length !== wanted.length) throw new AppError(400, 'invalid_input', 'Please check the highlighted fields.', { batchIds: 'Choose batches from the list' });
  return wanted;
}

export const studentRoutes: Routes = async (app, { codes }) => {
  const newCode = (tenantId: string) => {
    const code = codes.newActivationCode();
    return { code, activationHash: codes.hashActivationCode(tenantId, code), activationExpiresAt: new Date(Date.now() + CODE_DAYS * 86400_000) };
  };

  app.get('/api/students', {
    config: { access: 'user', permission: 'class.read' },
    schema: { querystring: z.object({ q: z.string().trim().max(100).default(''), batchId: z.uuid().optional(), after: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }) },
  }, async (req): Promise<{ students: Student[]; total: number; next: string | null }> => {
    const { q, batchId, after, limit } = req.query;
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const match = sql`${studentScope(req.actor, 'class.read', 's')}
      AND (${q} = '' OR s.name ILIKE ${like} OR s.roll_no ILIKE ${like})
      ${batchId ? sql`AND EXISTS (SELECT 1 FROM enrolments e WHERE e.student_id = s.id AND e.batch_id = ${batchId} AND e.ended_at IS NULL)` : sql``}`;
    return req.db(async (tx) => {
      const { rows } = await tx.execute<Omit<Student, 'canManage'> & Record<string, unknown>>(sql`
        SELECT s.id, s.roll_no AS "rollNo", s.name, s.email, s.phone, s.branch_id AS "branchId", s.status, s.password_hash IS NOT NULL AS activated,
          EXISTS (SELECT 1 FROM device_bindings d WHERE d.student_id = s.id AND d.revoked_at IS NULL) AS "deviceBound",
          (SELECT coalesce(json_agg(json_build_object('id', b.id, 'name', b.name) ORDER BY b.name), '[]') FROM enrolments e JOIN batches b ON b.id = e.batch_id WHERE e.student_id = s.id AND e.ended_at IS NULL) AS batches
        FROM students s WHERE ${match} ${after ? sql`AND s.roll_no > ${after}` : sql``} ORDER BY s.roll_no LIMIT ${limit + 1}`);
      const count = await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM students s WHERE ${match}`);
      const page = rows.slice(0, limit).map((s) => ({ ...s, canManage: can(req.actor.roles, 'class.manage', s.branchId) }));
      return { students: page, total: count.rows[0]!.n, next: rows.length > limit ? page.at(-1)!.rollNo : null };
    });
  });

  app.post('/api/students', {
    config: { access: 'user', permission: 'class.manage' },
    schema: { body: z.object({ rollNo, name: personName, branchId: z.uuid('Choose a branch'), batchIds: z.array(z.uuid()).max(50).default([]), ...contact }) },
  }, async (req, reply) => {
    const { batchIds, ...fields } = req.body;
    if (!can(req.actor.roles, 'class.manage', fields.branchId)) throw forbidden();
    const { code, ...activation } = newCode(req.tenant.id);
    try {
      const id = await req.db(async (tx) => {
        const [br] = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.id, fields.branchId), isNull(branches.archivedAt)));
        if (!br) throw new AppError(400, 'invalid_input', 'Please check the highlighted fields.', { branchId: 'Choose a branch from the list' });
        const ids = await requireBatches(tx, req, batchIds);
        const [s] = await tx.insert(students).values({ ...fields, ...activation, tenantId: req.tenant.id }).returning({ id: students.id });
        if (ids.length) await tx.insert(enrolments).values(ids.map((batchId) => ({ tenantId: req.tenant.id, studentId: s!.id, batchId })));
        await req.audit(tx, 'student.created', { type: 'student', id: s!.id });
        return s!.id;
      });
      return reply.status(201).send({ id, code });
    } catch (e) {
      if (pgCode(e) === '23505') throw new AppError(409, 'roll_no_taken', 'This roll number is already used.', { rollNo: 'Already used' });
      throw e;
    }
  });

  app.patch('/api/students/:id', {
    config: { access: 'user', permission: 'class.manage' },
    schema: { params: idParam, body: z.object({ name: personName, batchIds: z.array(z.uuid()).max(50), ...contact }) },
  }, async (req) => {
    const { batchIds, ...fields } = req.body;
    await req.db(async (tx) => {
      const { id } = await manageable(tx, req, req.params.id);
      const wanted = await requireBatches(tx, req, batchIds);
      await tx.update(students).set(fields).where(eq(students.id, id));
      // Batches this person cannot manage are left as they are.
      const current = await tx.select({ id: enrolments.id, batchId: enrolments.batchId }).from(enrolments).innerJoin(batches, eq(batches.id, enrolments.batchId))
        .where(and(eq(enrolments.studentId, id), isNull(enrolments.endedAt), batchScope(req.actor, 'class.manage')));
      const gone = current.filter((e) => !wanted.includes(e.batchId)).map((e) => e.id);
      const added = wanted.filter((b) => !current.some((e) => e.batchId === b));
      if (gone.length) await tx.update(enrolments).set({ endedAt: sql`now()` }).where(inArray(enrolments.id, gone));
      if (added.length) await tx.insert(enrolments).values(added.map((batchId) => ({ tenantId: req.tenant.id, studentId: id, batchId })));
      await req.audit(tx, 'student.updated', { type: 'student', id }, { batchesAdded: added.length, batchesRemoved: gone.length });
    });
    return { ok: true };
  });

  app.put('/api/students/:id/disabled', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam, body: z.object({ disabled: z.boolean() }) } }, async (req) => {
    await req.db(async (tx) => {
      const { id } = await manageable(tx, req, req.params.id);
      await tx.update(students).set({ status: req.body.disabled ? 'disabled' : 'active' }).where(eq(students.id, id));
      if (req.body.disabled) await tx.delete(studentSessions).where(eq(studentSessions.studentId, id));
      await req.audit(tx, req.body.disabled ? 'student.disabled' : 'student.enabled', { type: 'student', id });
    });
    return { ok: true };
  });

  app.post('/api/students/:id/reset-device', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam, body: z.object({ reason }) } }, async (req) => {
    await req.db(async (tx) => {
      const { id } = await manageable(tx, req, req.params.id);
      const done = await tx.update(deviceBindings).set({ revokedAt: sql`now()`, revokedBy: req.actor.id, revokeReason: req.body.reason })
        .where(and(eq(deviceBindings.studentId, id), isNull(deviceBindings.revokedAt))).returning({ id: deviceBindings.id });
      if (!done.length) throw new AppError(409, 'no_device', 'This student has no phone registered.');
      await tx.delete(studentSessions).where(eq(studentSessions.studentId, id));
      await req.audit(tx, 'student.device_reset', { type: 'student', id }, { reason: req.body.reason });
    });
    return { ok: true };
  });

  app.post('/api/students/:id/activation-code', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam } }, async (req): Promise<ActivationCode> => {
    const { code, ...activation } = newCode(req.tenant.id);
    return req.db(async (tx) => {
      const s = await manageable(tx, req, req.params.id);
      await tx.update(students).set(activation).where(eq(students.id, s.id));
      await req.audit(tx, 'student.code_issued', { type: 'student', id: s.id });
      return { rollNo: s.rollNo, name: s.name, code };
    });
  });

  /** New codes for everyone in a batch who has not activated yet. Older unused codes stop working. */
  app.post('/api/batches/:id/activation-codes', { config: { access: 'user', permission: 'class.manage' }, schema: { params: idParam } }, async (req): Promise<{ codes: ActivationCode[] }> => {
    return req.db(async (tx) => {
      const [b] = await tx.select().from(batches).where(and(eq(batches.id, req.params.id), isNull(batches.archivedAt)));
      if (!b) throw notFound('Batch');
      if (!can(req.actor.roles, 'class.manage', b.branchId)) throw forbidden();
      const waiting = await tx.select({ id: students.id, rollNo: students.rollNo, name: students.name }).from(students)
        .innerJoin(enrolments, and(eq(enrolments.studentId, students.id), isNull(enrolments.endedAt)))
        .where(and(eq(enrolments.batchId, b.id), eq(students.status, 'active'), isNull(students.passwordHash))).orderBy(students.rollNo);
      const issued = waiting.map((s) => ({ ...s, ...newCode(req.tenant.id) }));
      await setActivation(tx, issued);
      if (issued.length) await req.audit(tx, 'batch.codes_issued', { type: 'batch', id: b.id }, { count: issued.length });
      return { codes: issued.map(({ rollNo, name, code }) => ({ rollNo, name, code })) };
    });
  });

  const cell = z.string().max(500);
  app.post('/api/import/students', {
    config: { access: 'user', permission: 'class.manage' },
    bodyLimit: 4 * 1024 * 1024,
    schema: { body: z.object({ commit: z.boolean(), rows: z.array(z.object({ roll_no: cell, name: cell, branch: cell, course: cell, batch: cell, email: cell, phone: cell })).min(1, 'The file has no rows').max(5000, 'Import up to 5,000 rows at a time') }) },
  }, async (req): Promise<ImportResult> => req.db(async (tx) => {
    // One import at a time per institution, so two uploads cannot create the same course twice.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`import:${req.tenant.id}`}, 0))`);
    const key = (...s: string[]) => s.map((x) => x.toLowerCase()).join('\u0000');
    const scope = scopeOf(req.actor.roles, 'class.manage');
    const branchBy = new Map((await tx.select().from(branches).where(isNull(branches.archivedAt))).map((b) => [key(b.name), b]));
    const courseBy = new Map((await tx.select().from(courses).where(isNull(courses.archivedAt))).map((c) => [key(c.branchId, c.name), c.id]));
    const batchBy = new Map((await tx.select().from(batches).where(isNull(batches.archivedAt))).map((b) => [key(b.courseId, b.name), b.id]));
    const rolls = [...new Set(req.body.rows.map((r) => r.roll_no.toUpperCase()).filter(Boolean))];
    const existing = new Map((rolls.length ? await tx.select().from(students).where(inArray(students.rollNo, rolls)) : []).map((s) => [s.rollNo, s]));
    const enrolled = new Set((existing.size ? await tx.select().from(enrolments).where(and(isNull(enrolments.endedAt), inArray(enrolments.studentId, [...existing.values()].map((s) => s.id)))) : []).map((e) => key(e.studentId, e.batchId)));

    const issues: ImportIssue[] = [];
    const add = { courses: [] as (typeof courses.$inferInsert)[], batches: [] as (typeof batches.$inferInsert)[], students: [] as (typeof students.$inferInsert & { code: string })[], enrolments: [] as (typeof enrolments.$inferInsert)[] };
    const people = new Map<string, { id: string; name: string }>();
    const tenantId = req.tenant.id;

    req.body.rows.forEach((r, i) => {
      const row = i + 2; // as numbered in the spreadsheet, after the header
      const before = issues.length;
      const issue = (column: string, code: ImportIssue['code'], value = '') => issues.push({ row, column, code, value: value.slice(0, 80) });
      const limits = { roll_no: 40, name: 120, branch: 120, course: 120, batch: 120, email: 254, phone: 30 };
      for (const [c, max] of Object.entries(limits) as [keyof typeof r, number][]) {
        if (!r[c] && c !== 'email' && c !== 'phone') issue(c, 'required');
        if (r[c].length > max) issue(c, 'too_long', r[c]);
      }
      const mail = r.email ? email.safeParse(r.email) : null;
      if (mail && !mail.success) issue('email', 'bad_email', r.email);
      const branch = branchBy.get(key(r.branch));
      if (r.branch && !branch) issue('branch', 'unknown_branch', r.branch);
      if (branch && scope !== 'all' && !scope.includes(branch.id)) issue('branch', 'branch_denied', r.branch);
      const roll = r.roll_no.toUpperCase();
      const known = existing.get(roll);
      const seen = people.get(roll) ?? known;
      // The same roll number may repeat to join several batches, but must always be the same person.
      if (seen && r.name && seen.name.toLowerCase() !== r.name.toLowerCase()) issue('name', 'name_mismatch', seen.name);
      if (known?.status === 'disabled') issue('roll_no', 'student_disabled', roll);
      if (known && scope !== 'all' && !scope.includes(known.branchId)) issue('roll_no', 'branch_denied', roll);
      if (issues.length > before || !branch) return;

      let courseId = courseBy.get(key(branch.id, r.course));
      if (!courseId) {
        courseId = randomUUID();
        courseBy.set(key(branch.id, r.course), courseId);
        add.courses.push({ id: courseId, tenantId, branchId: branch.id, name: r.course });
      }
      let batchId = batchBy.get(key(courseId, r.batch));
      if (!batchId) {
        batchId = randomUUID();
        batchBy.set(key(courseId, r.batch), batchId);
        add.batches.push({ id: batchId, tenantId, branchId: branch.id, courseId, name: r.batch });
      }
      let person = seen;
      if (!person) {
        person = { id: randomUUID(), name: r.name };
        add.students.push({ id: person.id, tenantId, branchId: branch.id, rollNo: roll, name: r.name, email: mail?.data ?? null, phone: r.phone || null, ...newCode(tenantId) });
      }
      people.set(roll, person);
      const e = key(person.id, batchId);
      if (enrolled.has(e)) return void issue('batch', known && !add.enrolments.some((x) => x.studentId === person.id && x.batchId === batchId) ? 'already_enrolled' : 'duplicate', r.batch);
      enrolled.add(e);
      add.enrolments.push({ tenantId, studentId: person.id, batchId });
    });

    const commit = req.body.commit && !issues.length;
    if (commit) {
      for (const [table, rows] of [[courses, add.courses], [batches, add.batches], [students, add.students.map(({ code, ...s }) => s)], [enrolments, add.enrolments]] as const) {
        for (let i = 0; i < rows.length; i += 1000) await tx.insert(table).values(rows.slice(i, i + 1000) as never);
      }
      await req.audit(tx, 'students.imported', undefined, { students: add.students.length, enrolments: add.enrolments.length });
    }
    return {
      issues: issues.slice(0, 200), newStudents: add.students.length, newCourses: add.courses.map((c) => c.name), newBatches: add.batches.map((b) => b.name),
      enrolments: add.enrolments.length, committed: commit, codes: commit ? add.students.map((s) => ({ rollNo: s.rollNo, name: s.name, code: s.code })) : [],
    };
  }));
};

async function setActivation(tx: Tx, rows: { id: string; activationHash: string; activationExpiresAt: Date }[]) {
  if (!rows.length) return;
  await tx.execute(sql`UPDATE students s SET activation_hash = v.hash, activation_expires_at = ${rows[0]!.activationExpiresAt.toISOString()}::timestamptz
    FROM jsonb_to_recordset(${JSON.stringify(rows.map((r) => ({ id: r.id, hash: r.activationHash })))}::jsonb) AS v(id uuid, hash text) WHERE s.id = v.id`);
}
