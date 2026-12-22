import { isUsableSlug } from '@att/core';
import { pgCode, resolveTenant, schema, withTenant } from '@att/db';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { tenantUrl } from '../config.ts';
import { AppError } from '../errors.ts';
import { hashPassword } from '../security.ts';
import { email, emailLink, password, personName, type Routes } from './shared.ts';

const slug = z.string().trim().toLowerCase();

export const signupRoutes: Routes = async (app, { pool, config, limiter }) => {
  app.get('/api/signup/address/:slug', { config: { access: 'open' }, schema: { params: z.object({ slug }) } }, async (req) => {
    await limiter.hit(`address:${req.ip}`, 120, 60);
    const s = req.params.slug;
    if (!isUsableSlug(s)) return { available: false, reason: 'invalid' as const };
    return (await resolveTenant(pool, s)) ? { available: false, reason: 'taken' as const } : { available: true };
  });

  app.post('/api/signup', {
    config: { access: 'open' },
    schema: {
      body: z.object({
        institutionName: z.string().trim().min(2, 'Enter your institution’s name').max(120),
        slug: slug.refine(isUsableSlug, 'Use 3–40 letters, numbers or hyphens'),
        name: personName,
        email,
        password,
      }),
    },
  }, async (req, reply) => {
    await limiter.hit(`signup:${req.ip}`, config.signupsPerHour, 3600);
    const b = req.body;
    const passwordHash = await hashPassword(b.password);
    const tenant = { id: randomUUID(), slug: b.slug, name: b.institutionName };
    try {
      await withTenant(pool, tenant.id, async (tx) => {
        await tx.insert(schema.tenants).values(tenant);
        const [user] = await tx
          .insert(schema.users)
          .values({ tenantId: tenant.id, email: b.email, name: b.name, passwordHash, status: 'active' })
          .returning();
        await tx.insert(schema.roleAssignments).values({ tenantId: tenant.id, userId: user!.id, role: 'owner' });
        await emailLink(tx, config, tenant, user!, 'verify_email');
        await tx.insert(schema.auditLog).values({
          tenantId: tenant.id, actorUserId: user!.id, action: 'tenant.created', targetType: 'tenant', targetId: tenant.id, ip: req.ip,
        });
      });
    } catch (e) {
      if (pgCode(e) === '23505') throw new AppError(409, 'address_taken', 'That web address is already taken.', { slug: 'Already taken' });
      throw e;
    }
    return reply.status(201).send({ slug: b.slug, url: tenantUrl(config.rootUrl, b.slug, '/login') });
  });
};
