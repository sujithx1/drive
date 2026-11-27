import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { localUserFor, mdsUserFor } from '../auth/sessions';
import { db } from '../db';
import { sessions, type User } from '../db/schema';
import { AppError } from '../utils/response';
import { userForApiKey } from '../services/integrations';

/** The MDS session id travels in this header (or as a Bearer token). */
export const SESSION_HEADER = 'app-session-id';

/** The signed-in person, plus whether this sign-in is on a personal device (view only). */
export type Viewer = User & { personal: boolean; sessionId: string };

declare module 'hono' {
  interface ContextVariableMap {
    user: Viewer;
  }
}

export function credentialOf(c: Context): string | undefined {
  const header = c.req.header(SESSION_HEADER);
  if (header) return header;
  const bearer = c.req.header('authorization');
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7);
  return undefined;
}

export const hashSession = (token: string) => createHash('sha256').update(token).digest('hex');
export const clientIp = (c: Context) => c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || null;

/** The row for this sign-in; made on first use. Signed-out rows end the request. */
export async function sessionRow(c: Context, token: string, user: User, personal?: boolean) {
  const hash = hashSession(token);
  let [row] = await db.select().from(sessions).where(eq(sessions.sessionHash, hash));
  if (!row) {
    [row] = await db
      .insert(sessions)
      .values({ userId: user.id, sessionHash: hash, personal: personal ?? false, userAgent: c.req.header('user-agent')?.slice(0, 300) ?? null, ip: clientIp(c) })
      .onConflictDoNothing()
      .returning();
    if (!row) [row] = await db.select().from(sessions).where(eq(sessions.sessionHash, hash));
  } else if (row.revokedAt) {
    throw new AppError(401, 'SESSION_ENDED', 'You were signed out on this device. Sign in again.');
  } else if (Date.now() - row.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date(), ip: clientIp(c) }).where(eq(sessions.id, row.id));
  }
  return row!;
}

export const authMiddleware: MiddlewareHandler = async (c, next) => {
  const token = credentialOf(c);
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
  if (token.startsWith('drv_')) {
    // An API key (Authorization: Bearer drv_…): acts as the person who made it.
    const owner = await userForApiKey(token);
    if (!owner) throw new AppError(401, 'BAD_API_KEY', 'This API key is not valid or was revoked');
    c.set('user', { ...owner, personal: false, sessionId: '' });
    return next();
  }
  const user = await localUserFor(await mdsUserFor(token));
  const s = await sessionRow(c, token, user);
  c.set('user', { ...user, personal: s.personal, sessionId: s.id });
  await next();
};

export const requireAdmin: MiddlewareHandler = async (c, next) => {
  if (c.get('user').role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Only an admin can do this');
  await next();
};
