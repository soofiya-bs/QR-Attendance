import { decideScan, type RejectReason, type ScanResponse, type StudentHome } from '@att/core';
import { schema, type Tx } from '@att/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { studentCookieName } from '../app.ts';
import { extractCode, scanMessage, signedBy, thumbprint, type DeviceKey } from '../crypto-codes.ts';
import { AppError } from '../errors.ts';
import { iso } from '../scope.ts';
import { checkPassword, hashPassword, hashToken, newToken } from '../security.ts';
import { password, type Routes } from './shared.ts';
import { rollNo } from './students.ts';

const { students, studentSessions, deviceBindings, attendanceSessions, attendanceRecords, attendanceChanges, scanAttempts } = schema;
const SESSION_DAYS = 180;
const coordinate = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const device = z.object({ x: coordinate, y: coordinate });

const REFUSED = {
  device_locked: 'Your account is registered to another phone. Ask your institution to reset it.',
  device_taken: 'This phone is registered to another student. Each student needs their own phone.',
};

export const studentAppRoutes: Routes = async (app, { config, limiter, codes, events }) => {
  const cookieName = studentCookieName(config);

  /** Ties the phone to the student on first login. Afterwards only that phone gets in. */
  async function bind(tx: Tx, req: FastifyRequest, studentId: string, key: DeviceKey, print: string): Promise<keyof typeof REFUSED | null> {
    const active = and(eq(deviceBindings.studentId, studentId), isNull(deviceBindings.revokedAt));
    const [bound] = await tx.select().from(deviceBindings).where(active);
    if (bound) return bound.thumbprint === print ? null : 'device_locked';
    const added = await tx.insert(deviceBindings).values({ tenantId: req.tenant.id, studentId, keyX: key.x, keyY: key.y, thumbprint: print, userAgent: req.headers['user-agent']?.slice(0, 300) })
      .onConflictDoNothing().returning({ id: deviceBindings.id });
    if (added.length) {
      await req.audit(tx, 'student.device_registered', { type: 'student', id: studentId });
      return null;
    }
    const [mine] = await tx.select().from(deviceBindings).where(active);
    return mine?.thumbprint === print ? null : mine ? 'device_locked' : 'device_taken';
  }

  async function signIn(tx: Tx, req: FastifyRequest, reply: FastifyReply, studentId: string, key: DeviceKey) {
    const print = thumbprint(key);
    if (!print) throw new AppError(400, 'bad_device_key', 'This browser could not be identified. Update it and try again.');
    const refused = await bind(tx, req, studentId, key, print);
    if (refused) {
      await req.audit(tx, 'student.device_refused', { type: 'student', id: studentId }, { reason: refused });
      return refused;
    }
    const t = newToken();
    await tx.insert(studentSessions).values({ tenantId: req.tenant.id, studentId, tokenHash: hashToken(t), expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000) });
    reply.setCookie(cookieName, t, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: SESSION_DAYS * 86400 });
    return null;
  }

  app.post('/api/student/activate', { config: { access: 'tenant' }, schema: { body: z.object({ rollNo, code: z.string().trim().min(8).max(12), password, device }) } }, async (req, reply) => {
    const { rollNo, code, device } = req.body;
    await limiter.hit(`student-ip:${req.ip}`, 2000, 600);
    await limiter.hit(`activate:${req.tenant.id}:${rollNo}`, 8, 600);
    const passwordHash = await hashPassword(req.body.password);
    const refused = await req.db(async (tx) => {
      const mine = and(eq(students.rollNo, rollNo), eq(students.status, 'active'), eq(students.activationHash, codes.hashActivationCode(req.tenant.id, code)), sql`${students.activationExpiresAt} > now()`);
      const [s] = await tx.select({ id: students.id }).from(students).where(mine).for('update');
      if (!s) throw new AppError(400, 'wrong_activation', 'Wrong roll number or activation code, or the code has expired.');
      const refused = await signIn(tx, req, reply, s.id, device);
      if (refused) return refused; // the code stays usable on the right phone
      await tx.update(students).set({ passwordHash, activationHash: null, activationExpiresAt: null }).where(eq(students.id, s.id));
      await req.audit(tx, 'student.activated', { type: 'student', id: s.id });
      return null;
    });
    if (refused) throw new AppError(403, refused, REFUSED[refused]);
    return { ok: true };
  });

  app.post('/api/student/login', { config: { access: 'tenant' }, schema: { body: z.object({ rollNo, password: z.string().min(1).max(200), device }) } }, async (req, reply) => {
    const accountKey = `student-login:${req.tenant.id}:${req.body.rollNo}`;
    // A whole campus logging in from one address is normal, so the tight limit is per student.
    await limiter.hit(`student-ip:${req.ip}`, 2000, 600);
    await limiter.hit(accountKey, 8, 600);
    const [s] = await req.db((tx) => tx.select().from(students).where(eq(students.rollNo, req.body.rollNo)));
    if (!(await checkPassword(req.body.password, s?.passwordHash)) || s?.status !== 'active') throw new AppError(401, 'wrong_student_login', 'Wrong roll number or password.');
    await limiter.clear(accountKey);
    const refused = await req.db((tx) => signIn(tx, req, reply, s.id, req.body.device));
    if (refused) throw new AppError(403, refused, REFUSED[refused]);
    return { ok: true };
  });

  app.post('/api/student/logout', { config: { access: 'student' } }, async (req, reply) => {
    await req.db((tx) => tx.delete(studentSessions).where(eq(studentSessions.id, req.student.sessionId)));
    reply.clearCookie(cookieName, { path: '/', secure: config.cookieSecure });
    return { ok: true };
  });

  app.get('/api/student/home', { config: { access: 'student' } }, async (req): Promise<StudentHome> => req.db(async (tx) => {
    const { id, name, rollNo } = req.student;
    const status = sql`coalesce(a.status, CASE WHEN s.closed_at IS NULL AND s.ends_at > clock_timestamp() THEN 'waiting' ELSE 'absent' END)`;
    const from = sql`FROM session_roster r JOIN attendance_sessions s ON s.id = r.session_id JOIN batches b ON b.id = s.batch_id JOIN courses c ON c.id = b.course_id
      LEFT JOIN attendance_records a ON a.session_id = r.session_id AND a.student_id = r.student_id WHERE r.student_id = ${id}`;
    const batches = await tx.execute<{ name: string }>(sql`SELECT b.name FROM enrolments e JOIN batches b ON b.id = e.batch_id WHERE e.student_id = ${id} AND e.ended_at IS NULL ORDER BY b.name`);
    const history = (await tx.execute<StudentHome['history'][number] & { endsAt: string } & Record<string, unknown>>(sql`
      SELECT s.id, b.name AS "batchName", c.name AS "courseName", s.subject, ${iso('s.started_at')} AS "startedAt", ${iso('s.ends_at')} AS "endsAt",
        CASE WHEN a.status = 'present' THEN ${iso('a.marked_at')} END AS "markedAt", ${status} AS status ${from} ORDER BY s.started_at DESC LIMIT 50`)).rows;
    const count = Object.fromEntries((await tx.execute<{ status: string; n: number }>(sql`SELECT ${status} AS status, count(*)::int AS n ${from} GROUP BY 1`)).rows.map((r) => [r.status, r.n]));
    const { present = 0, excused = 0, absent = 0 } = count;
    return {
      student: { name, rollNo, batches: batches.rows.map((b) => b.name) }, institution: req.tenant.name, timezone: req.tenant.timezone,
      stats: { present, excused, absent, percent: present + absent ? Math.round((present / (present + absent)) * 100) : null },
      open: history.filter((h) => h.status === 'waiting').map((h) => ({ batchName: h.batchName, subject: h.subject, endsAt: h.endsAt })),
      history: history.map(({ endsAt, ...h }) => h),
    };
  }));

  app.post('/api/student/scan', { config: { access: 'student' }, schema: { body: z.object({ code: z.string().max(1000), signature: z.string().max(200) }) } }, async (req): Promise<ScanResponse> => {
    const student = req.student;
    await limiter.hit(`scan:${student.id}`, 30, 60);
    const code = extractCode(req.body.code);
    const read = codes.readQrCode(req.tenant.id, code);

    const out = await req.db(async (tx): Promise<ScanResponse & { sessionId: string | null }> => {
      const [bound] = await tx.select().from(deviceBindings).where(and(eq(deviceBindings.studentId, student.id), isNull(deviceBindings.revokedAt)));
      const deviceMatches = !!bound && signedBy({ x: bound.keyX, y: bound.keyY }, scanMessage(code), req.body.signature);
      // The shared lock makes "close" wait for this scan, and this scan see a close that came first.
      const [session] = read ? await tx.select().from(attendanceSessions).where(eq(attendanceSessions.id, read.sessionId)).for('share') : [];
      const facts = (await tx.execute<{ now: string; status: 'present' | 'absent' | 'excused' | null; marked: string | null; listed: boolean; used: boolean; batch: string | null }>(sql`
        SELECT ${iso('clock_timestamp()')} AS now, a.status, ${iso('a.marked_at')} AS marked,
          EXISTS (SELECT 1 FROM session_roster r WHERE r.session_id = k.session AND r.student_id = k.student) AS listed,
          EXISTS (SELECT 1 FROM attendance_records o WHERE o.session_id = k.session AND o.device = ${bound?.thumbprint ?? null}::text AND o.student_id <> k.student) AS used,
          (SELECT name FROM batches WHERE id = ${session?.batchId ?? null}::uuid) AS batch
        FROM (SELECT ${session?.id ?? null}::uuid AS session, ${student.id}::uuid AS student) k
        LEFT JOIN attendance_records a ON a.session_id = k.session AND a.student_id = k.student`)).rows[0]!;
      const now = new Date(facts.now);
      let result = decideScan({
        codeValid: !!read, deviceMatches, session: session ?? null, current: facts.status && { status: facts.status },
        onRoster: facts.listed, codeWindow: read?.window ?? 0, deviceUsedByOther: facts.used, now,
      });
      let at: string | null = result === 'already' ? facts.marked : result === 'late' ? (session!.closedAt ?? session!.endsAt).toISOString() : null;

      if (result === 'present') {
        const mark = { status: 'present' as const, method: 'qr' as const, markedAt: now, markedBy: null, reason: null, device: bound!.thumbprint, ip: req.ip };
        const key = { tenantId: req.tenant.id, sessionId: session!.id, studentId: student.id };
        at = now.toISOString();
        if (facts.status === 'excused') {
          await tx.update(attendanceRecords).set(mark).where(and(eq(attendanceRecords.sessionId, key.sessionId), eq(attendanceRecords.studentId, key.studentId)));
          await tx.insert(attendanceChanges).values({ ...key, fromStatus: 'excused', toStatus: 'present', reason: 'Scanned the QR code', changedBy: null });
        } else {
          const saved = await tx.insert(attendanceRecords).values({ ...key, ...mark }).onConflictDoNothing().returning({ id: attendanceRecords.id });
          if (!saved.length) {
            // Lost a race: either this student's own double tap, or the same phone marking someone else.
            const [own] = await tx.select().from(attendanceRecords).where(and(eq(attendanceRecords.sessionId, key.sessionId), eq(attendanceRecords.studentId, key.studentId)));
            result = own?.status === 'present' ? 'already' : own ? 'overruled' : 'device';
            at = result === 'already' ? own!.markedAt.toISOString() : null;
          }
        }
      }
      if (result !== 'present' && result !== 'already') {
        await tx.insert(scanAttempts).values({
          tenantId: req.tenant.id, sessionId: session?.id ?? null, studentId: student.id, reason: result satisfies RejectReason, ip: req.ip,
          userAgent: req.headers['user-agent']?.slice(0, 300), device: bound?.thumbprint ?? null,
        });
      }
      return { result, batchName: facts.batch, subject: session?.subject ?? null, at, sessionId: session?.id ?? null };
    });
    const { sessionId, ...body } = out;
    if (out.result !== 'already') events.publish(req.tenant.id, { type: 'scan', ...(sessionId && { sessionId }) });
    return body;
  });
};
