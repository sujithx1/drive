import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { env } from '../config/env';
import { db, pg } from '../db';
import { sessions, users } from '../db/schema';
import { storage } from '../storage';
import { AUDIT_GROUPS, auditCsv, queryAudit } from '../services/audit';
import { purge } from '../services/drive';
import { addPool, listPools, moveJob, pinFolder, removePool, setDefaultPool, startMove } from '../services/pools-admin';
import { scannerOn, scannerPing } from '../services/scan';
import { EVENT_NAMES, createApiKey, createWebhook, deleteWebhook, deliveries, emit, listApiKeys, listWebhooks, revokeApiKey, setWebhookActive } from '../services/integrations';
import { recentFailures } from '../utils/failures';
import { AppError, notFound } from '../utils/response';
import { MdsDirectoryRefusedError, normalizePhone, searchMdsDirectory, validateMdsSession } from '../auth/mds';
import { forgetSession } from '../auth/sessions';
import { ADMIN_CONFIRM_MINUTES, credentialOf } from '../middlewares/auth';
import { publicUser } from './auth';
import { describeAgent, sessionView } from './me';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAdmin } from '../middlewares/auth';
import { requireNode } from '../services/drive';
import { allLinks } from '../services/external';
import { CAPS, effectiveByRole, getSetting, listRules, putSetting, setRule } from '../services/policy';
import { audit } from '../services/audit';
import { ok } from '../utils/response';
import { parseBody } from '../utils/validate';

export const adminRoutes = new Hono();
adminRoutes.use('/admin/*', requireAdmin);

/** Access rules for the organisation (no nodeId) or one item, with what each role ends up with. */
adminRoutes.get('/admin/rules', async (c) => {
  const nodeId = c.req.query('nodeId') || null;
  if (nodeId) await requireNode(nodeId, c.get('user')).catch(async () => undefined);
  const [list, eff] = await Promise.all([listRules(nodeId), effectiveByRole(nodeId)]);
  return ok(c, { rules: list, ...eff });
});

const ruleBody = z.object({
  nodeId: z.string().uuid().nullable(),
  subjectType: z.enum(['role', 'user']),
  subject: z.string().min(1).max(64),
  capability: z.enum(CAPS),
  allow: z.boolean().nullable(),
});
adminRoutes.put('/admin/rules', async (c) => {
  const b = await parseBody(c, ruleBody);
  await setRule(b, c.get('user'));
  await audit(c, 'policy_change', b.nodeId, { subjectType: b.subjectType, subject: b.subject, capability: b.capability, allow: b.allow });
  const [list, eff] = await Promise.all([listRules(b.nodeId), effectiveByRole(b.nodeId)]);
  return ok(c, { rules: list, ...eff });
});

adminRoutes.get('/admin/settings', async (c) => ok(c, { defaultQuotaMb: await getSetting<number | null>('default_quota_mb', null) }));
adminRoutes.put('/admin/settings', async (c) => {
  const b = await parseBody(c, z.object({ defaultQuotaMb: z.number().int().min(0).nullable() }));
  await putSetting('default_quota_mb', b.defaultQuotaMb || null);
  await audit(c, 'settings_change', null, b);
  return ok(c, { defaultQuotaMb: b.defaultQuotaMb || null });
});

adminRoutes.get('/admin/links', async (c) => ok(c, await allLinks()));

// ---------- audit log ----------

const auditFilter = (c: { req: { query: (k: string) => string | undefined } }) => ({
  group: c.req.query('group') || undefined,
  actorId: c.req.query('actorId') || undefined,
  targetId: c.req.query('targetId') || undefined,
  from: c.req.query('from') || undefined,
  to: c.req.query('to') || undefined,
  q: c.req.query('q') || undefined,
  before: c.req.query('before') || undefined,
});

adminRoutes.get('/admin/audit', async (c) => ok(c, { groups: Object.keys(AUDIT_GROUPS), rows: await queryAudit({ ...auditFilter(c), limit: 100 }) }));

