import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { env } from './config/env';
import { pg } from './db';
import { dbFailureHint, describeDb } from './db/describe';
import { sessionCacheKind } from './auth/session-cache';
import { adminConfirmGate, authMiddleware, SESSION_HEADER } from './middlewares/auth';
import { authRoutes } from './routes/auth';
import { driveRoutes } from './routes/drive';
import { fileRoutes } from './routes/files';
import { userRoutes } from './routes/users';
import { adminRoutes } from './routes/admin';
import { linkRoutes, publicRoutes } from './routes/links';
import { sweepChunked } from './services/chunked';
import { deliverDue } from './services/integrations';
import { purgeOldTrash } from './services/drive';
import { resumePendingScans, scannerOn } from './services/scan';
import { storage } from './storage';
import { AppError, fail, ok } from './utils/response';
import { audit } from './services/audit';
import { noteFailure } from './utils/failures';
import { meRoutes } from './routes/me';
import { contentRoutes } from './routes/contents';
import { webdav } from './routes/webdav';

export const app = new Hono();

app.use('*', logger());
app.use(
  '/api/*',
  cors({
    // The session travels in a header, so any web app address may call the API.
    origin: (origin) => origin,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', SESSION_HEADER, 'X-File-Name', 'X-Vault-Encrypted'],
    maxAge: 86400,
  }),
);

const api = new Hono();

api.get('/health', async (c) => {
  const [db, files] = await Promise.all([
    pg`select 1`.then(() => true).catch(() => false),
    storage.ping().catch(() => false),
  ]);
  return c.json({ ok: db && files, data: { db, storage: storage.kind, storageOk: files } }, db && files ? 200 : 503);
});
api.route('/', authRoutes);
api.route('/', fileRoutes);
api.route('/', publicRoutes);

const signedIn = new Hono();
signedIn.use('*', authMiddleware);
signedIn.use('/admin/*', adminConfirmGate);
signedIn.route('/', driveRoutes);
signedIn.route('/', linkRoutes);
signedIn.route('/', contentRoutes);
signedIn.route('/', userRoutes);
signedIn.route('/', adminRoutes);
signedIn.route('/', meRoutes);
api.route('/', signedIn);

app.route('/api/v1', api);
// Mapped drive (WebDAV): its own sign-in (phone + app password), no CORS.
app.route('/', webdav);
app.get('/', (c) => ok(c, { name: 'Drive API', docs: '/api/v1/health' }));

app.onError(async (err, c) => {
  if (err instanceof AppError) {
    // Refused attempts on signed-in requests are kept in the audit log.
    if (err.status === 403 && c.get('user')) await audit(c, 'denied', /[0-9a-f-]{36}/i.exec(c.req.path)?.[0] ?? null, { path: c.req.path, method: c.req.method, reason: err.message });
    return fail(c, err.status, err.code, err.message);
  }
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  noteFailure(`${c.req.method} ${c.req.path}`, String((err as Error)?.message ?? err));
  return fail(c, 500, 'SERVER_ERROR', 'Something went wrong on the server');
});
app.notFound((c) => fail(c, 404, 'NOT_FOUND', 'No such endpoint'));

if (import.meta.main) {
  // Old trash is removed every hour (and once shortly after start).
  const sweep = () => purgeOldTrash().then((n) => n && console.log(`Removed ${n} old item(s) from the trash`)).catch((e) => console.error('trash sweep failed', e));
  setTimeout(sweep, 30_000);
  setInterval(sweep, 60 * 60_000);
  setInterval(() => void sweepChunked().catch(() => {}), 60 * 60_000);
  setInterval(() => void deliverDue(), 15_000);
  void resumePendingScans().catch((e) => console.error('scan resume failed', e));
  // Say which database this is and whether it answers (the password is never printed).
  pg`select 1`
    .then(() => console.log(`Database connected (${describeDb(env.DATABASE_URL)})`))
    .catch((e) => console.error(`Database not connected (${describeDb(env.DATABASE_URL)}): ${dbFailureHint(env.DATABASE_URL, e)}`));
  console.log(`Drive API on :${env.PORT} (files: ${storage.kind === 's3' ? `S3 ${env.S3_ENDPOINT}` : env.LOCAL_STORAGE_DIR}; virus scan: ${scannerOn() ? `${env.CLAMAV_HOST}:${env.CLAMAV_PORT}` : 'off'}; sign-in cache: ${sessionCacheKind()})`);
}

export default import.meta.main
  ? { port: env.PORT, fetch: app.fetch, idleTimeout: 0, maxRequestBodySize: env.MAX_UPLOAD_MB * 1024 * 1024 + 1024 * 1024 }
  : undefined;
