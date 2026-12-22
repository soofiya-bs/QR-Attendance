import { can, windowAt, type AttendanceStatus, type DashboardData, type FeedItem, type RejectedScan, type RosterRow, type SessionDetail, type SessionLive, type SessionSummary } from '@att/core';
import { schema, type Tx } from '@att/db';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { tenantUrl } from '../config.ts';
import { AppError, forbidden, notFound } from '../errors.ts';
import { batchScope, iso, studentScope } from '../scope.ts';
import { idParam, type Routes } from './shared.ts';

const { attendanceSessions: sessions, attendanceRecords: records, attendanceChanges, sessionRoster, tenants } = schema;
type Row<T> = T & Record<string, unknown>;

export async function dbNow(tx: Tx): Promise<Date> {
  const { rows } = await tx.execute<{ now: string }>(sql`SELECT ${iso('clock_timestamp()')} AS now`);
  return new Date(rows[0]!.now);
}

const OPEN = sql.raw('(s.closed_at IS NULL AND s.ends_at > clock_timestamp())');
const summaries = (where: SQL, tail: SQL) => sql`
  SELECT s.id, s.subject, s.batch_id AS "batchId", b.name AS "batchName", c.name AS "courseName", u.name AS "trainerName",
    ${iso('s.started_at')} AS "startedAt", ${iso('s.ends_at')} AS "endsAt", ${OPEN} AS open,
    CASE WHEN ${OPEN} THEN NULL ELSE ${iso('coalesce(s.closed_at, s.ends_at)')} END AS "closedAt",
    (SELECT count(*)::int FROM session_roster r WHERE r.session_id = s.id) AS total,
    (SELECT count(*)::int FROM attendance_records a WHERE a.session_id = s.id AND a.status = 'present') AS present,
    (SELECT count(*)::int FROM attendance_records a WHERE a.session_id = s.id AND a.status = 'excused') AS excused
  FROM attendance_sessions s JOIN batches b ON b.id = s.batch_id JOIN courses c ON c.id = b.course_id JOIN users u ON u.id = s.started_by
  WHERE ${where} ${tail}`;

async function oneSession(tx: Tx, req: FastifyRequest, id: string, permission: 'attendance.read' | 'attendance.take') {
  const { rows } = await tx.execute<Row<SessionSummary>>(summaries(sql`s.id = ${id} AND ${batchScope(req.actor, permission, 'b')}`, sql``));
  if (!rows[0]) throw notFound('Session');
  return rows[0];
}
const rejectedScans = (where: SQL, limit: number) => sql`
  SELECT x.id, ${iso('x.created_at')} AS at, x.reason, st.name AS "studentName", st.roll_no AS "rollNo", b.name AS "batchName", x.session_id AS "sessionId", x.ip, x.user_agent AS "userAgent"
  FROM scan_attempts x JOIN students st ON st.id = x.student_id
  LEFT JOIN attendance_sessions s ON s.id = x.session_id LEFT JOIN batches b ON b.id = s.batch_id
  WHERE ${where} ORDER BY x.id DESC LIMIT ${limit}`;
/** A scan of an unreadable code belongs to no session, so it is shown to whoever may see the student. */
const attemptScope = (req: FastifyRequest) => sql`CASE WHEN x.session_id IS NULL THEN ${studentScope(req.actor, 'attendance.read', 'st')} ELSE ${batchScope(req.actor, 'attendance.read', 'b')} END`;

