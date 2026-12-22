import { windowAt } from '@att/core';
import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../apps/api/src/app.ts';
import { createHash, randomUUID } from 'node:crypto';
import { closeDueSessions } from '../../apps/worker/src/jobs.ts';
import { codes, harness, PASSWORD, phone } from './harness.ts';

const h = await harness(20); // as in production
const { call, school, student, start, codeNow, scan } = h;
const detail = async (s: { slug: string; cookie: string }, id: string) => (await call('GET', s.slug, `/api/sessions/${id}`, { cookie: s.cookie })).json;
const tenantOf = async (slug: string) => (await h.owner.query('SELECT id FROM tenants WHERE slug = $1', [slug])).rows[0].id as string;
const endNow = (id: string) => h.owner.query(`UPDATE attendance_sessions SET started_at = now() - interval '10 minutes', ends_at = now() - interval '1 second' WHERE id = $1`, [id]);

describe('scanning', () => {
  it('marks a student present once, and shows it to the trainer', async () => {
    const s = await school();
    const a = await student(s);
    const id = await start(s);
    const code = await codeNow(s, id);
    const first = await scan(s, a, `http://${s.slug}.localhost:3000/m/${code}`, a.device.sign(code));
    expect(first).toMatchObject({ result: 'present', batchName: 'Batch A' });
    expect(await scan(s, a, code)).toMatchObject({ result: 'already', at: first.at });
    const d = await detail(s, id);
    expect(d.session).toMatchObject({ present: 1, total: 2, open: true });
    expect(d.roster.map((r: any) => [r.status, r.method])).toEqual([['present', 'qr'], ['waiting', null]]);
    expect(d.rejected).toEqual([]);
  });

  it('saves one record when the same student scans many times at once', async () => {
    const s = await school();
    const a = await student(s);
    const id = await start(s);
    const code = await codeNow(s, id);
    const r = await Promise.all(Array.from({ length: 8 }, () => scan(s, a, code)));
    expect(r.filter((x) => x.result === 'present')).toHaveLength(1);
    expect(r.filter((x) => x.result === 'already')).toHaveLength(7);
  });

  it('refuses late, expired, forged, wrong-phone and wrong-batch scans, and logs each one', async () => {
    const s = await school();
    const a = await student(s);
    const tenant = await tenantOf(s.slug);
    const id = await start(s);
    const w = windowAt(new Date(), 15);
    expect((await scan(s, a, codes.qrCode(tenant, id, w - 5))).result).toBe('expired');
    expect((await scan(s, a, codes.qrCode(randomUUID(), id, w))).result).toBe('invalid');
    expect((await scan(s, a, codes.qrCode(tenant, randomUUID(), w))).result).toBe('invalid');
    expect((await scan(s, a, 'https://example.com/')).result).toBe('invalid');
    const code = await codeNow(s, id);
    expect((await scan(s, a, code, phone().sign(code))).result).toBe('device');
    expect((await scan(s, a, code, a.device.sign('another code'))).result).toBe('device');

    // Another batch, which this student is not in.
    const b2 = (await call('POST', s.slug, '/api/batches', { cookie: s.cookie, body: { name: 'Batch B', courseId: s.courseId } })).json.id;
    await call('PATCH', s.slug, `/api/students/${s.students[1]!.id}`, { cookie: s.cookie, body: { name: 'Student 2', batchIds: [b2] } });
    const other = await start(s, { batchId: b2 });
    expect((await scan(s, a, await codeNow(s, other))).result).toBe('batch');

    await endNow(id);
    const late = await scan(s, a, code);
    expect(late.result).toBe('late');
    expect(Date.parse(late.at)).toBeLessThan(Date.now());

    const d = await detail(s, id);
    expect(d.rejected.map((r: any) => r.reason).sort()).toEqual(['device', 'device', 'expired', 'late']);
    expect(d.roster.every((r: any) => r.status === 'absent')).toBe(true);
    const all = (await call('GET', s.slug, '/api/rejected-scans', { cookie: s.cookie })).json.scans;
    expect(all).toHaveLength(8);
    expect(all[0]).toMatchObject({ studentName: 'Student 1', rollNo: 'R0001', ip: '127.0.0.1' });
  });

  it('stops scans the moment a trainer closes, and at the end without the worker', async () => {
    const s = await school();
    const [a, b] = [await student(s, 0), await student(s, 1)];
    const id = await start(s);
    const code = await codeNow(s, id);
    expect((await scan(s, a, code)).result).toBe('present');
    expect((await call('POST', s.slug, `/api/sessions/${id}/close`, { cookie: s.cookie })).status).toBe(200);
    expect((await scan(s, b, code)).result).toBe('late');
    expect((await call('GET', s.slug, `/api/sessions/${id}/live`, { cookie: s.cookie })).json.code).toBeNull();

    const id2 = await start(s);
    const code2 = await codeNow(s, id2);
    await endNow(id2); // the worker has not run
    expect((await scan(s, b, code2)).result).toBe('late');
    expect((await detail(s, id2)).session.open).toBe(false);
    const closed = await closeDueSessions(h.workerPool);
    expect(closed.map((c) => c.id)).toContain(id2);
    const { rows } = await h.owner.query('SELECT closed_at = ends_at AS exact FROM attendance_sessions WHERE id = $1', [id2]);
    expect(rows[0].exact).toBe(true);
  });

  it('never lets a scan in after a close that happened at the same time', async () => {
    const s = await school(30);
    const tenant = await tenantOf(s.slug);
    const people = await seedLogins(s, tenant, 30);
    const id = await start(s);
    const code = await codeNow(s, id);
    await Promise.all([...people.slice(0, 15).map((p) => scan(s, p, code)), call('POST', s.slug, `/api/sessions/${id}/close`, { cookie: s.cookie }), ...people.slice(15).map((p) => scan(s, p, code))]);
    const { rows } = await h.owner.query('SELECT count(*)::int AS n FROM attendance_records a JOIN attendance_sessions x ON x.id = a.session_id WHERE a.session_id = $1 AND a.marked_at > x.closed_at', [id]);
    expect(rows[0].n).toBe(0);
  });
});

