import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db';
import { appPasswords, sessions, users } from '../db/schema';
import { audit } from '../services/audit';
import { AppError, notFound, ok } from '../utils/response';
import { parseBody } from '../utils/validate';

/** Profile & security: your name, and where you are signed in. */
export const meRoutes = new Hono();

export const sessionView = (s: typeof sessions.$inferSelect, currentId?: string) => ({
  id: s.id,
  device: describeAgent(s.userAgent),
  ip: s.ip,
  personal: s.personal,
  createdAt: s.createdAt,
  lastSeenAt: s.lastSeenAt,
  current: s.id === currentId,
});

/** "Chrome on Windows", from a user-agent string. */
export function describeAgent(ua: string | null) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /Bun|curl|node/i.test(ua) ? 'App' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown system';
  return `${browser} on ${os}`;
}

meRoutes.get('/me/sessions', async (c) => {
  const me = c.get('user');
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, me.id), isNull(sessions.revokedAt)))
    .orderBy(desc(sessions.lastSeenAt))
    .limit(50);
  return ok(c, rows.map((s) => sessionView(s, me.sessionId)));
});

/** Signs one of your other devices out. */
meRoutes.delete('/me/sessions/:id', async (c) => {
  const me = c.get('user');
  const [s] = await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.id, c.req.param('id')), eq(sessions.userId, me.id)))
    .returning();
  if (!s) throw notFound('Session');
  await audit(c, 'session_revoke', null, { session: s.id, device: describeAgent(s.userAgent) });
  return ok(c, { signedOut: true });
});

/** Signs out everywhere except this device. */
meRoutes.post('/me/sessions/sign-out-others', async (c) => {
  const me = c.get('user');
  const rows = await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, me.id), ne(sessions.id, me.sessionId), isNull(sessions.revokedAt)))
    .returning();
  await audit(c, 'session_revoke', null, { others: rows.length });
  return ok(c, { signedOut: rows.length });
});

meRoutes.patch('/me', async (c) => {
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60) }));
  const [u] = await db.update(users).set({ name: b.name }).where(eq(users.id, c.get('user').id)).returning();
  return ok(c, { name: u!.name });
});

// ---------- mapped drive app passwords ----------

const hashPw = (t: string) => createHash('sha256').update(t).digest('hex');

meRoutes.get('/me/app-passwords', async (c) => {
  const me = c.get('user');
  const rows = await db
    .select()
    .from(appPasswords)
    .where(and(eq(appPasswords.userId, me.id), isNull(appPasswords.revokedAt)))
    .orderBy(desc(appPasswords.createdAt));
  return ok(c, { enabled: me.webdavEnabled, login: me.phone ?? me.email, passwords: rows.map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt })) });
});

/** A new app password for one device. Shown once. */
meRoutes.post('/me/app-passwords', async (c) => {
  const me = c.get('user');
  if (!me.webdavEnabled) throw new AppError(403, 'FORBIDDEN', 'The mapped drive is not turned on for you. Ask an admin.');
  const { name } = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60) }));
  // Easy to type: four groups of four letters and digits.
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(16);
  const password = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('').replace(/(.{4})(?!$)/g, '$1-');
  const [row] = await db.insert(appPasswords).values({ userId: me.id, name, hash: hashPw(password) }).returning();
  await audit(c, 'settings_change', null, { appPasswordCreated: name });
  return ok(c, { id: row!.id, name, password }, 201);
});

meRoutes.delete('/me/app-passwords/:id', async (c) => {
  await db
    .update(appPasswords)
    .set({ revokedAt: new Date() })
    .where(and(eq(appPasswords.id, c.req.param('id')), eq(appPasswords.userId, c.get('user').id)));
  return ok(c, { revoked: true });
});
