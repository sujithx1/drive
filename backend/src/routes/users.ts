import { desc, eq, ilike, inArray, isNull, or, and } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizePhone } from '../auth/mds';
import { db, pg } from '../db';
import { appPasswords, users } from '../db/schema';
import { requireAdmin } from '../middlewares/auth';
import { badRequest, notFound, ok } from '../utils/response';
import { parseBody } from '../utils/validate';
import { publicUser } from './auth';
import { audit } from '../services/audit';

export const userRoutes = new Hono();

/** People to share with: active users matching a name or phone. */
userRoutes.get('/users/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 2) return ok(c, []);
  const term = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.active, true), or(ilike(users.name, term), ilike(users.phone, term), ilike(users.email, term))))
    .limit(10);
  return ok(c, rows.filter((u) => u.id !== c.get('user').id).map(publicUser));
});

/** Names for people seen in a file (comment authors in a spreadsheet). Ids and names only. */
userRoutes.get('/users/names', async (c) => {
  const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter((id) => /^[0-9a-f-]{36}$/.test(id)))].slice(0, 200);
  if (!ids.length) return ok(c, []);
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids));
  return ok(c, rows);
});

// ---------- admin ----------

userRoutes.get('/admin/users', requireAdmin, async (c) => {
  const rows = await db.select().from(users).orderBy(desc(users.lastLoginAt), users.name);
  const used = await pg<{ ownerId: string; used: number }[]>`select owner_id as "ownerId", coalesce(sum(size), 0)::float8 as used from nodes group by owner_id`;
  const usedBy = new Map(used.map((u) => [u.ownerId, u.used]));
  return ok(c, rows.map((u) => ({ ...publicUser(u), active: u.active, removedAt: u.removedAt, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt, quotaMb: u.quotaMb, webdavEnabled: u.webdavEnabled, usedBytes: usedBy.get(u.id) ?? 0 })));
});

/** Add someone by phone before their first sign-in, so files can be shared with them now. */
const addBody = z.object({ phone: z.string().min(10), name: z.string().max(80).default(''), role: z.enum(['admin', 'user']).default('user') });
userRoutes.post('/admin/users', requireAdmin, async (c) => {
  const b = await parseBody(c, addBody);
  const phone = normalizePhone(b.phone);
  if (!phone || phone.length < 10) throw badRequest('Enter a valid mobile number');
  const [exists] = await db.select().from(users).where(eq(users.phone, phone));
  if (exists) throw badRequest('This phone is already added');
  const [u] = await db.insert(users).values({ phone, name: b.name.trim() || phone, role: b.role }).returning();
  await audit(c, 'user_add', u!.id, { role: b.role });
  return ok(c, publicUser(u!), 201);
});

const patchBody = z.object({
  role: z.enum(['admin', 'user']).optional(),
  active: z.boolean().optional(),
  name: z.string().max(80).optional(),
  /** Storage limit in MB; null = the organisation default. */
  quotaMb: z.number().int().min(0).nullable().optional(),
  /** Mapped drive (WebDAV). Turning it off revokes every app password. */
  webdavEnabled: z.boolean().optional(),
});
userRoutes.patch('/admin/users/:id', requireAdmin, async (c) => {
  const b = await parseBody(c, patchBody);
  const id = c.req.param('id');
  if (id === c.get('user').id && (b.role === 'user' || b.active === false)) throw badRequest('You cannot remove your own admin access');
  const [target] = await db.select({ removedAt: users.removedAt }).from(users).where(eq(users.id, id));
  if (target?.removedAt) throw badRequest('This person was removed and cannot be changed');
  const [u] = await db.update(users).set(b).where(eq(users.id, id)).returning();
  if (!u) throw notFound('User');
  if (b.webdavEnabled === false) await db.update(appPasswords).set({ revokedAt: new Date() }).where(and(eq(appPasswords.userId, id), isNull(appPasswords.revokedAt)));
  await audit(c, 'user_change', u.id, b);
  return ok(c, publicUser(u));
});
