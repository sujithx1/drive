import type { Context, MiddlewareHandler } from 'hono';
import { localUserFor, mdsUserFor } from '../auth/sessions';
import type { User } from '../db/schema';
import { AppError } from '../utils/response';

/** The MDS session id travels in this header (or as a Bearer token). */
export const SESSION_HEADER = 'app-session-id';

declare module 'hono' {
  interface ContextVariableMap {
    user: User;
  }
}

export function credentialOf(c: Context): string | undefined {
  const header = c.req.header(SESSION_HEADER);
  if (header) return header;
  const bearer = c.req.header('authorization');
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7);
  return undefined;
}

export const authMiddleware: MiddlewareHandler = async (c, next) => {
  const token = credentialOf(c);
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
  c.set('user', await localUserFor(await mdsUserFor(token)));
  await next();
};

export const requireAdmin: MiddlewareHandler = async (c, next) => {
  if (c.get('user').role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Only an admin can do this');
  await next();
};
