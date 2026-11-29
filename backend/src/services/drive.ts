import { and, eq, isNull, sql as dsql } from 'drizzle-orm';
import { env } from '../config/env';
import { db, pg } from '../db';
import { nodes, shares, stars, type Node, type User } from '../db/schema';
import { newStorageKey, storage as mainStorage } from '../storage';
import { poolForNewFile, poolStorage } from '../storage/pools';
import { queueScan } from './scan';
import { accessFor, accessForMany, type Caps } from './policy';
import { quotaLeft } from './quota';
import { AppError, badRequest, forbidden, notFound } from '../utils/response';

/**
 * Drive rules, kept small:
 * - Roles on an item: 3 owner, 2 editor, 1 viewer, 0 none. Owning or being shared an item gives
 *   the same role on everything inside it (Postgres function node_role, see drizzle/0000_init.sql).
 * - Editors add, rename, move and trash. Only the owner shares, restores and deletes for good.
 * - Trashing a folder trashes everything inside it with the same time, so restore brings it all back.
 */
export const ROLE = { none: 0, viewer: 1, editor: 2, owner: 3 } as const;
export const roleName = (r: number) => (r >= 3 ? 'owner' : r === 2 ? 'editor' : r === 1 ? 'viewer' : 'none');

export interface Item {
  id: string;
  type: 'folder' | 'file' | 'link';
  name: string;
  url: string | null;
  /** Folder colour name, or null. */
  color?: string | null;
  mimeType: string | null;
  size: number;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
  ownerId: string;
  ownerName: string;
  starred: boolean;
  shared: boolean;
  /** Virus scan state (null when the scanner is off). */
  scanStatus: 'pending' | 'clean' | 'infected' | 'skipped' | 'error' | null;
  /** Trash: the folder it was in ('My drive' at the top). */
  parentName?: string;
  /** Recent: when this person last opened it. */
  openedAt?: string | null;
}

const cols = (me: string) => pg`
  n.id, n.type, n.name, n.url, n.mime_type as "mimeType", n.scan_status as "scanStatus", n.vault_id as "vaultId", n.color, n.size::float8 as size, n.parent_id as "parentId",
  n.created_at as "createdAt", n.updated_at as "updatedAt", n.trashed_at as "trashedAt",
  n.owner_id as "ownerId", u.name as "ownerName",
  exists(select 1 from stars s where s.node_id = n.id and s.user_id = ${me}) as starred,
  exists(select 1 from shares sh where sh.node_id = n.id) as shared`;

const order = pg`order by (n.type = 'folder') desc, lower(n.name)`;

export async function roleOn(nodeId: string, userId: string): Promise<number> {
  const [r] = await pg<{ role: number }[]>`select node_role(${nodeId}, ${userId}) as role`;
  return r?.role ?? 0;
}

/**
 * The item, if it exists and the user has at least `min` on it. Asking for editor also needs
 * the "edit" ability (access rules can make a folder read-only, and personal devices are view only).
 */
export async function requireNode(nodeId: string, user: User, min: number = ROLE.viewer): Promise<{ node: Node; role: number; caps: Caps }> {
  if (!/^[0-9a-f-]{36}$/i.test(nodeId)) throw notFound();
  const [node] = await db.select().from(nodes).where(eq(nodes.id, nodeId));
  if (!node) throw notFound();
  const { role, caps } = await accessFor(nodeId, user);
  if (role === 0) throw notFound();
  if (node.trashedAt && min > ROLE.viewer) throw badRequest('This item is in the trash');
  if (role < min) throw forbidden(min >= ROLE.owner ? 'Only the owner can do this' : 'You can view this but not change it');
  if (min === ROLE.editor && !caps.edit) throw forbidden('Not allowed by policy: this item is view only for you');
  return { node, role, caps };
}

/** The item, if the user may use one of the abilities on it (download, print, share, link). */
export async function requireCap(nodeId: string, user: User, cap: keyof Caps) {
  const r = await requireNode(nodeId, user);
  if (!r.caps[cap]) {
    const what = { edit: 'changing', download: 'downloading', print: 'printing', share: 'sharing', link: 'external links for' }[cap];
    throw forbidden(`Not allowed by policy: ${what} this item is turned off for you`);
  }
  return r;
}