/** Logs students in directly in the database; hashing hundreds of passwords would only slow the test. */
async function seedLogins(s: Awaited<ReturnType<typeof school>>, tenant: string, n: number) {
  const ids = (await h.owner.query('SELECT id FROM students WHERE tenant_id = $1 ORDER BY roll_no LIMIT $2', [tenant, n])).rows.map((r) => r.id as string);
  const people = ids.map((id, i) => ({ id, device: phone(), token: `seed-${s.slug}-${i}`, cookie: `att_student=seed-${s.slug}-${i}` }));
  const sha = (t: string) => createHash('sha256').update(t).digest('hex');
  await h.owner.query(`INSERT INTO device_bindings (tenant_id, student_id, key_x, key_y, thumbprint) SELECT $1, * FROM unnest($2::uuid[], $3::text[], $4::text[], $5::text[])`,
    [tenant, ids, people.map((p) => p.device.key.x), people.map((p) => p.device.key.y), people.map((p) => sha(`${p.device.key.x}.${p.device.key.y}`))]);
  await h.owner.query(`INSERT INTO student_sessions (tenant_id, student_id, token_hash, expires_at) SELECT $1, i, t, now() + interval '1 day' FROM unnest($2::uuid[], $3::text[]) AS x(i, t)`, [tenant, ids, people.map((p) => sha(p.token))]);
  return people;
}

