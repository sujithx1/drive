import { Hono } from 'hono';
import { logoutMdsSession, mdsLoginPage } from '../auth/mds';
import { forgetSession, localUserFor, mdsUserFor } from '../auth/sessions';
import { env } from '../config/env';
import { authMiddleware, credentialOf } from '../middlewares/auth';
import type { User } from '../db/schema';
import { AppError, ok } from '../utils/response';

export const authRoutes = new Hono();

export const publicUser = (u: User) => ({ id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role });

/**
 * Sign-in is MDS only (same as hrms-v2). The web app sends the person to the MDS login page;
 * MDS comes back to the web app with ?app_session_id; the web app keeps it and sends it on
 * every call in the app-session-id header. The API only checks it with MDS.
 */
authRoutes.get('/auth/config', (c) => ok(c, { mdsLoginUrl: mdsLoginPage(), clientId: env.AUTH_CLIENT_ID }));

/** Called once right after MDS hands the web app a session: checks it and links the account. */
authRoutes.post('/auth/session', async (c) => {
  const token = credentialOf(c);
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
  forgetSession(token);
  const user = await localUserFor(await mdsUserFor(token), { signIn: true });
  return ok(c, { user: publicUser(user) });
});

/** Signs out here and in every MDS app. */
authRoutes.post('/auth/logout', async (c) => {
  const token = credentialOf(c);
  let ssoEnded = false;
  if (token) {
    forgetSession(token);
    ssoEnded = await logoutMdsSession(token);
  }
  return ok(c, { loggedOut: true, ssoEnded });
});

authRoutes.get('/auth/me', authMiddleware, (c) => ok(c, { user: publicUser(c.get('user')) }));