/** Adds the user's role and abilities to each item, so the app can show only what is allowed. */
export async function withAccess<T extends { id: string }>(items: T[], user: User) {
  const acc = await accessForMany(items.map((i) => i.id), user);
  return items.map((i) => {
    const a = acc.get(i.id)!;
    return { ...i, role: a.roleName ?? 'none', caps: a.caps };
  });
}

/** Breadcrumbs from the highest folder the user can see down to (and with) this one. */
async function pathOf(nodeId: string, userId: string) {
  const rows = await pg<{ id: string; name: string; parentId: string | null; ownerId: string; depth: number }[]>`
    with recursive chain as (
      select id, name, parent_id, owner_id, 0 as depth from nodes where id = ${nodeId}
      union all
      select n.id, n.name, n.parent_id, n.owner_id, c.depth + 1 from nodes n join chain c on n.id = c.parent_id
    )
    select id, name, parent_id as "parentId", owner_id as "ownerId", depth from chain
    where node_role(id, ${userId}) > 0 order by depth desc`;
  const top = rows[0];
  const root: 'my' | 'shared' = top && top.parentId === null && top.ownerId === userId ? 'my' : 'shared';
  return { root, path: rows.map((r) => ({ id: r.id, name: r.name })) };
}

export type View = 'my' | 'shared' | 'recent' | 'starred' | 'trash';

export async function listView(view: View, user: User) {
  return withAccess(await listViewRaw(view, user), user);
}

async function listViewRaw(view: View, user: User): Promise<Item[]> {
  const me = user.id;
  switch (view) {
    case 'my':
      return pg<Item[]>`select ${cols(me)} from nodes n join users u on u.id = n.owner_id
        where n.parent_id is null and n.owner_id = ${me} and n.trashed_at is null ${order}`;
    case 'shared':
      return pg<Item[]>`select ${cols(me)} from nodes n join users u on u.id = n.owner_id
        where n.trashed_at is null and n.owner_id <> ${me}
          and exists(select 1 from shares s where s.node_id = n.id and s.user_id = ${me}) ${order}`;
    case 'recent':
      // Files and links this person opened, plus their own files that changed lately.
      return pg<Item[]>`select ${cols(me)}, o.opened_at as "openedAt" from nodes n join users u on u.id = n.owner_id
        left join node_opens o on o.node_id = n.id and o.user_id = ${me}
        where n.type <> 'folder' and n.trashed_at is null
          and (o.node_id is not null or n.owner_id = ${me}) and node_role(n.id, ${me}) > 0
        order by greatest(coalesce(o.opened_at, 'epoch'), case when n.owner_id = ${me} then n.updated_at else 'epoch' end) desc
        limit 50`;
    case 'starred':
      return pg<Item[]>`select ${cols(me)} from stars st join nodes n on n.id = st.node_id join users u on u.id = n.owner_id
        where st.user_id = ${me} and n.trashed_at is null and node_role(n.id, ${me}) > 0 ${order}`;
    case 'trash':
      // Only the top of each trashed group (a trashed folder hides what was trashed with it).
      return pg<Item[]>`select ${cols(me)}, coalesce(p.name, 'My drive') as "parentName" from nodes n join users u on u.id = n.owner_id
        left join nodes p on p.id = n.parent_id
        where n.trashed_at is not null and node_role(n.id, ${me}) = 3
          and (p.id is null or p.trashed_at is null or p.trashed_at <> n.trashed_at)
        order by n.trashed_at desc`;
  }
}

export async function listFolder(folderId: string, user: User) {
  const { node, role, caps } = await requireNode(folderId, user);
  if (node.type !== 'folder') throw badRequest('This is not a folder');
  if (node.trashedAt) throw badRequest('This folder is in the trash');
  const [items, where] = await Promise.all([
    pg<Item[]>`select ${cols(user.id)} from nodes n join users u on u.id = n.owner_id
      where n.parent_id = ${folderId} and n.trashed_at is null ${order}`,
    pathOf(folderId, user.id),
  ]);
  return { folder: { id: node.id, name: node.name, role: roleName(role), caps, ownerId: node.ownerId, vaultId: node.vaultId }, ...where, items: await withAccess(items, user) };
}