adminRoutes.get('/admin/audit.csv', async (c) => {
  const rows = await queryAudit({ ...auditFilter(c), limit: 5000 });
  return new Response(auditCsv(rows), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="drive-activity-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
});

// ---------- people ----------

/** One person: profile, sign-ins and recent activity. */
adminRoutes.get('/admin/users/:id', async (c) => {
  const id = c.req.param('id');
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u) throw notFound('User');
  const [list, activity, owned] = await Promise.all([
    db.select().from(sessions).where(and(eq(sessions.userId, id), isNull(sessions.revokedAt))).orderBy(desc(sessions.lastSeenAt)).limit(30),
    queryAudit({ actorId: id, limit: 50 }),
    pg<{ files: number; used: number }[]>`select count(*) filter (where type = 'file')::int as files, coalesce(sum(size), 0)::float8 as used from nodes where owner_id = ${id}`,
  ]);
  return ok(c, {
    user: { ...publicUser(u), active: u.active, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, quotaMb: u.quotaMb, mdsLinked: !!u.mdsUserId },
    files: owned[0]?.files ?? 0,
    usedBytes: owned[0]?.used ?? 0,
    sessions: list.map((s) => sessionView(s)),
    activity,
  });
});

/** Signs one of someone's devices out (a lost phone, a shared computer). */
adminRoutes.delete('/admin/sessions/:id', async (c) => {
  const [s] = await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, c.req.param('id'))).returning();
  if (!s) throw notFound('Session');
  await audit(c, 'session_revoke', s.userId, { session: s.id, device: describeAgent(s.userAgent), byAdmin: true });
  return ok(c, { signedOut: true });
});

// ---------- all files and trash ----------

/** Every file and folder in the organisation (names and sizes, not contents). */
adminRoutes.get('/admin/files', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const owner = c.req.query('ownerId') || null;
  const trashed = c.req.query('trashed') === '1';
  const term = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await pg`
    select n.id, n.type, n.name, n.mime_type as "mimeType", n.size::float8 as size, n.updated_at as "updatedAt",
      n.trashed_at as "trashedAt", n.owner_id as "ownerId", u.name as "ownerName", n.scan_status as "scanStatus",
      coalesce(p.name, 'My drive') as "parentName",
      exists(select 1 from shares s where s.node_id = n.id) as shared
    from nodes n join users u on u.id = n.owner_id left join nodes p on p.id = n.parent_id
    where ${trashed ? pg`n.trashed_at is not null and (p.id is null or p.trashed_at is null or p.trashed_at <> n.trashed_at)` : pg`n.trashed_at is null`}
      ${q ? pg`and n.name ilike ${term}` : pg``}
      ${owner ? pg`and n.owner_id = ${owner}` : pg``}
    order by ${trashed ? pg`n.trashed_at desc` : pg`n.updated_at desc`} limit 300`;
  return ok(c, rows);
});

/** Deletes items for good (from anyone's trash). */
adminRoutes.post('/admin/trash/delete', async (c) => {
  const { ids } = await parseBody(c, z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }));
  for (const id of ids) await audit(c, 'admin_delete', id);
  const n = await purge(ids);
  return ok(c, { deleted: n });
});

/** Empties one person's trash, or removes everything trashed more than N days ago. */
adminRoutes.post('/admin/trash/purge', async (c) => {
  const b = await parseBody(c, z.object({ ownerId: z.string().uuid().optional(), olderThanDays: z.number().int().min(0).max(3650).optional() }));
  const rows = await pg<{ id: string }[]>`select n.id from nodes n left join nodes p on p.id = n.parent_id
    where n.trashed_at is not null and (p.id is null or p.trashed_at is null or p.trashed_at <> n.trashed_at)
      ${b.ownerId ? pg`and n.owner_id = ${b.ownerId}` : pg``}
      ${b.olderThanDays !== undefined ? pg`and n.trashed_at < now() - make_interval(days => ${b.olderThanDays})` : pg``}`;
  const n = await purge(rows.map((r) => r.id));
  await audit(c, 'admin_purge', b.ownerId ?? null, { ...b, items: n });
  return ok(c, { deleted: n });
});

// ---------- health ----------