export const sessionRoutes: Routes = async (app, { codes, events, config }) => {
  app.post('/api/sessions', {
    config: { access: 'user', permission: 'attendance.take' },
    schema: { body: z.object({ batchId: z.uuid('Choose a batch'), subject: z.string().trim().max(120).transform((s) => s || null).nullable().default(null), windowMinutes: z.number().int().min(1).max(60).optional() }) },
  }, async (req, reply) => {
    const { batchId, subject } = req.body;
    const id = await req.db(async (tx) => {
      const { rows } = await tx.execute(sql`SELECT b.id FROM batches b WHERE b.id = ${batchId} AND b.archived_at IS NULL AND ${batchScope(req.actor, 'attendance.take', 'b')} FOR UPDATE`);
      if (!rows.length) throw notFound('Batch');
      const [t] = await tx.select().from(tenants);
      const minutes = req.body.windowMinutes ?? t!.windowMinutes;
      if (minutes > t!.maxWindowMinutes) throw new AppError(400, 'window_too_long', `Your institution allows up to ${t!.maxWindowMinutes} minutes.`, { windowMinutes: `Up to ${t!.maxWindowMinutes}` });
      const now = await dbNow(tx);
      // A session whose time is up may not have been tidied away by the worker yet.
      await tx.update(sessions).set({ closedAt: sql`ends_at` }).where(and(eq(sessions.batchId, batchId), isNull(sessions.closedAt), sql`${sessions.endsAt} <= ${now.toISOString()}::timestamptz`));
      const [open] = await tx.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.batchId, batchId), isNull(sessions.closedAt)));
      if (open) throw new AppError(409, 'session_open', 'Attendance is already open for this batch.');
      const [s] = await tx.insert(sessions).values({
        tenantId: req.tenant.id, batchId, subject, startedBy: req.actor.id, startedAt: now, endsAt: new Date(now.getTime() + minutes * 60_000), rotateSeconds: t!.rotateSeconds,
      }).returning({ id: sessions.id });
      const roster = await tx.execute(sql`INSERT INTO session_roster (tenant_id, session_id, student_id)
        SELECT e.tenant_id, ${s!.id}, e.student_id FROM enrolments e JOIN students st ON st.id = e.student_id
        WHERE e.batch_id = ${batchId} AND e.ended_at IS NULL AND st.status = 'active'`);
      if (!roster.rowCount) throw new AppError(409, 'batch_empty', 'This batch has no students yet. Add students first.');
      await req.audit(tx, 'session.started', { type: 'batch', id: batchId }, { sessionId: s!.id, minutes });
      return s!.id;
    });
    events.publish(req.tenant.id, { type: 'session', sessionId: id });
    return reply.status(201).send({ id });
  });

  app.get('/api/sessions', {
    config: { access: 'user', permission: 'attendance.read' },
    schema: { querystring: z.object({ open: z.stringbool().optional(), batchId: z.uuid().optional(), before: z.iso.datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(24) }) },
  }, async (req): Promise<{ sessions: SessionSummary[]; next: string | null }> => {
    const { open, batchId, before, limit } = req.query;
    const where = sql`${batchScope(req.actor, 'attendance.read', 'b')} ${open ? sql`AND ${OPEN}` : sql``} ${batchId ? sql`AND s.batch_id = ${batchId}` : sql``} ${before ? sql`AND s.started_at < ${before}::timestamptz` : sql``}`;
    const { rows } = await req.db((tx) => tx.execute<Row<SessionSummary>>(summaries(where, sql`ORDER BY s.started_at DESC LIMIT ${limit + 1}`)));
    const page = rows.slice(0, limit);
    return { sessions: page, next: rows.length > limit ? page.at(-1)!.startedAt : null };
  });

  app.get('/api/sessions/:id', { config: { access: 'user', permission: 'attendance.read' }, schema: { params: idParam } }, async (req): Promise<SessionDetail> => req.db(async (tx) => {
    const session = await oneSession(tx, req, req.params.id, 'attendance.read');
    const { rows } = await tx.execute<Row<RosterRow>>(sql`
      SELECT st.id AS "studentId", st.roll_no AS "rollNo", st.name, coalesce(a.status, ${session.open ? 'waiting' : 'absent'}) AS status, a.method, ${iso('a.marked_at')} AS "markedAt", u.name AS "markedBy", a.reason,
        (SELECT count(*)::int FROM attendance_changes ch WHERE ch.session_id = r.session_id AND ch.student_id = r.student_id) AS changes
      FROM session_roster r JOIN students st ON st.id = r.student_id
      LEFT JOIN attendance_records a ON a.session_id = r.session_id AND a.student_id = r.student_id LEFT JOIN users u ON u.id = a.marked_by
      WHERE r.session_id = ${session.id} ORDER BY st.roll_no`);
    const rejected = await tx.execute<Row<RejectedScan>>(rejectedScans(sql`x.session_id = ${session.id}`, 100));
    const branch = await tx.execute<{ id: string }>(sql`SELECT branch_id AS id FROM batches WHERE id = ${session.batchId}`);
    return { session, roster: rows, rejected: rejected.rows, canCorrect: can(req.actor.roles, 'attendance.correct'), canExcuse: can(req.actor.roles, 'attendance.excuse', branch.rows[0]!.id) };
  }));

  /** Everything the projector shows. The code is only given to people who may take attendance for this batch. */
  app.get('/api/sessions/:id/live', { config: { access: 'user', permission: 'attendance.take' }, schema: { params: idParam } }, async (req): Promise<SessionLive> => req.db(async (tx) => {
    const session = await oneSession(tx, req, req.params.id, 'attendance.take');
    const extra = await tx.execute<{ rejected: number; rotate: number }>(sql`SELECT (SELECT count(*)::int FROM scan_attempts x WHERE x.session_id = ${session.id}) AS rejected, rotate_seconds AS rotate FROM attendance_sessions WHERE id = ${session.id}`);
    const recent = await tx.execute<{ id: string; name: string; at: string }>(sql`
      SELECT a.id, st.name, ${iso('a.marked_at')} AS at FROM attendance_records a JOIN students st ON st.id = a.student_id
      WHERE a.session_id = ${session.id} AND a.status = 'present' ORDER BY a.marked_at DESC, a.id LIMIT 6`);
    const now = await dbNow(tx);
    const { rejected, rotate } = extra.rows[0]!;
    const window = windowAt(now, rotate);
    const code = session.open && now < new Date(session.endsAt)
      ? { url: tenantUrl(config.rootUrl, req.tenant.slug, `/m/${codes.qrCode(req.tenant.id, session.id, window)}`), window, rotateSeconds: rotate, nextAt: new Date((window + 1) * rotate * 1000).toISOString() }
      : null;
    return { session, serverNow: now.toISOString(), rejected, recent: recent.rows, code };
  }));

  app.post('/api/sessions/:id/close', { config: { access: 'user', permission: 'attendance.take' }, schema: { params: idParam } }, async (req) => {
    await req.db(async (tx) => {
      const s = await oneSession(tx, req, req.params.id, 'attendance.take');
      // Lock first: this waits for scans already being saved. Only then read the clock, so that no accepted
      // scan can be later than the recorded closing time.
      await tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, s.id)).for('update');
      const done = await tx.update(sessions).set({ closedAt: sql`clock_timestamp()`, closedBy: req.actor.id })
        .where(and(eq(sessions.id, s.id), isNull(sessions.closedAt), sql`${sessions.endsAt} > clock_timestamp()`)).returning({ id: sessions.id });
      if (done.length) await req.audit(tx, 'session.closed', { type: 'batch', id: s.batchId }, { sessionId: s.id });
    });
    events.publish(req.tenant.id, { type: 'session', sessionId: req.params.id });
    return { ok: true };
  });

  app.put('/api/sessions/:id/records/:studentId', {
    config: { access: 'user', permission: 'attendance.correct' },
    schema: { params: z.object({ id: z.uuid(), studentId: z.uuid() }), body: z.object({ status: z.enum(['present', 'absent', 'excused']), reason: z.string().trim().min(3, 'Give a reason').max(300) }) },
  }, async (req) => {
    const { id, studentId } = req.params;
    const { status, reason } = req.body;
    await req.db(async (tx) => {
      const { rows } = await tx.execute<{ branch_id: string; batch_id: string; open: boolean }>(sql`
        SELECT b.branch_id, s.batch_id, ${OPEN} AS open FROM attendance_sessions s JOIN batches b ON b.id = s.batch_id
        WHERE s.id = ${id} AND ${batchScope(req.actor, 'attendance.correct', 'b')} FOR UPDATE OF s`);
      const s = rows[0];
      if (!s) throw notFound('Session');
      if (status === 'excused' && !can(req.actor.roles, 'attendance.excuse', s.branch_id)) throw forbidden();
      const key = and(eq(records.sessionId, id), eq(records.studentId, studentId));
      const [listed] = await tx.select().from(sessionRoster).where(and(eq(sessionRoster.sessionId, id), eq(sessionRoster.studentId, studentId)));
      if (!listed) {
        // Someone who joined the batch after the session began can still be recorded.
        const added = await tx.execute(sql`INSERT INTO session_roster (tenant_id, session_id, student_id)
          SELECT tenant_id, ${id}, student_id FROM enrolments WHERE batch_id = ${s.batch_id} AND student_id = ${studentId} AND ended_at IS NULL`);
        if (!added.rowCount) throw notFound('Student');
      }
      const [old] = await tx.select().from(records).where(key);
      const from: AttendanceStatus | null = old?.status ?? (s.open ? null : 'absent');
      if (from === status) throw new AppError(409, 'no_change', 'This student already has that status.');
      const now = await dbNow(tx);
      const values = { status, method: 'manual' as const, markedAt: now, markedBy: req.actor.id, reason, device: null, ip: req.ip };
      if (old) await tx.update(records).set(values).where(key);
      else await tx.insert(records).values({ ...values, tenantId: req.tenant.id, sessionId: id, studentId });
      await tx.insert(attendanceChanges).values({ tenantId: req.tenant.id, sessionId: id, studentId, fromStatus: from, toStatus: status, reason, changedBy: req.actor.id });
      await req.audit(tx, 'attendance.corrected', { type: 'student', id: studentId }, { sessionId: id, from, to: status, reason });
    });
    events.publish(req.tenant.id, { type: 'session', sessionId: id });
    return { ok: true };
  });

  app.get('/api/sessions/:id/records/:studentId/changes', { config: { access: 'user', permission: 'attendance.read' }, schema: { params: z.object({ id: z.uuid(), studentId: z.uuid() }) } }, async (req) => req.db(async (tx) => {
    await oneSession(tx, req, req.params.id, 'attendance.read');
    const { rows } = await tx.execute<{ id: string; at: string; from: string | null; to: string; reason: string; by: string | null }>(sql`
      SELECT ch.id, ${iso('ch.created_at')} AS at, ch.from_status AS "from", ch.to_status AS "to", ch.reason, u.name AS "by"
      FROM attendance_changes ch LEFT JOIN users u ON u.id = ch.changed_by WHERE ch.session_id = ${req.params.id} AND ch.student_id = ${req.params.studentId} ORDER BY ch.id`);
    return { changes: rows };
  }));

  app.get('/api/rejected-scans', {
    config: { access: 'user', permission: 'attendance.read' },
    schema: { querystring: z.object({ before: z.uuid().optional(), reason: z.enum(['late', 'expired', 'invalid', 'device', 'batch', 'geo', 'overruled']).optional() }) },
  }, async (req): Promise<{ scans: RejectedScan[]; next: string | null }> => {
    const { before, reason } = req.query;
    const { rows } = await req.db((tx) => tx.execute<Row<RejectedScan>>(rejectedScans(sql`${attemptScope(req)} ${before ? sql`AND x.id < ${before}` : sql``} ${reason ? sql`AND x.reason = ${reason}` : sql``}`, 51)));
    const page = rows.slice(0, 50);
    return { scans: page, next: rows.length > 50 ? page.at(-1)!.id : null };
  });

  app.get('/api/dashboard', {
    config: { access: 'user', permission: 'attendance.read' },
    schema: { querystring: z.object({ period: z.enum(['day', 'week', 'month']).default('day') }) },
  }, async (req): Promise<DashboardData> => req.db(async (tx) => {
    const scope = batchScope(req.actor, 'attendance.read', 'b');
    const tz = req.tenant.timezone;
    const since = (p: string) => sql`(date_trunc(${p}, now() AT TIME ZONE ${tz}) AT TIME ZONE ${tz})`;
    // Counts closed sessions only: until then nobody is absent.
    const totals = async (p: string) => (await tx.execute<{ sessions: number; expected: number; present: number; excused: number }>(sql`
      SELECT count(DISTINCT s.id)::int AS sessions, count(r.student_id)::int AS expected,
        count(*) FILTER (WHERE a.status = 'present')::int AS present, count(*) FILTER (WHERE a.status = 'excused')::int AS excused
      FROM attendance_sessions s JOIN batches b ON b.id = s.batch_id JOIN session_roster r ON r.session_id = s.id
      LEFT JOIN attendance_records a ON a.session_id = r.session_id AND a.student_id = r.student_id
      WHERE NOT ${OPEN} AND s.started_at >= ${since(p)} AND ${scope}`)).rows[0]!;
    const month = await totals('month');
    const period = req.query.period === 'month' ? month : await totals(req.query.period);
    const students = await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM students st WHERE st.status = 'active' AND ${studentScope(req.actor, 'attendance.read', 'st')}`);
    const recent = await tx.execute<Row<SessionSummary>>(summaries(scope, sql`ORDER BY s.started_at DESC LIMIT 6`));
    const live = await tx.execute<{ sessionId: string; trainerName: string }>(sql`
      SELECT s.id AS "sessionId", u.name AS "trainerName" FROM attendance_sessions s JOIN batches b ON b.id = s.batch_id JOIN users u ON u.id = s.started_by WHERE ${OPEN} AND ${scope} ORDER BY s.started_at DESC LIMIT 50`);
    const counted = month.expected - month.excused;
    return {
      students: students.rows[0]!.n, sessionsThisMonth: month.sessions, averagePercent: counted ? Math.round((month.present / counted) * 100) : null,
      period: { sessions: period.sessions, present: period.present, excused: period.excused, absent: period.expected - period.present - period.excused },
      sessions: recent.rows, live: live.rows,
    };
  }));

  app.get('/api/feed', { config: { access: 'user', permission: 'attendance.read' } }, async (req): Promise<{ items: FeedItem[] }> => req.db(async (tx) => {
    const scope = batchScope(req.actor, 'attendance.read', 'b');
    const present = await tx.execute<Row<FeedItem>>(sql`
      SELECT 'present' AS kind, a.id, ${iso('a.marked_at')} AS at, st.name, b.name AS "batchName" FROM attendance_records a
      JOIN students st ON st.id = a.student_id JOIN attendance_sessions s ON s.id = a.session_id JOIN batches b ON b.id = s.batch_id
      WHERE a.method = 'qr' AND a.marked_at > now() - interval '7 days' AND ${scope} ORDER BY a.marked_at DESC LIMIT 15`);
    const rejected = await tx.execute<Row<FeedItem>>(sql`SELECT 'rejected' AS kind, q.id, q.at, q."studentName" AS name, q."batchName", q.reason FROM (${rejectedScans(attemptScope(req), 15)}) q`);
    const recent = (await tx.execute<Row<SessionSummary>>(summaries(scope, sql`ORDER BY s.started_at DESC LIMIT 10`))).rows;
    const steps = recent.flatMap((s): FeedItem[] => {
      const base = { name: s.trainerName, batchName: s.batchName, present: s.present, total: s.total };
      return [{ kind: 'started', id: `${s.id}-s`, at: s.startedAt, ...base }, ...(s.closedAt ? [{ kind: 'closed' as const, id: `${s.id}-c`, at: s.closedAt, ...base }] : [])];
    });
    const audit = !can(req.actor.roles, 'audit.read') ? [] : (await tx.execute<Row<FeedItem>>(sql`
      SELECT 'audit' AS kind, l.id, ${iso('l.created_at')} AS at, u.name, l.action,
        CASE l.target_type WHEN 'user' THEN (SELECT name FROM users WHERE id = l.target_id) WHEN 'student' THEN (SELECT name FROM students WHERE id = l.target_id)
          WHEN 'branch' THEN (SELECT name FROM branches WHERE id = l.target_id) WHEN 'course' THEN (SELECT name FROM courses WHERE id = l.target_id) WHEN 'batch' THEN (SELECT name FROM batches WHERE id = l.target_id) END AS "targetName"
      FROM audit_log l LEFT JOIN users u ON u.id = l.actor_user_id WHERE l.action NOT LIKE 'session.%' ORDER BY l.id DESC LIMIT 15`)).rows;
    return { items: [...present.rows, ...rejected.rows, ...steps, ...audit].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20) };
  }));

  /** Server-Sent Events. Each connection ends after ten minutes; the browser reconnects and is checked again. */
  app.get('/api/events', { config: { access: 'user', permission: 'attendance.read' }, schema: { hide: true } }, (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    res.write('retry: 2000\n\n: connected\n\n');
    const stop = events.listen(req.tenant.id, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
    const beat = setInterval(() => res.write(': \n\n'), 15_000);
    const end = setTimeout(() => res.end(), 600_000);
    const clean = () => { stop(); clearInterval(beat); clearTimeout(end); openStreams.delete(res); };
    openStreams.add(res);
    res.on('close', clean);
  });
  const openStreams = new Set<import('node:http').ServerResponse>();
  app.addHook('preClose', async () => openStreams.forEach((r) => r.end()));
};
