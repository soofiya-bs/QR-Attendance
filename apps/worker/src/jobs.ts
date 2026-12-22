import type pg from 'pg';
import type { Transporter } from 'nodemailer';
import { renderEmail } from './emails.ts';

const MAX_ATTEMPTS = 8;

interface OutboxRow { id: string; to_email: string; template: string; payload: Record<string, string>; attempts: number }

/** Sends up to 20 due emails. SKIP LOCKED lets several workers run without sending anything twice. */
export async function sendDueEmails(pool: pg.Pool, mail: Pick<Transporter, 'sendMail'>, from: string): Promise<number> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const { rows } = await db.query<OutboxRow>(
      `SELECT id, to_email, template, payload, attempts FROM email_outbox
       WHERE status = 'pending' AND next_attempt_at <= now() ORDER BY next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED`,
    );
    for (const r of rows) {
      try {
        await mail.sendMail({ from, to: r.to_email, ...renderEmail(r.template, r.payload) });
        // The payload holds a sign-in link, so it is erased once delivered.
        await db.query(`UPDATE email_outbox SET status = 'sent', sent_at = now(), attempts = attempts + 1, payload = '{}', last_error = NULL WHERE id = $1`, [r.id]);
      } catch (e) {
        const attempts = r.attempts + 1;
        await db.query(
          `UPDATE email_outbox SET attempts = $2, last_error = $3, status = $4, next_attempt_at = now() + make_interval(secs => $5) WHERE id = $1`,
          [r.id, attempts, (e as Error).message.slice(0, 500), attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', Math.min(3600, 5 * 2 ** attempts)],
        );
      }
    }
    await db.query('COMMIT');
    return rows.length;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}

/** Records the close of sessions whose time is up. Scans were already refused from that moment by the API. */
export async function closeDueSessions(pool: pg.Pool): Promise<{ id: string; tenant_id: string }[]> {
  const { rows } = await pool.query<{ id: string; tenant_id: string }>(
    `WITH done AS (
       UPDATE attendance_sessions SET closed_at = ends_at WHERE id IN (
         SELECT id FROM attendance_sessions WHERE closed_at IS NULL AND ends_at <= now() ORDER BY ends_at LIMIT 500 FOR UPDATE SKIP LOCKED
       ) RETURNING id, tenant_id
     ), logged AS (
       INSERT INTO audit_log (tenant_id, action, metadata) SELECT tenant_id, 'session.auto_closed', jsonb_build_object('sessionId', id) FROM done
     )
     SELECT id, tenant_id FROM done`,
  );
  return rows;
}

export async function cleanUp(pool: pg.Pool): Promise<void> {
  await pool.query('DELETE FROM auth_sessions WHERE expires_at < now()');
  await pool.query('DELETE FROM student_sessions WHERE expires_at < now()');
  await pool.query(`DELETE FROM auth_tokens WHERE expires_at < now() - interval '7 days'`);
}
