import { expect, it } from 'vitest';
import { cleanUp, sendDueEmails } from '../../apps/worker/src/jobs.ts';
import { harness } from './harness.ts';

const h = await harness();

// Other test files queue emails in the same database, so these checks only look at their own institution.
const outbox = async (slug: string) =>
  (await h.owner.query(`SELECT o.* FROM email_outbox o JOIN tenants t ON t.id = o.tenant_id WHERE t.slug = $1 ORDER BY o.id`, [slug])).rows;

it('sends each email once, erases the link, and retries failures', async () => {
  const a = await h.institution();
  const sent: { to: string; text: string; html: string }[] = [];
  const mine = (m: { to: string }) => m.to === a.email;
  // Mail belonging to other test files is refused, which keeps its link in place for them.
  const failing = { sendMail: async () => { throw new Error('mail server down'); } };
  const working = { sendMail: async (m: any) => { if (!mine(m)) throw new Error('not ours'); sent.push(m); } };
  const drain = async (mail: any) => {
    await h.owner.query(`UPDATE email_outbox SET next_attempt_at = now() WHERE tenant_id = (SELECT id FROM tenants WHERE slug = $1)`, [a.slug]);
    for (let i = 0; i < 50; i++) {
      await Promise.all([sendDueEmails(h.workerPool, mail, 'x@y.test'), sendDueEmails(h.workerPool, mail, 'x@y.test')]);
      const { rows } = await h.owner.query(`SELECT 1 FROM email_outbox o JOIN tenants t ON t.id = o.tenant_id WHERE t.slug = $1 AND o.status = 'pending' AND next_attempt_at <= now()`, [a.slug]);
      if (!rows.length) return;
    }
  };
  await drain(failing);
  expect((await outbox(a.slug))[0]).toMatchObject({ status: 'pending', attempts: 1, last_error: 'mail server down' });
  await drain(working);
  expect((await outbox(a.slug))[0]).toMatchObject({ status: 'sent', attempts: 2, payload: {} });
  expect(sent).toHaveLength(1);
  expect(sent[0]!.text).toContain(`http://${a.slug}.localhost:3000/verify#token=`);
});

it('removes expired sessions only', async () => {
  const a = await h.institution();
  await h.call('POST', a.slug, '/api/auth/login', { body: { email: a.email, password: 'correct horse battery' } });
  const count = async () => (await h.owner.query(`SELECT count(*)::int n FROM auth_sessions s JOIN tenants t ON t.id = s.tenant_id WHERE t.slug = $1`, [a.slug])).rows[0].n;
  expect(await count()).toBe(2);
  await h.owner.query(`UPDATE auth_sessions SET expires_at = now() - interval '1 minute' WHERE id = (SELECT s.id FROM auth_sessions s JOIN tenants t ON t.id = s.tenant_id WHERE t.slug = $1 LIMIT 1)`, [a.slug]);
  await cleanUp(h.workerPool);
  expect(await count()).toBe(1);
});
