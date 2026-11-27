import { eq, or } from 'drizzle-orm';
import { env } from '../config/env';
import { db } from '../db';
import { users, type User } from '../db/schema';
import { AppError } from '../utils/response';
import { MdsUnreachableError, normalizePhone, validateMdsSession, type MdsUser } from './mds';

/**
 * MDS session id → local Drive user.
 * - A validated MDS session is remembered in memory for SESSION_CACHE_SECONDS.
 * - MDS says no → the session is over (401).
 * - MDS unreachable → a session checked within SESSION_GRACE_MINUTES keeps working.
 * - The local user (active, role) is read on every request, never cached.
 */

const cache = new Map<string, { user: MdsUser; checkedAt: number }>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ended = (msg = 'Your MDS sign-in has ended. Sign in again.') => new AppError(401, 'SESSION_ENDED', msg);

export const forgetSession = (id: string) => cache.delete(id);

export async function mdsUserFor(appSessionId: string, now = Date.now()): Promise<MdsUser> {
  if (!UUID.test(appSessionId)) throw ended();
  const hit = cache.get(appSessionId);
  if (hit && now - hit.checkedAt < env.SESSION_CACHE_SECONDS * 1000) return hit.user;
  try {
    const r = await validateMdsSession(appSessionId);
    if (r.kind === 'rejected') {
      cache.delete(appSessionId);
      throw ended();
    }
    if (r.user.status !== 'active') throw ended('Your MDS account is inactive.');
    if (r.user.userType === 'customer') throw new AppError(403, 'NO_ACCESS', 'Customer accounts cannot use Drive.');
    cache.set(appSessionId, { user: r.user, checkedAt: now });
    return r.user;
  } catch (err) {
    if (err instanceof MdsUnreachableError) {
      if (hit && now - hit.checkedAt < env.SESSION_GRACE_MINUTES * 60_000) return hit.user;
      throw new AppError(503, 'AUTH_UNREACHABLE', 'The MDS sign-in service cannot be reached right now. Try again in a minute.');
    }
    throw err;
  }
}

// Drop old cache entries now and then so the map does not grow forever.
setInterval(() => {
  const limit = Date.now() - env.SESSION_GRACE_MINUTES * 60_000;
  for (const [k, v] of cache) if (v.checkedAt < limit) cache.delete(k);
}, 10 * 60_000).unref();

const bootstrapPhones = () =>
  new Set(env.BOOTSTRAP_ADMIN_PHONES.split(',').map((p) => normalizePhone(p.trim())).filter(Boolean) as string[]);

/**
 * The local user for an MDS user: linked by MDS id, else by phone (an admin may add a phone
 * before the person's first sign-in). Anyone else with an active MDS staff account gets a new
 * user on first sign-in; phones in BOOTSTRAP_ADMIN_PHONES become admin.
 */
export async function localUserFor(mds: MdsUser, opts: { signIn?: boolean } = {}): Promise<User> {
  const conds = [eq(users.mdsUserId, mds.id)];
  if (mds.phone) conds.push(eq(users.phone, mds.phone));
  const rows = await db.select().from(users).where(or(...conds));
  let u = rows.find((r) => r.mdsUserId === mds.id) ?? rows.find((r) => !r.mdsUserId && r.phone === mds.phone);

  const admin = !!mds.phone && bootstrapPhones().has(mds.phone);
  if (!u) {
    [u] = await db
      .insert(users)
      .values({ mdsUserId: mds.id, phone: mds.phone, name: mds.name || mds.phone || 'User', email: mds.email, role: admin ? 'admin' : 'user' })
      .returning();
  }
  if (!u!.active) throw new AppError(403, 'NO_ACCESS', 'Your Drive access is turned off. Ask an admin.');

  if (opts.signIn) {
    [u] = await db
      .update(users)
      .set({
        mdsUserId: mds.id,
        lastLoginAt: new Date(),
        name: u!.name || mds.name,
        email: u!.email ?? mds.email,
        ...(admin ? { role: 'admin' } : {}),
      })
      .where(eq(users.id, u!.id))
      .returning();
  }
  return u!;
}
