import { Hono } from 'hono';
import { logoutMdsSession, mdsLoginPage } from '../auth/mds';
import { forgetSession, localUserFor, mdsUserFor } from '../auth/sessions';
import { env } from '../config/env';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { sessions, users } from '../db/schema';
import { audit } from '../services/audit';
import { authMiddleware, credentialOf, hashSession, sessionRow, type Viewer } from '../middlewares/auth';
import type { User } from '../db/schema';
import { AppError, ok } from '../utils/response';

export const authRoutes = new Hono();

export const publicUser = (u: User) => ({ id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role });
const me = (u: Viewer) => ({ ...publicUser(u), personal: u.personal });

/**
 * Sign-in is MDS only (same as hrms-v2). The web app sends the person to the MDS login page;
 * MDS comes back to the web app with ?app_session_id; the web app keeps it and sends it on
 * every call in the app-session-id header. The API only checks it with MDS.
 */
authRoutes.get('/auth/config', (c) => ok(c, { mdsLoginUrl: mdsLoginPage(), clientId: env.AUTH_CLIENT_ID }));

/**
 * Called once right after MDS hands the web app a session: checks it, links the account and
 * records the sign-in ({ personal: true } = a personal device: view only, everything watermarked).
 */
authRoutes.post('/auth/session', async (c) => {
  const token = credentialOf(c);
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
  const body = (await c.req.json().catch(() => ({}))) as { personal?: unknown };
  await forgetSession(token);
  const user = await localUserFor(await mdsUserFor(token), { signIn: true });
  const [old] = await db.select().from(sessions).where(eq(sessions.sessionHash, hashSession(token)));
  if (old?.revokedAt) {
    // MDS hands back the same session id while its own sign-in lives: end it so the next try gets a new one.
    await logoutMdsSession(token);
    throw new AppError(401, 'SESSION_ENDED', 'This sign-in was ended. Sign in again.');
  }
  const personal = body.personal === true;
  if (old) await db.update(sessions).set({ personal, lastSeenAt: new Date() }).where(eq(sessions.id, old.id));
  const s = old ? { ...old, personal } : await sessionRow(c, token, user, personal);
  await audit(c, 'sign_in', null, { personal, device: c.req.header('user-agent')?.slice(0, 120) }, user);
  return ok(c, { user: me({ ...user, personal: s.personal, sessionId: s.id }) });
});

/** Signs out here and in every MDS app. */
authRoutes.post('/auth/logout', async (c) => {
  const token = credentialOf(c);
  let ssoEnded = false;
  if (token) {
    await forgetSession(token);
    const [row] = await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.sessionHash, hashSession(token))).returning();
    if (row) {
      const [u] = await db.select().from(users).where(eq(users.id, row.userId));
      if (u) await audit(c, 'sign_out', null, {}, u);
    }
    ssoEnded = await logoutMdsSession(token);
  }
  return ok(c, { loggedOut: true, ssoEnded });
});

authRoutes.get('/auth/me', authMiddleware, (c) => ok(c, { user: me(c.get('user')) }));
