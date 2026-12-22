import { schema, type Tx } from '@att/db';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { tenantUrl, type Config } from '../config.ts';
import type { RouteDeps } from '../app.ts';
import { hashToken, newToken } from '../security.ts';

export type Routes = FastifyPluginAsyncZod<RouteDeps>;

export const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
export const personName = z.string().trim().min(1, 'Enter a name').max(120);
export const password = z.string().min(10, 'Use at least 10 characters').max(200);
export const idParam = z.object({ id: z.uuid() });

type Purpose = 'verify_email' | 'reset_password' | 'invite';
const LINKS: Record<Purpose, { path: string; hours: number }> = {
  verify_email: { path: '/verify', hours: 48 },
  reset_password: { path: '/reset-password', hours: 1 },
  invite: { path: '/accept-invite', hours: 24 * 7 },
};

/** Creates a single-use link, cancels older ones of the same kind, and queues the email in the same transaction. */
export async function emailLink(
  tx: Tx,
  config: Config,
  tenant: { id: string; slug: string; name: string },
  user: { id: string; name: string; email: string },
  purpose: Purpose,
) {
  const { authTokens: t, emailOutbox } = schema;
  await tx.update(t).set({ usedAt: sql`now()` }).where(and(eq(t.userId, user.id), eq(t.purpose, purpose), isNull(t.usedAt)));
  const token = newToken();
  const { path, hours } = LINKS[purpose];
  await tx.insert(t).values({
    tenantId: tenant.id, userId: user.id, purpose, tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + hours * 3600_000),
  });
  // The token sits after "#", so it never reaches server logs or Referer headers.
  const link = tenantUrl(config.rootUrl, tenant.slug, `${path}#token=${token}`);
  await tx.insert(emailOutbox).values({
    tenantId: tenant.id, toEmail: user.email, template: purpose,
    payload: { name: user.name, institution: tenant.name, link },
  });
}

/** Uses up a token. The single UPDATE means two requests at once cannot both succeed. */
export async function consumeToken(tx: Tx, token: string, purpose: Purpose): Promise<string | null> {
  const { authTokens: t } = schema;
  const [row] = await tx
    .update(t)
    .set({ usedAt: sql`now()` })
    .where(and(eq(t.tokenHash, hashToken(token)), eq(t.purpose, purpose), isNull(t.usedAt), gt(t.expiresAt, sql`now()`)))
    .returning({ userId: t.userId });
  return row?.userId ?? null;
}
