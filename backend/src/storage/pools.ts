import { eq } from 'drizzle-orm';
import { db, pg } from '../db';
import { storagePools } from '../db/schema';
import { getSetting } from '../services/policy';
import { localStorage, s3Storage, storage, type S3Config, type Storage } from './index';

/**
 * Storage pools: more than one place for file bytes. "main" is the storage from .env; admins add
 * more (another disk, another SeaweedFS/S3). Each file remembers its pool (nodes.pool_id, null =
 * main). New uploads go to the pool pinned on the nearest folder above, else the default pool.
 */
export const MAIN = 'main';
const cache = new Map<string, Storage>();

export function storageFromConfig(kind: string, config: Record<string, unknown>): Storage {
  if (kind === 'local') return localStorage(String(config.dir));
  return s3Storage(config as unknown as S3Config);
}

/** The storage for a pool id (null / "main" = main). Unknown pools fall back to main. */
export async function poolStorage(poolId: string | null | undefined): Promise<Storage> {
  if (!poolId || poolId === MAIN) return storage;
  const hit = cache.get(poolId);
  if (hit) return hit;
  const [p] = await db.select().from(storagePools).where(eq(storagePools.id, poolId));
  if (!p) return storage;
  const s = storageFromConfig(p.kind, p.config as Record<string, unknown>);
  cache.set(poolId, s);
  return s;
}

export const forgetPool = (id: string) => cache.delete(id);

/** Where a new file in this folder goes. */
export async function poolForNewFile(parentId: string | null): Promise<string | null> {
  if (parentId) {
    const [pinned] = await pg<{ poolId: string }[]>`
      with recursive chain as (
        select id, parent_id, pool_id, 0 as depth from nodes where id = ${parentId}
        union all
        select p.id, p.parent_id, p.pool_id, c.depth + 1 from nodes p join chain c on p.id = c.parent_id
      ) select pool_id as "poolId" from chain where pool_id is not null order by depth limit 1`;
    if (pinned) return pinned.poolId === MAIN ? null : pinned.poolId;
  }
  const d = await getSetting<string | null>('default_pool', null);
  return d && d !== MAIN ? d : null;
}