it('marks 500 students who scan at the same moment', async () => {
  const s = await school(500);
  const people = await seedLogins(s, await tenantOf(s.slug), 500);
  const id = await start(s);
  const code = await codeNow(s, id);
  const signed = people.map((p) => ({ p, sig: p.device.sign(code) }));
  const t = performance.now();
  const r = await Promise.all(signed.map(({ p, sig }) => scan(s, p, code, sig)));
  const ms = Math.round(performance.now() - t);
  console.log(`500 simultaneous scans finished in ${ms} ms`);
  expect(r.filter((x) => x.result !== 'present')).toEqual([]);
  expect((await detail(s, id)).session.present).toBe(500);
  expect(ms).toBeLessThan(15_000);
}, 60_000);

describe('phones', () => {
  it('ties each student to one phone and each phone to one student', async () => {
    const s = await school();
    const a = await student(s, 0);
    const login = (rollNo: string, device: ReturnType<typeof phone>) => call('POST', s.slug, '/api/student/login', { body: { rollNo, password: PASSWORD, device: device.key } });
    expect((await login(a.rollNo.toLowerCase(), a.device)).status).toBe(200);
    expect((await login(a.rollNo, phone())).json.error.code).toBe('device_locked');
    const c = s.codes[1]!;
    const act = (device: ReturnType<typeof phone>) => call('POST', s.slug, '/api/student/activate', { body: { ...c, password: PASSWORD, device: device.key } });
    expect((await act(a.device)).json.error.code).toBe('device_taken');
    expect((await act(phone())).status).toBe(200); // the refusal did not use up the code
    expect((await act(phone())).json.error.code).toBe('wrong_activation');
  });

  it('needs a reason to reset, signs the old phone out, and still blocks reuse in the same session', async () => {
    const s = await school();
    const a = await student(s, 0);
    const id = await start(s);
    const code = await codeNow(s, id);
    await scan(s, a, code);
    const url = `/api/students/${a.id}/reset-device`;
    expect((await call('POST', s.slug, url, { cookie: s.cookie, body: { reason: '' } })).status).toBe(400);
    expect((await call('POST', s.slug, url, { cookie: s.cookie, body: { reason: 'Lost phone' } })).status).toBe(200);
    expect((await call('GET', s.slug, '/api/student/home', { cookie: a.cookie })).status).toBe(401);
    // The same phone now registers to a second student and tries the same session.
    const b = await student(s, 1, a.device);
    expect((await scan(s, b, code)).result).toBe('device');
    const log = (await call('GET', s.slug, '/api/audit-log', { cookie: s.cookie })).json.entries.find((e: any) => e.action === 'student.device_reset');
    expect(log).toMatchObject({ actorName: 'Test Owner', targetName: 'Student 1', metadata: { reason: 'Lost phone' } });
  });

  it('lets a student who forgot their password set a new one, only on their own phone', async () => {
    const s = await school();
    const a = await student(s);
    const { code } = (await call('POST', s.slug, `/api/students/${a.id}/activation-code`, { cookie: s.cookie })).json;
    const set = (device: ReturnType<typeof phone>) => call('POST', s.slug, '/api/student/activate', { body: { rollNo: a.rollNo, code, password: 'a brand new password', device: device.key } });
    expect((await set(phone())).json.error.code).toBe('device_locked');
    expect((await set(a.device)).status).toBe(200);
    const login = (password: string) => call('POST', s.slug, '/api/student/login', { body: { rollNo: a.rollNo, password, device: a.device.key } });
    expect((await login(PASSWORD)).status).toBe(401);
    expect((await login('a brand new password')).status).toBe(200);
  });

  it('refuses a made-up device key', async () => {
    const s = await school();
    const bad = { x: 'A'.repeat(43), y: 'B'.repeat(43) };
    expect((await call('POST', s.slug, '/api/student/activate', { body: { ...s.codes[0]!, password: PASSWORD, device: bad } })).json.error.code).toBe('bad_device_key');
  });

  it('locks a student login after repeated wrong passwords and keeps staff and student logins apart', async () => {
    const s = await school();
    const a = await student(s);
    for (let i = 0; i < 8; i++) await call('POST', s.slug, '/api/student/login', { body: { rollNo: a.rollNo, password: 'wrong', device: a.device.key } });
    expect((await call('POST', s.slug, '/api/student/login', { body: { rollNo: a.rollNo, password: PASSWORD, device: a.device.key } })).status).toBe(429);
    const token = a.cookie.split('=')[1];
    expect((await call('GET', s.slug, '/api/students', { cookie: `att_session=${token}` })).status).toBe(401);
    expect((await call('GET', s.slug, '/api/student/home', { cookie: s.cookie.replace('att_session', 'att_student') })).status).toBe(401);
  });

  it('shuts out a student whose access is turned off', async () => {
    const s = await school();
    const a = await student(s);
    await call('PUT', s.slug, `/api/students/${a.id}/disabled`, { cookie: s.cookie, body: { disabled: true } });
    expect((await call('GET', s.slug, '/api/student/home', { cookie: a.cookie })).status).toBe(401);
    expect((await call('POST', s.slug, '/api/student/login', { body: { rollNo: a.rollNo, password: PASSWORD, device: a.device.key } })).status).toBe(401);
  });
});

