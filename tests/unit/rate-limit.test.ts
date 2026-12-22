import { Redis } from 'ioredis';
import { afterAll, expect, it } from 'vitest';
import { RateLimiter } from '../../apps/api/src/security.ts';

// Nothing listens on this port.
const redis = new Redis('redis://127.0.0.1:1', { maxRetriesPerRequest: 1, enableOfflineQueue: false, retryStrategy: () => null });
redis.on('error', () => {});
afterAll(() => redis.disconnect());

it('keeps limiting attempts when Redis is down', async () => {
  const limiter = new RateLimiter(redis);
  for (let i = 0; i < 3; i++) await limiter.hit('k', 3, 60);
  await expect(limiter.hit('k', 3, 60)).rejects.toMatchObject({ status: 429 });
  await limiter.hit('other', 3, 60);
  await limiter.clear('k');
  await limiter.hit('k', 3, 60);
});
