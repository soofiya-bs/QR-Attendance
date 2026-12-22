import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { Redis } from 'ioredis';
import { AppError } from './errors.ts';

const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 }; // OWASP minimum for Argon2id
export const hashPassword = (pw: string) => hash(pw, ARGON);

let decoy: Promise<string> | undefined;
/** Takes the same time whether or not the account exists, so timing does not reveal who has one. */
export async function checkPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  decoy ??= hashPassword(randomBytes(16).toString('hex'));
  const ok = await verify(stored ?? (await decoy), pw);
  return ok && !!stored;
}

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export class RateLimiter {
  private local = new Map<string, { n: number; until: number }>();
  constructor(private redis: Redis) {}

  /** Counts one attempt and throws once more than `max` happen within `seconds`. */
  async hit(key: string, max: number, seconds: number): Promise<void> {
    if ((await this.count(key, seconds)) > max) {
      throw new AppError(429, 'too_many_attempts', 'Too many attempts. Please wait a few minutes and try again.');
    }
  }

  async clear(key: string): Promise<void> {
    this.local.delete(key);
    await this.redis.del(`rl:${key}`).catch(() => {});
  }

  private async count(key: string, seconds: number): Promise<number> {
    try {
      const res = await this.redis.multi().set(`rl:${key}`, 0, 'EX', seconds, 'NX').incr(`rl:${key}`).exec();
      return Number(res?.[1]?.[1] ?? 0);
    } catch {
      // Redis is down: keep limiting inside this process instead of switching protection off.
      const now = Date.now();
      if (this.local.size > 10_000) for (const [k, v] of this.local) if (v.until < now) this.local.delete(k);
      const e = this.local.get(key);
      if (!e || e.until < now) {
        this.local.set(key, { n: 1, until: now + seconds * 1000 });
        return 1;
      }
      return ++e.n;
    }
  }
}