adminRoutes.get('/admin/health', async (c) => {
  const [[counts], dbOk, storageOk, scans, scanOk] = await Promise.all([
    pg<{ users: number; active7: number; files: number; folders: number; bytes: number; trash: number; sessions: number; links: number }[]>`select
      (select count(*) from users where active)::int as users,
      (select count(*) from users where last_login_at > now() - interval '7 days')::int as active7,
      (select count(*) from nodes where type = 'file' and trashed_at is null)::int as files,
      (select count(*) from nodes where type = 'folder' and trashed_at is null)::int as folders,
      (select coalesce(sum(size), 0) from nodes)::float8 as bytes,
      (select coalesce(sum(size), 0) from nodes where trashed_at is not null)::float8 as trash,
      (select count(*) from sessions where revoked_at is null and last_seen_at > now() - interval '1 day')::int as sessions,
      (select count(*) from external_links where revoked_at is null and expires_at > now())::int as links`,
    pg`select 1`.then(() => true, () => false),
    storage.ping().then(() => true, () => false),
    pg<{ id: string; name: string; status: string; result: string | null; updatedAt: string }[]>`
      select id, name, scan_status as status, scan_result as result, updated_at as "updatedAt" from nodes
      where scan_status in ('error', 'infected', 'pending') order by updated_at desc limit 20`,
    scannerPing(),
  ]);
  return ok(c, {
    counts,
    services: {
      database: dbOk,
      storage: { ok: storageOk, kind: storage.kind, where: storage.kind === 's3' ? env.S3_ENDPOINT : env.LOCAL_STORAGE_DIR },
      scanner: scannerOn() ? { on: true, ok: scanOk, where: `${env.CLAMAV_HOST}:${env.CLAMAV_PORT}` } : { on: false },
      mds: env.MDS_AUTH_URL,
    },
    scans,
    failures: recentFailures.slice(0, 20),
    uptimeSeconds: Math.round(process.uptime()),
  });
});

// ---------- API keys and webhooks ----------

adminRoutes.get('/admin/api-keys', async (c) => ok(c, await listApiKeys()));
adminRoutes.post('/admin/api-keys', async (c) => {
  const { name } = await parseBody(c, z.object({ name: z.string().max(80).default('') }));
  const r = await createApiKey(name, c.get('user'));
  await audit(c, 'settings_change', null, { apiKeyCreated: r.key.name });
  return ok(c, r, 201);
});
adminRoutes.delete('/admin/api-keys/:id', async (c) => {
  const k = await revokeApiKey(c.req.param('id'));
  await audit(c, 'settings_change', null, { apiKeyRevoked: k.name });
  return ok(c, { revoked: true });
});

adminRoutes.get('/admin/webhooks', async (c) => ok(c, { webhooks: await listWebhooks(), events: EVENT_NAMES }));
adminRoutes.post('/admin/webhooks', async (c) => {
  const b = await parseBody(c, z.object({ url: z.string().max(500), events: z.array(z.string()).min(1) }));
  const r = await createWebhook(b.url, b.events, c.get('user'));
  await audit(c, 'settings_change', null, { webhookCreated: b.url });
  return ok(c, r, 201);
});
adminRoutes.patch('/admin/webhooks/:id', async (c) => {
  const { active } = await parseBody(c, z.object({ active: z.boolean() }));
  await setWebhookActive(c.req.param('id'), active);
  return ok(c, { active });
});
adminRoutes.delete('/admin/webhooks/:id', async (c) => {
  await deleteWebhook(c.req.param('id'));
  await audit(c, 'settings_change', null, { webhookDeleted: c.req.param('id') });
  return ok(c, { deleted: true });
});
adminRoutes.post('/admin/webhooks/:id/test', async (c) => {
  await emit('ping', { message: 'Test from Drive', by: c.get('user').name }, c.req.param('id'));
  return ok(c, { sent: true });
});
adminRoutes.get('/admin/webhooks/:id/deliveries', async (c) => ok(c, await deliveries(c.req.param('id'))));

// ---------- storage pools ----------