describe('sessions', () => {
  it('allows one open session per batch and respects the time limit', async () => {
    const s = await school();
    const go = (windowMinutes?: number) => call('POST', s.slug, '/api/sessions', { cookie: s.cookie, body: { batchId: s.batchId, windowMinutes } });
    expect((await go(16)).json.error.code).toBe('window_too_long');
    const r = await Promise.all([go(), go(), go()]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409]);
    const d = await detail(s, r.find((x) => x.status === 201)!.json.id);
    expect(Date.parse(d.session.endsAt) - Date.parse(d.session.startedAt)).toBe(300_000);
    expect((await call('PATCH', s.slug, '/api/tenant', { cookie: s.cookie, body: { windowMinutes: 20 } })).json.error.fields.maxWindowMinutes).toBeTruthy();
    expect((await call('PATCH', s.slug, '/api/tenant', { cookie: s.cookie, body: { windowMinutes: 10, rotateSeconds: 30 } })).status).toBe(200);
  });

  it('keeps past registers unchanged when students move', async () => {
    const s = await school();
    const id = await start(s);
    await call('POST', s.slug, `/api/sessions/${id}/close`, { cookie: s.cookie });
    await call('PATCH', s.slug, `/api/students/${s.students[0]!.id}`, { cookie: s.cookie, body: { name: 'Student 1', batchIds: [] } });
    expect((await detail(s, id)).roster).toHaveLength(2);
    const next = await start(s);
    expect((await detail(s, next)).roster).toHaveLength(1);
  });

  it('refuses to start for an empty batch', async () => {
    const s = await school();
    const b = (await call('POST', s.slug, '/api/batches', { cookie: s.cookie, body: { name: 'Empty', courseId: s.courseId } })).json.id;
    expect((await call('POST', s.slug, '/api/sessions', { cookie: s.cookie, body: { batchId: b } })).json.error.code).toBe('batch_empty');
    expect((await call('GET', s.slug, '/api/sessions', { cookie: s.cookie })).json.sessions).toEqual([]);
  });
});

