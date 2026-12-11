import { createHash } from 'node:crypto';
import { RedisClient } from 'bun';
import { env } from '../config/env';
import type { MdsUser } from './mds';

/**
 * Where checked MDS sessions are remembered: Redis when REDIS_HOST is set (shared by every API
 * container, survives restarts), else memory. If Redis stops answering, memory takes over until
 * it is back, so sign-in never depends on Redis.
 *
 * Keys hold a hash of the session id, never the id itself. They live for SESSION_GRACE_MINUTES
 * (the "MDS is down" fallback window); the 5-minute freshness (SESSION_CACHE_SECONDS) is checked
 * on read.
 */

export type CachedSession = { user: MdsUser; checkedAt: number };

const memory = new Map<string, CachedSession>();
const keyOf = (sessionId: string) => `drive:mds-session:${createHash('sha256').update(sessionId).digest('hex')}`;
const ttlSeconds = () => env.SESSION_GRACE_MINUTES * 60;

const redisUrl = () => {
  const auth = env.REDIS_PASSWORD ? `:${encodeURIComponent(env.REDIS_PASSWORD)}@` : '';
  return `redis://${auth}${env.REDIS_HOST}:${env.REDIS_PORT}`;
};
const where = () => `${env.REDIS_HOST}:${env.REDIS_PORT}`;

let redis: RedisClient | null = null;
let reported: 'up' | 'down' | null = null; // say each change once, not on every retry
const live = () => !!redis?.connected;

if (env.REDIS_HOST) {
  // No offline queue: while Redis is away, calls fail at once and memory is used instead.
  const client = new RedisClient(redisUrl(), { connectionTimeout: 5_000, enableOfflineQueue: false, autoReconnect: true, maxRetries: 1_000_000 });
  redis = client;
  const down = (err?: Error) => {
    const why = err?.message || 'no answer';
    const hint = /closed|auth|pass/i.test(why) ? ' (wrong or missing REDIS_PASSWORD?)' : '';
    if (reported !== 'down') console.error(`Redis not connected (${where()}): ${why}${hint}. Sign-ins are cached in memory until it is back.`);
    reported = 'down';
  };
  const up = () => {
    if (reported !== 'up') console.log(`Redis connected (${where()}): sign-ins are cached there`);
    reported = 'up';
  };
  client.onconnect = up;
  client.onclose = (err) => down(err);
  client.connect().catch(down);
  // A ping every 10 s notices a Redis that went away quietly, and logs when it is back.
  setInterval(() => {
    if (!client.connected) return down();
    client.ping().then(up, down);
  }, 10_000).unref();
}

export const sessionCacheKind = () => (env.REDIS_HOST ? `redis ${where()}` : 'memory');

export async function getCachedSession(sessionId: string): Promise<CachedSession | undefined> {
  if (redis && live()) {
    try {
      const raw = await redis.get(keyOf(sessionId));
      return raw ? (JSON.parse(raw) as CachedSession) : undefined;
    } catch {
      /* fall through to memory */
    }
  }
  return memory.get(sessionId);
}

export async function setCachedSession(sessionId: string, entry: CachedSession): Promise<void> {
  memory.set(sessionId, entry);
  if (redis && live()) {
    try {
      await redis.send('SET', [keyOf(sessionId), JSON.stringify(entry), 'EX', String(ttlSeconds())]);
    } catch {
      /* memory has it */
    }
  }
}

export async function deleteCachedSession(sessionId: string): Promise<void> {
  memory.delete(sessionId);
  if (redis && live()) {
    try {
      await redis.del(keyOf(sessionId));
    } catch {
      /* the key ends by itself */
    }
  }
}

// Drop old memory entries now and then so the map does not grow forever.
setInterval(() => {
  const limit = Date.now() - ttlSeconds() * 1000;
  for (const [k, v] of memory) if (v.checkedAt < limit) memory.delete(k);
}, 10 * 60_000).unref();