adminRoutes.get('/admin/pools', async (c) => ok(c, { pools: await listPools(), move: moveJob }));
const poolBody = z.object({
  name: z.string().min(1).max(60),
  kind: z.enum(['local', 's3']),
  dir: z.string().max(500).optional(),
  endpoint: z.string().max(500).optional(),
  bucket: z.string().max(100).optional(),
  region: z.string().max(50).optional(),
  accessKey: z.string().max(200).optional(),
  secretKey: z.string().max(200).optional(),
});
adminRoutes.post('/admin/pools', async (c) => {
  const b = await parseBody(c, poolBody);
  const id = await addPool(b);
  await audit(c, 'settings_change', null, { poolAdded: id, kind: b.kind });
  return ok(c, { id }, 201);
});
adminRoutes.put('/admin/pools/default', async (c) => {
  const { id } = await parseBody(c, z.object({ id: z.string().min(1) }));
  await setDefaultPool(id);
  await audit(c, 'settings_change', null, { defaultPool: id });
  return ok(c, { default: id });
});
adminRoutes.delete('/admin/pools/:id', async (c) => {
  await removePool(c.req.param('id'));
  await audit(c, 'settings_change', null, { poolRemoved: c.req.param('id') });
  return ok(c, { removed: true });
});
adminRoutes.post('/admin/pools/move', async (c) => {
  const b = await parseBody(c, z.object({ from: z.string().min(1), to: z.string().min(1) }));
  await startMove(b.from, b.to);
  await audit(c, 'settings_change', null, { poolMove: b });
  return ok(c, moveJob);
});
adminRoutes.put('/admin/folders/:id/pool', async (c) => {
  const { poolId } = await parseBody(c, z.object({ poolId: z.string().nullable() }));
  await pinFolder(c.req.param('id'), poolId);
  await audit(c, 'settings_change', c.req.param('id'), { folderPool: poolId });
  return ok(c, { poolId });
});

// ---------- confirm administrator access ----------

/**
 * Admin step-up: MDS confirms right now (no cache) that this sign-in is still valid and belongs
 * to this account. Risky admin actions are then allowed for 15 minutes on this sign-in.
 */
adminRoutes.post('/admin/verify', async (c) => {
  const user = c.get('user');
  const token = credentialOf(c);
  if (!token || !user.sessionId) throw new AppError(403, 'ADMIN_CONFIRM_BROWSER', 'Admin changes need a sign-in in the browser');
  await forgetSession(token);
  let r;
  try {
    r = await validateMdsSession(token);
  } catch {
    throw new AppError(503, 'AUTH_UNREACHABLE', 'MDS cannot be reached right now, so access cannot be confirmed. Try again in a minute.');
  }
  if (r.kind !== 'ok' || (user.mdsUserId && r.user.id !== user.mdsUserId)) {
    throw new AppError(401, 'SESSION_ENDED', 'Your MDS sign-in has ended. Sign in again.');
  }
  await db.update(sessions).set({ adminVerifiedAt: new Date() }).where(eq(sessions.id, user.sessionId));
  await audit(c, 'admin_verify', null, { minutes: ADMIN_CONFIRM_MINUTES });
  return ok(c, { verified: true, minutes: ADMIN_CONFIRM_MINUTES });
});

// ---------- MDS directory import ----------

/** Searches the MDS user directory (as this admin), marking who already has Drive access. */
adminRoutes.get('/admin/mds-directory', async (c) => {
  const token = credentialOf(c);
  if (!token || !c.get('user').sessionId) throw new AppError(403, 'FORBIDDEN', 'Directory search needs a sign-in in the browser');
  let found;
  try {
    found = await searchMdsDirectory((c.req.query('search') ?? '').trim(), Math.max(1, Number(c.req.query('page') ?? 1) || 1), token);
  } catch (e) {
    if (e instanceof MdsDirectoryRefusedError) throw new AppError(403, 'MDS_DIRECTORY_REFUSED', `MDS refused the directory search: ${e.message}`);
    throw new AppError(502, 'MDS_DIRECTORY_FAILED', (e as Error).message);
  }
  const ids = found.people.map((p) => p.id);
  const phones = found.people.map((p) => p.phone).filter(Boolean) as string[];
  const existing = ids.length
    ? await db.select({ id: users.id, mdsUserId: users.mdsUserId, phone: users.phone, active: users.active }).from(users)
        .where(or(inArray(users.mdsUserId, ids), phones.length ? inArray(users.phone, phones) : sql`false`))
    : [];
  return ok(c, {
    total: found.total,
    people: found.people.map((p) => {
      const e = existing.find((x) => x.mdsUserId === p.id || (p.phone && x.phone === p.phone));
      return { ...p, existing: e ? { userId: e.id, active: e.active } : null, importable: !e && p.status === 'active' && p.userType !== 'customer' && !!p.phone };
    }),
  });
});

