import { createHash, createHmac, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../db';
import { apiKeys, users, webhookDeliveries, webhooks, type User } from '../db/schema';
import { badRequest, notFound } from '../utils/response';

// ---------- API keys ----------

/**
 * API keys let another system use the Drive API as the person who made the key
 * (Authorization: Bearer drv_…). The key is shown once; only its hash is kept.
 */
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createApiKey(name: string, user: User) {
  const prefix = randomBytes(4).toString('hex');
  const token = `drv_${prefix}_${randomBytes(24).toString('base64url')}`;
  const [row] = await db.insert(apiKeys).values({ userId: user.id, name: name.trim().slice(0, 80) || 'API key', prefix, hash: sha(token) }).returning();
  return { key: keyView(row!, user.name), token };
}

const keyView = (k: typeof apiKeys.$inferSelect, owner?: string) => ({
  id: k.id,
  name: k.name,
  prefix: `drv_${k.prefix}_…`,
  owner: owner ?? null,
  userId: k.userId,
  createdAt: k.createdAt,
  lastUsedAt: k.lastUsedAt,
  revokedAt: k.revokedAt,
});

export async function listApiKeys() {
  const rows = await db.select({ k: apiKeys, owner: users.name }).from(apiKeys).innerJoin(users, eq(users.id, apiKeys.userId)).orderBy(desc(apiKeys.createdAt));
  return rows.map((r) => keyView(r.k, r.owner));
}

export async function revokeApiKey(id: string) {
  const [k] = await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, id)).returning();
  if (!k) throw notFound('API key');
  return k;
}

/** The person behind an API key, or null. */
export async function userForApiKey(token: string): Promise<User | null> {
  const [row] = await db
    .select({ k: apiKeys, u: users })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.hash, sha(token)), isNull(apiKeys.revokedAt)));
  if (!row || !row.u.active) return null;
  if (!row.k.lastUsedAt || Date.now() - row.k.lastUsedAt.getTime() > 60_000) {
    await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.k.id));
  }
  return row.u;
}

// ---------- webhooks ----------

/** Webhook events, and the audit actions they come from. */
export const WEBHOOK_EVENTS: Record<string, string> = {
  upload: 'file.uploaded',
  download: 'file.downloaded',
  scan_blocked: 'file.blocked',
  folder_create: 'folder.created',
  rename: 'item.renamed',
  move: 'item.moved',
  trash: 'item.trashed',
  restore: 'item.restored',
  delete: 'item.deleted',
  share: 'item.shared',
  unshare: 'item.unshared',
  transfer: 'item.owner_changed',
  link_open: 'link.opened',
};
export const EVENT_NAMES = [...new Set(Object.values(WEBHOOK_EVENTS))];

const checkUrl = (url: string) => {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
  } catch {
    throw badRequest('Enter a full address starting with https://');
  }
};

export async function createWebhook(url: string, events: string[], user: User) {
  checkUrl(url);
  const list = events.filter((e) => EVENT_NAMES.includes(e));
  if (!list.length) throw badRequest('Choose at least one event');
  const secret = `whsec_${randomBytes(24).toString('base64url')}`;
  const [row] = await db.insert(webhooks).values({ url, secret, events: list, createdBy: user.id }).returning();
  return { webhook: hookView(row!), secret };
}

const hookView = (w: typeof webhooks.$inferSelect) => ({ id: w.id, url: w.url, events: w.events, active: w.active, createdAt: w.createdAt });

export async function listWebhooks() {
  const rows = await db.select().from(webhooks).orderBy(desc(webhooks.createdAt));
  const stats = await db
    .select({ id: webhookDeliveries.webhookId, failed: sql<number>`count(*) filter (where ${webhookDeliveries.status} = 'failed')::int`, pending: sql<number>`count(*) filter (where ${webhookDeliveries.status} = 'pending')::int` })
    .from(webhookDeliveries)
    .groupBy(webhookDeliveries.webhookId);
  const by = new Map(stats.map((s) => [s.id, s]));
  return rows.map((w) => ({ ...hookView(w), failed: by.get(w.id)?.failed ?? 0, pending: by.get(w.id)?.pending ?? 0 }));
}

export async function setWebhookActive(id: string, active: boolean) {
  const [w] = await db.update(webhooks).set({ active }).where(eq(webhooks.id, id)).returning();
  if (!w) throw notFound('Webhook');
}

export async function deleteWebhook(id: string) {
  await db.delete(webhooks).where(eq(webhooks.id, id));
}

export async function deliveries(id: string) {
  return db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookId, id)).orderBy(desc(webhookDeliveries.createdAt)).limit(50);
}

/** Queues an event for every active webhook that wants it. */
export async function emit(event: string, data: Record<string, unknown>, onlyWebhook?: string) {
  const hooks = await db.select().from(webhooks).where(eq(webhooks.active, true));
  const wanted = hooks.filter((h) => (onlyWebhook ? h.id === onlyWebhook : h.events.includes(event)));
  if (!wanted.length) return;
  const payload = { event, at: new Date().toISOString(), data };
  await db.insert(webhookDeliveries).values(wanted.map((h) => ({ webhookId: h.id, event, payload })));
  void deliverDue();
}

/** From the audit log: actions that are webhook events are sent on. */
export async function emitFromAudit(action: string, data: Record<string, unknown>) {
  const event = WEBHOOK_EVENTS[action];
  if (event) await emit(event, data);
}

const BACKOFF_MIN = [1, 5, 30, 120, 360];
let delivering = false;
let again = false;

/** Sends what is due. Signed: X-Drive-Signature = sha256 HMAC of "<timestamp>.<body>" with the secret. */
export async function deliverDue() {
  if (delivering) {
    again = true; // new work arrived while sending: go round once more afterwards
    return;
  }
  delivering = true;
  try {
    const due = await db
      .select({ d: webhookDeliveries, h: webhooks })
      .from(webhookDeliveries)
      .innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
      .where(and(eq(webhookDeliveries.status, 'pending'), lte(webhookDeliveries.nextAttemptAt, new Date())))
      .orderBy(asc(webhookDeliveries.createdAt))
      .limit(20);
    for (const { d, h } of due) {
      const body = JSON.stringify({ id: d.id, ...(d.payload as object) });
      const ts = Math.floor(Date.now() / 1000).toString();
      const sig = createHmac('sha256', h.secret).update(`${ts}.${body}`).digest('hex');
      let code: number | null = null;
      let error: string | null = null;
      try {
        const res = await fetch(h.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'Drive-Webhooks/1', 'X-Drive-Event': d.event, 'X-Drive-Delivery': d.id, 'X-Drive-Timestamp': ts, 'X-Drive-Signature': `sha256=${sig}` },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        code = res.status;
        if (!res.ok) error = `Answered ${res.status}`;
      } catch (e) {
        error = (e as Error).message;
      }
      const attempts = d.attempts + 1;
      if (!error) {
        await db.update(webhookDeliveries).set({ status: 'delivered', attempts, responseCode: code, error: null, deliveredAt: new Date() }).where(eq(webhookDeliveries.id, d.id));
      } else {
        const wait = BACKOFF_MIN[attempts - 1];
        await db
          .update(webhookDeliveries)
          .set({ status: wait === undefined ? 'failed' : 'pending', attempts, responseCode: code, error: error.slice(0, 300), nextAttemptAt: new Date(Date.now() + (wait ?? 0) * 60_000) })
          .where(eq(webhookDeliveries.id, d.id));
      }
    }
  } catch (e) {
    console.error('webhook delivery failed', e);
  } finally {
    delivering = false;
    if (again) {
      again = false;
      void deliverDue();
    }
  }
}
