import type { Redis } from 'ioredis';

/**
 * "Something changed" hints for open screens. They carry no names or numbers: each screen then asks the
 * API for what it is allowed to see. Losing one is harmless, because screens also refresh on a timer.
 */
export interface LiveEvent { type: 'session' | 'scan' | 'activity'; sessionId?: string }
type Listener = (e: LiveEvent) => void;
export const channelFor = (tenantId: string) => `att:events:${tenantId}`;

export class Events {
  private listeners = new Map<string, Set<Listener>>();
  private pub: Redis;
  private sub: Redis;
  constructor(redis: Redis) {
    // Subscribing takes over a connection, so it needs its own.
    this.pub = redis.duplicate({ keyPrefix: '' });
    this.sub = redis.duplicate({ keyPrefix: '', enableOfflineQueue: true, maxRetriesPerRequest: null });
    for (const c of [this.pub, this.sub]) c.on('error', () => {});
    this.sub.on('message', (channel: string, data: string) => {
      const e = JSON.parse(data) as LiveEvent;
      for (const l of this.listeners.get(channel) ?? []) l(e);
    });
  }
  publish(tenantId: string, e: LiveEvent): void {
    this.pub.publish(channelFor(tenantId), JSON.stringify(e)).catch(() => {});
  }
  listen(tenantId: string, l: Listener): () => void {
    const ch = channelFor(tenantId);
    let set = this.listeners.get(ch);
    if (!set) {
      this.listeners.set(ch, (set = new Set()));
      this.sub.subscribe(ch).catch(() => {});
    }
    set.add(l);
    return () => {
      set.delete(l);
      if (!set.size && this.listeners.get(ch) === set) {
        this.listeners.delete(ch);
        this.sub.unsubscribe(ch).catch(() => {});
      }
    };
  }
  close() {
    this.pub.disconnect();
    this.sub.disconnect();
  }
}