const importBody = z.object({
  people: z.array(z.object({ mdsUserId: z.string().min(1).max(64), name: z.string().max(80), phone: z.string().min(10).max(20), email: z.string().max(200).nullable().optional() })).min(1).max(200),
  role: z.enum(['user', 'admin']).default('user'),
});
adminRoutes.post('/admin/mds-import', async (c) => {
  const b = await parseBody(c, importBody);
  const created: string[] = [];
  const skipped: string[] = [];
  for (const p of b.people) {
    const phone = normalizePhone(p.phone);
    if (!phone) {
      skipped.push(p.name || p.phone);
      continue;
    }
    const [exists] = await db.select({ id: users.id }).from(users).where(or(eq(users.mdsUserId, p.mdsUserId), eq(users.phone, phone)));
    if (exists) {
      skipped.push(p.name || phone);
      continue;
    }
    const [u] = await db.insert(users).values({ mdsUserId: p.mdsUserId, phone, name: p.name.trim() || phone, email: p.email?.toLowerCase() ?? null, role: b.role }).returning();
    created.push(u!.id);
  }
  await audit(c, 'user_add', null, { fromMds: true, created: created.length, skipped: skipped.length });
  return ok(c, { created: created.length, skipped });
});

// ---------- all sessions ----------

/** Every active sign-in in the organisation (last 30 days). */
adminRoutes.get('/admin/sessions', async (c) => {
  const rows = await db
    .select({ s: sessions, name: users.name, phone: users.phone })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(isNull(sessions.revokedAt), sql`${sessions.lastSeenAt} > now() - interval '30 days'`))
    .orderBy(desc(sessions.lastSeenAt))
    .limit(500);
  const me = c.get('user');
  return ok(c, rows.map((r) => ({ ...sessionView(r.s, me.sessionId), userId: r.s.userId, name: r.name, phone: r.phone })));
});

// ---------- remove a person ----------

adminRoutes.get('/admin/users/:id/owned', async (c) => {
  const [r] = await pg<{ items: number; files: number; bytes: number }[]>`select count(*)::int as items,
    count(*) filter (where type = 'file')::int as files, coalesce(sum(size), 0)::float8 as bytes from nodes where owner_id = ${c.req.param('id')}`;
  return ok(c, r);
});

/**
 * Removes a person for good: their files go to someone else first, then their personal
 * details are wiped and every sign-in, app password, API key and share of theirs ends.
 * The row stays (anonymised) so the audit log keeps pointing at it.
 */
adminRoutes.post('/admin/users/:id/remove', async (c) => {
  const id = c.req.param('id');
  const me = c.get('user');
  const { transferTo } = await parseBody(c, z.object({ transferTo: z.string().uuid().nullable().optional() }));
  if (id === me.id) throw new AppError(400, 'BAD_REQUEST', 'You cannot remove yourself');
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u || u.removedAt) throw notFound('User');
  const [{ items }] = (await pg<{ items: number }[]>`select count(*)::int as items from nodes where owner_id = ${id}`) as unknown as [{ items: number }];
  if (items > 0) {
    if (!transferTo) throw new AppError(400, 'BAD_REQUEST', `This person owns ${items} item(s). Choose who gets them.`);
    const [to] = await db.select().from(users).where(eq(users.id, transferTo));
    if (!to?.active || to.removedAt || to.id === id) throw new AppError(400, 'BAD_REQUEST', 'Choose someone whose Drive access is on');
  }
  await pg.begin(async (tx) => {
    if (items > 0) {
      await tx`update nodes set owner_id = ${transferTo!}, updated_at = now() where owner_id = ${id}`;
      // The new owner no longer needs shares on what is now theirs.
      await tx`delete from shares s using nodes n where s.node_id = n.id and n.owner_id = ${transferTo!} and s.user_id = ${transferTo!}`;
    }
    await tx`delete from shares where user_id = ${id}`;
    await tx`delete from stars where user_id = ${id}`;
    await tx`delete from node_opens where user_id = ${id}`;
    await tx`delete from rules where subject_type = 'user' and subject = ${id}`;
    await tx`update sessions set revoked_at = now() where user_id = ${id} and revoked_at is null`;
    await tx`update app_passwords set revoked_at = now() where user_id = ${id} and revoked_at is null`;
    await tx`update api_keys set revoked_at = now() where user_id = ${id} and revoked_at is null`;
    await tx`update users set name = 'Removed person', phone = null, email = null, mds_user_id = null, active = false,
      role = 'user', webdav_enabled = false, quota_mb = null, removed_at = now() where id = ${id}`;
  });
  await audit(c, 'user_remove', id, { transferTo: transferTo ?? null, items, was: u.name });
  return ok(c, { removed: true, transferred: items });
});
