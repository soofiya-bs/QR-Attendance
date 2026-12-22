import { createPool } from '@att/db';
import { Redis } from 'ioredis';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

const pool = createPool('att_app', process.env.DB_APP_PASSWORD);
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6380', { maxRetriesPerRequest: 1, enableOfflineQueue: false });
const app = await buildApp({ config: loadConfig(), pool, redis });
redis.on('error', (e) => app.log.warn({ err: e.message }, 'Redis unavailable'));
await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: process.env.API_HOST ?? '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await pool.end();
    redis.disconnect();
    process.exit(0);
  });
}
