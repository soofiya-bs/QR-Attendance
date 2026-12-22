import type { AuditEntry, TenantPublic } from '@att/core';
import { schema } from '@att/db';
import { desc, eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import type { Routes } from './shared.ts';

const { tenants, auditLog, users } = schema;
const zones = new Set([...Intl.supportedValuesOf('timeZone'), 'Asia/Kolkata', 'UTC']);

export const tenantRoutes: Routes = async (app) => {
  app.get('/api/tenant', { config: { access: 'tenant' } }, async (req): Promise<TenantPublic> => ({ slug: req.tenant.slug, name: req.tenant.name }));

  app.patch('/api/tenant', {
    config: { access: 'user', permission: 'settings.manage' },
    schema: {
      body: z.object({
        name: z.string().trim().min(2, 'Enter a name').max(120).optional(),
        timezone: z.string().refine((z) => zones.has(z), 'Choose a timezone from the list').optional(),
        windowMinutes: z.number().int().min(1, 'From 1 to 60').max(60, 'From 1 to 60').optional(),
        maxWindowMinutes: z.number().int().min(1, 'From 1 to 60').max(60, 'From 1 to 60').optional(),
        rotateSeconds: z.number().int().min(5, 'From 5 to 60').max(60, 'From 5 to 60').optional(),
      }).refine((b) => Object.keys(b).length > 0, 'Nothing to change'),
    },
  }, async (req) => {
    await req.db(async (tx) => {
      const [t] = await tx.select().from(tenants).for('update');
      if ((req.body.windowMinutes ?? t!.windowMinutes) > (req.body.maxWindowMinutes ?? t!.maxWindowMinutes)) {
        throw new AppError(400, 'invalid_input', 'Please check the highlighted fields.', { maxWindowMinutes: 'Must be at least the usual time' });
      }
      await tx.update(tenants).set({ ...req.body, updatedAt: sql`now()` }).where(eq(tenants.id, req.tenant.id));
      await req.audit(tx, 'tenant.updated', { type: 'tenant', id: req.tenant.id }, { changed: Object.keys(req.body) });
    });
    return { ok: true };
  });

  app.get('/api/audit-log', {
    config: { access: 'user', permission: 'audit.read' },
    schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), before: z.uuid().optional() }) },
  }, async (req): Promise<{ entries: AuditEntry[]; next: string | null }> => {
    const { limit, before } = req.query;
    return req.db(async (tx) => {
      const rows = await tx
        .select({
          id: auditLog.id, action: auditLog.action, metadata: auditLog.metadata, ip: auditLog.ip, createdAt: auditLog.createdAt,
          actorName: users.name,
          targetName: sql<string | null>`CASE ${auditLog.targetType}
            WHEN 'user' THEN (SELECT u2.name FROM users u2 WHERE u2.id = ${auditLog.targetId})
            WHEN 'student' THEN (SELECT s.name FROM students s WHERE s.id = ${auditLog.targetId})
            WHEN 'course' THEN (SELECT c.name FROM courses c WHERE c.id = ${auditLog.targetId})
            WHEN 'batch' THEN (SELECT ba.name FROM batches ba WHERE ba.id = ${auditLog.targetId})
            WHEN 'branch' THEN (SELECT b.name FROM branches b WHERE b.id = ${auditLog.targetId}) END`,
        })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.actorUserId))
        .where(before ? lt(auditLog.id, before) : undefined)
        .orderBy(desc(auditLog.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
      return { entries: page, next: rows.length > limit ? page.at(-1)!.id : null };
    });
  });
};