describe('corrections', () => {
  it('needs a reason, flags the record and keeps every change', async () => {
    const s = await school();
    const a = await student(s);
    const id = await start(s);
    const put = (studentId: string, status: string, reason = 'Phone battery died', cookie = s.cookie) => call('PUT', s.slug, `/api/sessions/${id}/records/${studentId}`, { cookie, body: { status, reason } });
    expect((await put(a.id, 'present', ' ')).status).toBe(400);
    expect((await put(a.id, 'absent', 'Left the room')).status).toBe(200);
    expect((await scan(s, a, await codeNow(s, id))).result).toBe('overruled');
    expect((await put(a.id, 'present')).status).toBe(200);
    expect((await put(a.id, 'present')).json.error.code).toBe('no_change');
    const row = (await detail(s, id)).roster[0];
    expect(row).toMatchObject({ status: 'present', method: 'manual', markedBy: 'Test Owner', reason: 'Phone battery died', changes: 2 });
    const { changes } = (await call('GET', s.slug, `/api/sessions/${id}/records/${a.id}/changes`, { cookie: s.cookie })).json;
    expect(changes.map((c: any) => [c.from, c.to])).toEqual([[null, 'absent'], ['absent', 'present']]);
    expect((await put(randomUUID(), 'present')).status).toBe(404);
  });

  it('lets an excused student scan in, and records the change', async () => {
    const s = await school();
    const a = await student(s);
    const id = await start(s);
    await call('PUT', s.slug, `/api/sessions/${id}/records/${a.id}`, { cookie: s.cookie, body: { status: 'excused', reason: 'Medical leave' } });
    expect((await scan(s, a, await codeNow(s, id))).result).toBe('present');
    expect((await detail(s, id)).roster[0]).toMatchObject({ status: 'present', method: 'qr', reason: null, changes: 2 });
  });

  it('keeps history append-only in the database', async () => {
    for (const q of ['UPDATE attendance_changes SET reason = $$x$$', 'DELETE FROM attendance_records', 'DELETE FROM scan_attempts', 'DELETE FROM session_roster', 'UPDATE scan_attempts SET reason = $$late$$']) {
      await expect(h.pool.query(q), q).rejects.toMatchObject({ code: '42501' });
    }
  });
});

describe('trainers', () => {
  it('only reach batches they are assigned to, even in their own branch', async () => {
    const s = await school();
    const t = await h.member(s, 'trainer', s.branchId);
    const o = { cookie: t.cookie };
    const id = await start(s);
    expect((await call('GET', s.slug, '/api/batches', o)).json.batches).toEqual([]);
    expect((await call('GET', s.slug, '/api/students', o)).json.total).toBe(0);
    for (const url of [`/api/sessions/${id}`, `/api/sessions/${id}/live`]) expect((await call('GET', s.slug, url, o)).status).toBe(404);
    expect((await call('POST', s.slug, `/api/sessions/${id}/close`, o)).status).toBe(404);
    expect((await call('POST', s.slug, '/api/sessions', { ...o, body: { batchId: s.batchId } })).status).toBe(404);

    await call('PATCH', s.slug, `/api/batches/${s.batchId}`, { cookie: s.cookie, body: { name: 'Batch A', trainerIds: [t.id] } });
    expect((await call('GET', s.slug, '/api/students', o)).json.total).toBe(2);
    expect((await call('GET', s.slug, `/api/sessions/${id}/live`, o)).json.code.url).toContain('/m/');
    expect((await call('POST', s.slug, `/api/sessions/${id}/close`, o)).status).toBe(200);
    const put = (status: string) => call('PUT', s.slug, `/api/sessions/${id}/records/${s.students[0]!.id}`, { ...o, body: { status, reason: 'Was here' } });
    expect((await put('present')).status).toBe(200);
    expect((await put('excused')).status).toBe(403);
    expect((await call('POST', s.slug, '/api/students', { ...o, body: { rollNo: 'X', name: 'X', branchId: s.branchId } })).status).toBe(403);
    expect((await call('POST', s.slug, `/api/students/${s.students[0]!.id}/reset-device`, { ...o, body: { reason: 'No reason' } })).status).toBe(403);
    expect((await call('GET', s.slug, '/api/dashboard', o)).json).toMatchObject({ students: 2, sessionsThisMonth: 1, period: { present: 1, absent: 1, sessions: 1 } });
  });
});

