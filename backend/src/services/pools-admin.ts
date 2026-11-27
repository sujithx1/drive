import { eq, sql } from 'drizzle-orm';
import { env } from '../config/env';
import { db, pg } from '../db';
import { nodes, storagePools } from '../db/schema';
import { storage } from '../storage';
import { MAIN, forgetPool, poolStorage, storageFromConfig } from '../storage/pools';
import { badRequest, notFound } from '../utils/response';
import { getSetting, putSetting } from './policy';

/** Pools with how much they hold and whether they answer. Secrets are never sent back. */
export async function listPools() {
  const rows = await db.select().from(storagePools).orderBy(storagePools.createdAt);
  const usage = await pg<{ poolId: string; files: number; bytes: number }[]>`
    select coalesce(pool_id, 'main') as "poolId", count(*)::int as files, coalesce(sum(size), 0)::float8 as bytes
    from nodes where type = 'file' and storage_key is not null group by 1`;
  const by = new Map(usage.map((u) => [u.poolId, u]));
  const def = (await getSetting<string | null>('default_pool', null)) ?? MAIN;
  const all = [
    { id: MAIN, name: 'Main storage (.env)', kind: storage.kind, where: storage.kind === 's3' ? `${env.S3_ENDPOINT} / ${env.S3_BUCKET}` : env.LOCAL_STORAGE_DIR, builtIn: true },
    ...rows.map((p) => {
      const c = p.config as Record<string, string>;
      return { id: p.id, name: p.name, kind: p.kind as 'local' | 's3', where: p.kind === 'local' ? c.dir! : `${c.endpoint} / ${c.bucket}`, builtIn: false };
    }),
  ];
  return Promise.all(
    all.map(async (p) => ({
      ...p,
      isDefault: p.id === def,
      files: by.get(p.id)?.files ?? 0,
      bytes: by.get(p.id)?.bytes ?? 0,
      ok: await (await poolStorage(p.id)).ping().then(() => true, () => false),
    })),
  );
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'pool';

/** Adds a pool after checking it really works (writes, reads back and deletes a small file). */
export async function addPool(input: { name: string; kind: 'local' | 's3'; dir?: string; endpoint?: string; bucket?: string; region?: string; accessKey?: string; secretKey?: string }) {
  const config = input.kind === 'local' ? { dir: input.dir?.trim() } : { endpoint: input.endpoint?.trim(), bucket: input.bucket?.trim(), region: input.region?.trim() || 'us-east-1', accessKey: input.accessKey ?? '', secretKey: input.secretKey ?? '' };
  if (input.kind === 'local' && !config.dir) throw badRequest('Enter the folder for this pool');
  if (input.kind === 's3' && (!('endpoint' in config) || !config.endpoint || !config.bucket)) throw badRequest('Enter the S3 address and bucket');
  const s = storageFromConfig(input.kind, config);
  const probe = `.drive-pool-check-${crypto.randomUUID()}`;
  try {
    await s.put(probe, new Response('ok').body!, 'text/plain');
    const back = s.get(probe);
    const text = await new Response(back instanceof Blob ? back : back).text();
    await s.delete(probe);
    if (text !== 'ok') throw new Error('read back something else');
  } catch (e) {
    throw badRequest(`Drive could not write to this pool: ${(e as Error).message}`);
  }
  let id = slug(input.name);
  const taken = new Set((await db.select({ id: storagePools.id }).from(storagePools)).map((r) => r.id).concat(MAIN));
  for (let i = 2; taken.has(id); i++) id = `${slug(input.name)}-${i}`;
  await db.insert(storagePools).values({ id, name: input.name.trim().slice(0, 60), kind: input.kind, config });
  return id;
}

export async function setDefaultPool(id: string) {
  if (id !== MAIN) {
    const [p] = await db.select().from(storagePools).where(eq(storagePools.id, id));
    if (!p) throw notFound('Pool');
  }
  await putSetting('default_pool', id === MAIN ? null : id);
}

export async function removePool(id: string) {
  if (id === MAIN) throw badRequest('The main storage cannot be removed');
  const [row] = await pg<{ n: number }[]>`select count(*)::int as n from nodes where pool_id = ${id} and storage_key is not null`;
  const n = row?.n ?? 0;
  if (n > 0) throw badRequest(`${n} file(s) are still in this pool. Move them to another pool first.`);
  await pg`update nodes set pool_id = null where pool_id = ${id}`; // folder pins
  await db.delete(storagePools).where(eq(storagePools.id, id));
  if ((await getSetting<string | null>('default_pool', null)) === id) await putSetting('default_pool', null);
  forgetPool(id);
}

/** Pins a folder to a pool: new uploads inside it go there. null = no pin (inherit). */
export async function pinFolder(folderId: string, poolId: string | null) {
  const [f] = await db.select().from(nodes).where(eq(nodes.id, folderId));
  if (!f || f.type !== 'folder') throw badRequest('Pick a folder');
  if (poolId && poolId !== MAIN) {
    const [p] = await db.select().from(storagePools).where(eq(storagePools.id, poolId));
    if (!p) throw notFound('Pool');
  }
  await db.update(nodes).set({ poolId }).where(eq(nodes.id, folderId));
}

// ---------- moving files between pools (background) ----------

export const moveJob = { running: false, from: '', to: '', total: 0, done: 0, failed: 0, bytes: 0, lastError: '' as string, startedAt: '' as string, finishedAt: '' as string };

/** Copies every file of one pool to another, then deletes the old copy. One file at a time. */
export async function startMove(from: string, to: string) {
  if (moveJob.running) throw badRequest('A move is already running');
  if (from === to) throw badRequest('Pick two different pools');
  const files = await pg<{ id: string; key: string; type: string | null }[]>`
    select id, storage_key as key, mime_type as type from nodes
    where type = 'file' and storage_key is not null and coalesce(pool_id, 'main') = ${from}`;
  Object.assign(moveJob, { running: true, from, to, total: files.length, done: 0, failed: 0, bytes: 0, lastError: '', startedAt: new Date().toISOString(), finishedAt: '' });
  void (async () => {
    const src = await poolStorage(from);
    const dst = await poolStorage(to);
    for (const f of files) {
      try {
        const body = src.get(f.key);
        const size = await dst.put(f.key, body instanceof Blob ? body.stream() : body, f.type ?? 'application/octet-stream');
        await db.update(nodes).set({ poolId: to === MAIN ? null : to }).where(sql`${nodes.id} = ${f.id}`);
        await src.delete(f.key);
        moveJob.bytes += size;
        moveJob.done++;
      } catch (e) {
        moveJob.failed++;
        moveJob.lastError = `${f.id}: ${(e as Error).message}`;
      }
    }
    moveJob.running = false;
    moveJob.finishedAt = new Date().toISOString();
  })();
}