export async function itemDetails(nodeId: string, user: User) {
  const { role, caps } = await requireNode(nodeId, user);
  const [[item], where] = await Promise.all([
    pg<Item[]>`select ${cols(user.id)} from nodes n join users u on u.id = n.owner_id where n.id = ${nodeId}`,
    pathOf(nodeId, user.id),
  ]);
  return { item: { ...item!, role: roleName(role), caps }, role: roleName(role), caps, ...where };
}

export async function search(q: string, user: User) {
  const term = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  return withAccess(await pg<Item[]>`select ${cols(user.id)} from nodes n join users u on u.id = n.owner_id
    where n.trashed_at is null and n.name ilike ${term} and node_role(n.id, ${user.id}) > 0
    ${order} limit 100`, user);
}

// ---------- names ----------

const splitName = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
};

export function cleanName(raw: string): string {
  const name = raw.replace(/[\u0000-\u001f/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name || name === '.' || name === '..') throw badRequest('Give it a name');
  return name;
}

/** "Report.pdf" → "Report (1).pdf" when the name is taken in that folder. */
export async function freeName(name: string, parentId: string | null, ownerId: string, skipId?: string): Promise<string> {
  const taken = new Set(
    (
      await pg<{ name: string }[]>`select lower(name) as name from nodes
        where trashed_at is null and ${parentId ? pg`parent_id = ${parentId}` : pg`parent_id is null and owner_id = ${ownerId}`}
          ${skipId ? pg`and id <> ${skipId}` : pg``}`
    ).map((r) => r.name),
  );
  if (!taken.has(name.toLowerCase())) return name;
  const [stem, ext] = splitName(name);
  for (let i = 1; ; i++) {
    const next = `${stem} (${i})${ext}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

/** Where a new item goes: a folder the user may add to, or their own My drive (null). */
export async function targetFolder(parentId: string | null | undefined, user: User, what: 'file' | 'folder' | 'link' | 'doc' = 'file'): Promise<string | null> {
  if (!parentId) return null;
  const { node } = await requireNode(parentId, user, ROLE.editor);
  if (node.type !== 'folder') throw badRequest('You can only add items to a folder');
  if (node.vaultId && what !== 'file') throw badRequest('A vault folder holds uploaded files only (no folders, links, documents or spreadsheets)');
  return node.id;
}

/** The vault a folder is (or null). */
async function vaultOf(folderId: string | null) {
  if (!folderId) return null;
  const [r] = await pg<{ vaultId: string | null }[]>`select vault_id as "vaultId" from nodes where id = ${folderId}`;
  return r?.vaultId ?? null;
}

// ---------- changes ----------

export async function createFolder(name: string, parentId: string | null | undefined, user: User) {
  const parent = await targetFolder(parentId, user, 'folder');
  const [row] = await db
    .insert(nodes)
    .values({ ownerId: user.id, parentId: parent, type: 'folder', name: await freeName(cleanName(name), parent, user.id) })
    .returning();
  return row!;
}

export async function createLink(name: string, url: string, parentId: string | null | undefined, user: User) {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    throw badRequest('Enter a full web address, starting with https://');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw badRequest('Only http and https addresses can be saved');
  const parent = await targetFolder(parentId, user, 'link');
  const clean = cleanName(name || u.hostname);
  const [row] = await db
    .insert(nodes)
    .values({ ownerId: user.id, parentId: parent, type: 'link', name: await freeName(clean, parent, user.id), url: u.toString() })
    .returning();
  return row!;
}

/** Remembers that this person opened an item (for Recent). */
export async function recordOpen(nodeId: string, user: User) {
  await pg`insert into node_opens (user_id, node_id, opened_at) values (${user.id}, ${nodeId}, now())
    on conflict (user_id, node_id) do update set opened_at = now()`;
}

/** Every file under the chosen items, with its path inside the zip. */
export async function zipEntries(ids: string[], user: User) {
  if (!ids.length || ids.length > 500) throw badRequest('Choose between 1 and 500 items');
  for (const id of ids) await requireNode(id, user);
  const rows = await pg<{ id: string; path: string; key: string; size: number; poolId: string | null; vaultId: string | null }[]>`
    with recursive tree as (
      select id, type, storage_key, name::text as path from nodes where id in ${pg(ids)} and trashed_at is null
      union all
      select n.id, n.type, n.storage_key, t.path || '/' || n.name from nodes n join tree t on n.parent_id = t.id
      where n.trashed_at is null
    ) select t.id, t.path, t.storage_key as key, n.size::float8 as size, n.pool_id as "poolId", n.vault_id as "vaultId" from tree t join nodes n on n.id = t.id
      where t.type = 'file' and t.storage_key is not null order by t.path`;
  if (rows.some((r) => r.vaultId)) throw badRequest('Vault files are encrypted: download them one at a time');
  const access = await accessForMany(rows.map((r) => r.id), user);
  const blocked = rows.filter((r) => !access.get(r.id)?.caps.download).length;
  if (blocked) throw forbidden(`Not allowed by policy: you may not download ${blocked === rows.length ? 'these files' : `${blocked} of these ${rows.length} files`}`);
  // Two chosen items with the same name would clash inside the zip: number the later ones.
  const seen = new Set<string>();
  return rows.map((r) => {
    let path = r.path;
    for (let i = 1; seen.has(path.toLowerCase()); i++) {
      const [stem, ext] = splitName(r.path);
      path = `${stem} (${i})${ext}`;
    }
    seen.add(path.toLowerCase());
    return { ...r, path };
  });
}

export async function uploadFile(
  input: { name: string; parentId?: string | null; type: string; body: ReadableStream<Uint8Array>; size?: number; vaultEncrypted?: boolean },
  user: User,
) {
  const parent = await targetFolder(input.parentId, user);
  const vaultId = await vaultOf(parent);
  if (vaultId && !input.vaultEncrypted) throw badRequest('Files in a vault must be encrypted in your browser. Unlock the vault and upload again.');
  if (!vaultId && input.vaultEncrypted) throw badRequest('This folder is not a vault');
  const name = cleanName(input.name);
  const left = await quotaLeft(user);
  if (input.size !== undefined && input.size > left) throw storageFull();
  const key = newStorageKey();
  const poolId = await poolForNewFile(parent);
  const store = await poolStorage(poolId);
  const size = await store.put(key, input.body, input.type);
  if (size > left) {
    await store.delete(key);
    throw storageFull();
  }
  try {
    const [row] = await db
      .insert(nodes)
      .values({ ownerId: user.id, parentId: parent, type: 'file', name: await freeName(name, parent, user.id), mimeType: input.type, size, storageKey: key, poolId, vaultId })
      .returning();
    if (parent) await db.update(nodes).set({ updatedAt: new Date() }).where(eq(nodes.id, parent));
    if (!vaultId) await queueScan(row!.id, size); // vault files are encrypted: nothing to scan
    return row!;
  } catch (err) {
    await store.delete(key);
    throw err;
  }
}

/** New contents for an existing file (mapped drive saves, vault "replace with a new version"). */
export async function replaceContent(nodeId: string, input: { body: ReadableStream<Uint8Array>; type?: string; size?: number; vaultEncrypted?: boolean }, user: User) {
  const { node } = await requireNode(nodeId, user, ROLE.editor);
  if (node.type !== 'file') throw badRequest('Only files have contents');
  if (node.vaultId && !input.vaultEncrypted) throw badRequest('Vault files must be encrypted in your browser');
  const left = (await quotaLeft(node.ownerId === user.id ? user : ({ ...user, id: node.ownerId, quotaMb: null } as User))) + node.size;
  if (input.size !== undefined && input.size > left) throw storageFull();
  const key = newStorageKey();
  const store = await poolStorage(node.poolId);
  const size = await store.put(key, input.body, input.type ?? node.mimeType ?? 'application/octet-stream');
  const [row] = await db
    .update(nodes)
    .set({ storageKey: key, size, mimeType: input.type ?? node.mimeType, updatedAt: new Date(), scanStatus: null, scanResult: null })
    .where(eq(nodes.id, nodeId))
    .returning();
  if (node.storageKey) await store.delete(node.storageKey);
  if (!node.vaultId) await queueScan(nodeId, size);
  return row!;
}

const storageFull = () => new AppError(413, 'STORAGE_FULL', 'Your storage is full. Delete files (and empty the trash) or ask an admin for more space.');

export async function renameNode(nodeId: string, name: string, user: User) {
  const { node } = await requireNode(nodeId, user, ROLE.editor);
  const free = await freeName(cleanName(name), node.parentId, node.ownerId, node.id);
  const [row] = await db.update(nodes).set({ name: free, updatedAt: new Date() }).where(eq(nodes.id, nodeId)).returning();
  return row!;
}

/** Folder colours people can pick (names, so the app decides the exact shade per theme). */
export const FOLDER_COLORS = ['grey', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;

export async function setColor(nodeId: string, color: string | null, user: User) {
  const { node } = await requireNode(nodeId, user, ROLE.editor);
  if (node.type !== 'folder') throw badRequest('Only folders have a colour');
  const [row] = await db.update(nodes).set({ color }).where(eq(nodes.id, nodeId)).returning();
  return row!;
}

export async function moveNode(nodeId: string, toFolderId: string | null, user: User) {
  const { node, role } = await requireNode(nodeId, user, ROLE.editor);
  if ((node.vaultId && node.vaultId !== node.id) || (await vaultOf(toFolderId))) {
    throw badRequest('Files cannot be moved in or out of a vault. Upload them into the vault instead.');
  }
  if (toFolderId === null) {
    // To the top of My drive: only the owner (it lands in their own My drive).
    if (role < ROLE.owner || node.ownerId !== user.id) throw forbidden('Only the owner can move this to My drive');
  } else {
    const { node: to } = await requireNode(toFolderId, user, ROLE.editor);
    if (to.type !== 'folder') throw badRequest('Pick a folder');
    const [cycle] = await pg`
      with recursive chain as (
        select id, parent_id from nodes where id = ${toFolderId}
        union all
        select n.id, n.parent_id from nodes n join chain c on n.id = c.parent_id
      ) select 1 from chain where id = ${nodeId}`;
    if (cycle) throw badRequest('A folder cannot go inside itself');
  }
  if (node.parentId === toFolderId) return node;
  const name = await freeName(node.name, toFolderId, node.ownerId, node.id);
  const [row] = await db.update(nodes).set({ parentId: toFolderId, name, updatedAt: new Date() }).where(eq(nodes.id, nodeId)).returning();
  return row!;
}

const subtree = (nodeId: string) => pg`
  with recursive tree as (
    select id from nodes where id = ${nodeId}
    union all
    select n.id from nodes n join tree t on n.parent_id = t.id
  ) select id from tree`;

export async function trashNode(nodeId: string, user: User) {
  await requireNode(nodeId, user, ROLE.editor);
  await pg`update nodes set trashed_at = now() where trashed_at is null and id in (${subtree(nodeId)})`;
}

export async function restoreNode(nodeId: string, user: User) {
  const { node, role } = await requireNode(nodeId, user);
  if (role < ROLE.owner) throw forbidden('Only the owner can restore this');
  if (!node.trashedAt) return;
  await pg.begin(async (tx) => {
    // Compared in SQL: Postgres keeps microseconds, a JS Date does not.
    await tx`update nodes set trashed_at = null
      where trashed_at = (select trashed_at from nodes where id = ${nodeId}) and id in (${subtree(nodeId)})`;
    // Its folder is still in the trash (or gone): bring it back to the top of My drive.
    await tx`update nodes n set parent_id = null, updated_at = now()
      from nodes p where n.id = ${nodeId} and p.id = n.parent_id and p.trashed_at is not null`;
    const free = await freeName(node.name, null, node.ownerId, node.id);
    await tx`update nodes set name = ${free} where id = ${nodeId} and parent_id is null`;
  });
}

/** Deletes items and their bytes for good. */
export async function purge(ids: string[]) {
  if (!ids.length) return 0;
  const keys = await pg<{ key: string; poolId: string | null }[]>`
    with recursive tree as (
      select id, storage_key, pool_id from nodes where id in ${pg(ids)}
      union all
      select n.id, n.storage_key, n.pool_id from nodes n join tree t on n.parent_id = t.id
    ) select distinct storage_key as key, pool_id as "poolId" from tree where storage_key is not null`;
  await pg`delete from nodes where id in ${pg(ids)}`;
  for (const { key, poolId } of keys) await (await poolStorage(poolId)).delete(key);
  return ids.length;
}

export async function deleteForever(nodeId: string, user: User) {
  const { node, role } = await requireNode(nodeId, user);
  if (role < ROLE.owner) throw forbidden('Only the owner can delete this');
  if (!node.trashedAt) throw badRequest('Move it to the trash first');
  await purge([nodeId]);
}

export async function emptyTrash(user: User) {
  const items = await listView('trash', user);
  return purge(items.map((i) => i.id));
}

/** Runs every hour: removes items that have been in the trash longer than TRASH_DAYS. */
export async function purgeOldTrash() {
  const rows = await pg<{ id: string }[]>`select n.id from nodes n left join nodes p on p.id = n.parent_id
    where n.trashed_at < now() - make_interval(days => ${env.TRASH_DAYS})
      and (p.id is null or p.trashed_at is null or p.trashed_at <> n.trashed_at)`;
  return purge(rows.map((r) => r.id));
}

export async function setStar(nodeId: string, on: boolean, user: User) {
  await requireNode(nodeId, user);
  if (on) await db.insert(stars).values({ userId: user.id, nodeId }).onConflictDoNothing();
  else await db.delete(stars).where(and(eq(stars.userId, user.id), eq(stars.nodeId, nodeId)));
}

export async function usage(user: User) {
  const [r] = await db
    .select({ used: dsql<number>`coalesce(sum(${nodes.size}), 0)::float8`, files: dsql<number>`count(*) filter (where ${nodes.type} = 'file')::int` })
    .from(nodes)
    .where(eq(nodes.ownerId, user.id));
  const [t] = await db
    .select({ inTrash: dsql<number>`coalesce(sum(${nodes.size}), 0)::float8` })
    .from(nodes)
    .where(and(eq(nodes.ownerId, user.id), dsql`${nodes.trashedAt} is not null`));
  const left = await quotaLeft(user);
  const used = r?.used ?? 0;
  // Space by kind of file (not in the trash), for the Storage page.
  const kinds = await pg<{ kind: string; bytes: number; count: number }[]>`
    select case
      when type in ('doc', 'sheet') then 'docs'
      when mime_type like 'image/%' then 'images'
      when mime_type like 'video/%' then 'videos'
      when mime_type like 'audio/%' then 'audio'
      when mime_type like '%pdf%' then 'pdfs'
      when mime_type ~ '(spreadsheet|excel|csv|presentation|powerpoint|word|document|^text/)' then 'office'
      when mime_type ~ '(zip|compressed|tar|rar|7z)' then 'archives'
      else 'other' end as kind,
      coalesce(sum(size), 0)::float8 as bytes, count(*)::int as count
    from nodes where owner_id = ${user.id} and trashed_at is null and type in ('file', 'doc', 'sheet')
    group by 1`;
  return {
    used,
    files: r?.files ?? 0,
    inTrash: t?.inTrash ?? 0,
    storage: mainStorage.kind,
    quota: Number.isFinite(left) ? used + left : null,
    byKind: Object.fromEntries(kinds.map((k) => [k.kind, { bytes: k.bytes, count: k.count }])),
  };
}

/** Your files, biggest first (Storage page). */
export async function largestFiles(user: User, limit = 100) {
  return pg<Item[]>`
    select ${cols(user.id)} from nodes n join users u on u.id = n.owner_id
    where n.owner_id = ${user.id} and n.trashed_at is null and n.type = 'file'
    order by n.size desc, lower(n.name) limit ${limit}`;
}

// ---------- sharing ----------

export async function listShares(nodeId: string, user: User) {
  const { node } = await requireNode(nodeId, user);
  const people = await pg<{ userId: string; name: string; phone: string | null; role: string }[]>`
    select s.user_id as "userId", u.name, u.phone, s.role from shares s join users u on u.id = s.user_id
    where s.node_id = ${nodeId} order by u.name`;
  const [owner] = await pg<{ userId: string; name: string; phone: string | null; email: string | null }[]>`
    select id as "userId", name, phone, email from users where id = ${node.ownerId}`;
  return { owner, people };
}

export async function share(nodeId: string, userId: string, role: 'viewer' | 'editor', user: User) {
  const { node } = await requireCap(nodeId, user, 'share');
  if (userId === node.ownerId) throw badRequest('That person owns this already');
  await db
    .insert(shares)
    .values({ nodeId, userId, role })
    .onConflictDoUpdate({ target: [shares.nodeId, shares.userId], set: { role } });
}

export async function unshare(nodeId: string, userId: string, user: User) {
  // Whoever may share removes anyone; a person may also remove themselves.
  if (userId !== user.id) await requireCap(nodeId, user, 'share');
  await db.delete(shares).where(and(eq(shares.nodeId, nodeId), eq(shares.userId, userId)));
}

/**
 * Gives an item (and what the old owner owned inside it) to someone else. The old owner keeps
 * edit access. Only the owner (or an admin) can do this.
 */
export async function transferOwnership(nodeId: string, toUserId: string, user: User) {
  const { node } = await requireNode(nodeId, user);
  if (node.ownerId !== user.id && user.role !== 'admin') throw forbidden('Only the owner can give this away');
  if (toUserId === node.ownerId) throw badRequest('That person owns this already');
  const [to] = await pg<{ id: string; active: boolean }[]>`select id, active from users where id = ${toUserId}`;
  if (!to?.active) throw badRequest('Pick someone whose Drive access is on');
  const from = node.ownerId;
  await pg.begin(async (tx) => {
    await tx`update nodes set owner_id = ${toUserId}, updated_at = now()
      where owner_id = ${from} and id in (${subtree(nodeId)})`;
    await tx`delete from shares where node_id = ${nodeId} and user_id = ${toUserId}`;
    await tx`insert into shares (node_id, user_id, role) values (${nodeId}, ${from}, 'editor')
      on conflict (node_id, user_id) do update set role = 'editor'`;
  });
}

// ---------- vault folders ----------

/**
 * Makes an empty folder a vault. The browser made a random vault key, wrapped it with a key
 * derived from the passphrase (PBKDF2), and sends only the wrapped key and the salt.
 */
export async function makeVault(folderId: string, input: { salt: string; iterations: number; wrappedKey: string }, user: User) {
  const { node, caps } = await requireNode(folderId, user);
  if (node.type !== 'folder') throw badRequest('Only a folder can become a vault');
  if (node.ownerId !== user.id) throw forbidden('Only the owner can make this folder a vault');
  if (!caps.download) throw forbidden('Not allowed by policy: vaults need download access');
  if (node.vaultId) throw badRequest('This folder is a vault already');
  const [inside] = await pg<{ n: number }[]>`select count(*)::int as n from nodes where parent_id = ${folderId}`;
  if ((inside?.n ?? 0) > 0) throw badRequest('Only an empty folder (its trash included) can become a vault');
  await pg.begin(async (tx) => {
    await tx`insert into vaults (id, salt, iterations, wrapped_key, created_by) values (${folderId}, ${input.salt}, ${input.iterations}, ${input.wrappedKey}, ${user.id})`;
    await tx`update nodes set vault_id = ${folderId} where id = ${folderId}`;
  });
}

export async function vaultKeyInfo(nodeId: string, user: User) {
  const { node } = await requireNode(nodeId, user);
  if (!node.vaultId) throw badRequest('This is not in a vault');
  const [v] = await pg<{ id: string; salt: string; iterations: number; wrappedKey: string }[]>`
    select id, salt, iterations, wrapped_key as "wrappedKey" from vaults where id = ${node.vaultId}`;
  if (!v) throw notFound('Vault');
  return v;
}

/** A file's bytes, for the download / preview route. */
export async function fileFor(nodeId: string) {
  const [node] = await db
    .select()
    .from(nodes)
    .where(and(eq(nodes.id, nodeId), eq(nodes.type, 'file'), isNull(nodes.trashedAt)));
  if (node?.scanStatus === 'infected') throw new AppError(403, 'BLOCKED', 'The virus scanner blocked this file. It cannot be opened or downloaded; ask the owner to delete it.');
  if (!node?.storageKey) throw notFound('File');
  return { node, key: node.storageKey, store: await poolStorage(node.poolId) };
}