describe('import', () => {
  const row = (o: Record<string, string>) => ({ roll_no: 'N1', name: 'New One', branch: 'Main', course: 'Python', batch: 'Batch A', email: '', phone: '', ...o });
  const run = (s: { slug: string; cookie: string }, rows: unknown[], commit = true) => call('POST', s.slug, '/api/import/students', { cookie: s.cookie, body: { commit, rows } });

  it('previews without saving, then saves everything', async () => {
    const s = await school();
    const rows = [row({}), row({ batch: 'Evening' }), row({ roll_no: 'n2', name: 'New Two', course: 'Java', batch: 'J1', email: 'Two@X.test' })];
    const p = (await run(s, rows, false)).json;
    expect(p).toMatchObject({ issues: [], newStudents: 2, newCourses: ['Java'], newBatches: ['Evening', 'J1'], enrolments: 3, committed: false, codes: [] });
    expect((await call('GET', s.slug, '/api/students', { cookie: s.cookie })).json.total).toBe(2);
    const r = (await run(s, rows)).json;
    expect(r.committed).toBe(true);
    expect(r.codes.map((c: any) => c.rollNo)).toEqual(['N1', 'N2']);
    const two = (await call('GET', s.slug, '/api/students?q=new%20two', { cookie: s.cookie })).json.students[0];
    expect(two).toMatchObject({ rollNo: 'N2', email: 'two@x.test', batches: [{ name: 'J1' }] });
  });

  it('saves nothing if any row is wrong, and says which', async () => {
    const s = await school();
    const r = (await run(s, [row({}), row({ roll_no: 'N2', name: '' }), row({ roll_no: 'N3', branch: 'Nowhere' }), row({ roll_no: 'N4', email: 'bad' }), row({}), row({ roll_no: 'R0001', name: 'Someone Else' }), row({ roll_no: 'R0001', name: 'Student 1' })])).json;
    expect(r.committed).toBe(false);
    expect(r.issues.map((i: any) => [i.row, i.column, i.code])).toEqual([
      [3, 'name', 'required'], [4, 'branch', 'unknown_branch'], [5, 'email', 'bad_email'], [6, 'batch', 'duplicate'], [7, 'name', 'name_mismatch'], [8, 'batch', 'already_enrolled'],
    ]);
    expect((await call('GET', s.slug, '/api/students', { cookie: s.cookie })).json.total).toBe(2);
  });

  it('keeps a branch admin inside their branch', async () => {
    const s = await school();
    await h.branch(s, 'Other');
    const ba = await h.member(s, 'branch_admin', s.branchId);
    const r = (await run({ slug: s.slug, cookie: ba.cookie }, [row({ branch: 'Other' })])).json;
    expect(r.issues[0].code).toBe('branch_denied');
  });
});

it('tells open screens when something changes, without leaking details', async () => {
  const s = await school();
  const a = await student(s);
  const id = await start(s);
  await h.app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = h.app.server.address() as { port: number };
  const { request } = await import('node:http');
  let text = '';
  const req = request({ port, host: '127.0.0.1', path: '/api/events', headers: { host: `${s.slug}.localhost:3000`, cookie: s.cookie } }, (res) => res.on('data', (d) => (text += d)));
  req.end();
  await expect.poll(() => text).toContain('connected');
  await new Promise((r) => setTimeout(r, 200));
  await scan(s, a, await codeNow(s, id));
  await expect.poll(() => text, { timeout: 3000 }).toContain(`data: {"type":"scan","sessionId":"${id}"}`);
  expect(text).not.toContain('Student');
  req.destroy();
});

it('keeps marking attendance while Redis is down', async () => {
  const s = await school();
  const a = await student(s);
  const id = await start(s);
  const code = await codeNow(s, id);
  const dead = new Redis(1, '127.0.0.1', { maxRetriesPerRequest: 1, enableOfflineQueue: false, retryStrategy: () => null });
  dead.on('error', () => {});
  const app = await buildApp({ ...h.deps, redis: dead });
  try {
    const res = await app.inject({ method: 'POST', url: '/api/student/scan', headers: { host: `${s.slug}.localhost:3000`, origin: `http://${s.slug}.localhost:3000`, cookie: a.cookie }, payload: { code, signature: a.device.sign(code) } });
    expect(res.json()).toMatchObject({ result: 'present' });
  } finally {
    await app.close();
    dead.disconnect();
  }
});
