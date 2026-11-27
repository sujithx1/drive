import { and, desc, eq, isNull } from 'drizzle-orm';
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
import { notFound } from '../utils/response';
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
