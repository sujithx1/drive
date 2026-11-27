import { eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { nodes, type User } from '../db/schema';
import { getSetting } from './policy';

/**
 * Storage limits. A person's own limit (users.quota_mb) wins; otherwise the organisation
 * default (setting default_quota_mb). No limit set = unlimited. Files in the trash count.
 */
export async function quotaMbFor(user: User): Promise<number | null> {
  if (user.quotaMb !== null && user.quotaMb !== undefined) return user.quotaMb;
  const d = await getSetting<number | null>('default_quota_mb', null);
  return d && d > 0 ? d : null;
}

/** Bytes this person may still upload (Infinity when unlimited). */
export async function quotaLeft(user: User): Promise<number> {
  const mb = await quotaMbFor(user);
  if (mb === null) return Infinity;
  const [r] = await db.select({ used: sql<number>`coalesce(sum(${nodes.size}), 0)::float8` }).from(nodes).where(eq(nodes.ownerId, user.id));
  return Math.max(0, mb * 1024 * 1024 - (r?.used ?? 0));
}
