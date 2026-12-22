import { createPool } from '@att/db';
import nodemailer from 'nodemailer';
import { Redis } from 'ioredis';
import { channelFor } from '../../api/src/events.ts';
import { cleanUp, closeDueSessions, sendDueEmails } from './jobs.ts';

const pool = createPool('att_worker', process.env.DB_WORKER_PASSWORD, undefined, 4);
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6380', { maxRetriesPerRequest: 1, enableOfflineQueue: false });
redis.on('error', () => {}); // only screen refresh hints depend on it
const mail = nodemailer.createTransport(process.env.SMTP_URL ?? 'smtp://localhost:1025');
const from = process.env.MAIL_FROM || 'no-reply@localhost';
const log = (level: string, msg: string, extra = {}) => console.log(JSON.stringify({ level, time: new Date().toISOString(), service: 'worker', msg, ...extra }));

let running = true;
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => (running = false));

log('info', 'Worker started');
let nextCleanUp = 0;
while (running) {
  let sent = 0;
  try {
    for (const s of await closeDueSessions(pool)) {
      log('info', 'Closed session', { sessionId: s.id });
      redis.publish(channelFor(s.tenant_id), JSON.stringify({ type: 'session', sessionId: s.id })).catch(() => {});
    }
    sent = await sendDueEmails(pool, mail, from);
    if (sent) log('info', 'Processed emails', { count: sent });
    if (Date.now() > nextCleanUp) {
      await cleanUp(pool);
      nextCleanUp = Date.now() + 3600_000;
    }
  } catch (e) {
    log('error', 'Job failed', { error: (e as Error).message });
  }
  if (!sent) await new Promise((r) => setTimeout(r, 1000));
}
redis.disconnect();
await pool.end();
