import { and, eq, sql } from 'drizzle-orm';
import { db, pg } from '../db';
import { contentVersions, contents, nodes, type User } from '../db/schema';
import { AppError, badRequest, notFound } from '../utils/response';
import { ROLE, cleanName, freeName, itemDetails, recordOpen, requireNode, targetFolder } from './drive';

/**
 * Documents and spreadsheets. Their contents are JSON from the editor (TipTap for documents,
 * Univer for spreadsheets), kept in the database. Saving needs the version the editor started
 * from: if someone saved in between, the save is refused and the editor offers to reload.
 */
export type Kind = 'doc' | 'sheet';
const MAX_BYTES = 20 * 1024 * 1024;
const EMPTY_DOC = { type: 'doc', content: [{ type: 'paragraph' }] };

export async function createContent(kind: Kind, name: string, parentId: string | null | undefined, user: User, data?: unknown) {
  const parent = await targetFolder(parentId, user, 'doc');
  const body = data ?? (kind === 'doc' ? EMPTY_DOC : {});
  const size = Buffer.byteLength(JSON.stringify(body));
  if (size > MAX_BYTES) throw badRequest('This is too large for one spreadsheet or document (20 MB)');
  const fallback = kind === 'doc' ? 'Untitled document' : 'Untitled spreadsheet';
  const finalName = await freeName(cleanName(name || fallback), parent, user.id);
  return db.transaction(async (tx) => {
    const [n] = await tx.insert(nodes).values({ ownerId: user.id, parentId: parent, type: kind, name: finalName, size }).returning();
    await tx.insert(contents).values({ nodeId: n!.id, data: body, updatedBy: user.id });
    return n!;
  });
}

async function kindNode(id: string, user: User, min: number = ROLE.viewer) {
  const r = await requireNode(id, user, min);
  if (r.node.type !== 'doc' && r.node.type !== 'sheet') throw badRequest('This is not a document or spreadsheet');
  return r;
}

export async function readContent(id: string, user: User) {
  await kindNode(id, user);
  const [row] = await pg<{ data: unknown; version: number; updatedAt: string; updatedByName: string | null }[]>`
    select c.data, c.version, c.updated_at as "updatedAt", u.name as "updatedByName"
    from contents c left join users u on u.id = c.updated_by where c.node_id = ${id}`;
  if (!row) throw notFound('Contents');
  await recordOpen(id, user);
  const details = await itemDetails(id, user);
  return { ...details, data: row.data, version: row.version, savedAt: row.updatedAt, savedBy: row.updatedByName };
}

export async function saveContent(id: string, data: unknown, baseVersion: number, user: User) {
  const { node } = await kindNode(id, user, ROLE.editor);
  if (node.trashedAt) throw badRequest('This is in the trash');
  const size = Buffer.byteLength(JSON.stringify(data));
  if (size > MAX_BYTES) throw badRequest('This is too large to save (20 MB)');
  const [row] = await db
    .update(contents)
    .set({ data: data as object, version: sql`${contents.version} + 1`, updatedBy: user.id, updatedAt: new Date() })
    .where(and(eq(contents.nodeId, id), eq(contents.version, baseVersion)))
    .returning({ version: contents.version, updatedAt: contents.updatedAt });
  if (!row) {
    const [cur] = await pg<{ version: number; name: string | null }[]>`
      select c.version, u.name from contents c left join users u on u.id = c.updated_by where c.node_id = ${id}`;
    throw new AppError(409, 'CONFLICT', `${cur?.name ?? 'Someone else'} changed this in the meantime. Reload to get their changes.`);
  }
  await db.update(nodes).set({ updatedAt: new Date(), size }).where(eq(nodes.id, id));
  return { version: row.version, savedAt: row.updatedAt };
}

export async function listVersions(id: string, user: User) {
  await kindNode(id, user);
  return pg`select v.id, v.name, v.created_at as "createdAt", u.name as "createdByName"
    from content_versions v left join users u on u.id = v.created_by where v.node_id = ${id} order by v.created_at desc limit 100`;
}

export async function saveVersion(id: string, name: string | undefined, user: User) {
  await kindNode(id, user, ROLE.editor);
  const [cur] = await db.select().from(contents).where(eq(contents.nodeId, id));
  if (!cur) throw notFound('Contents');
  const label = name?.trim() || `Version ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  const [v] = await db.insert(contentVersions).values({ nodeId: id, name: label.slice(0, 100), data: cur.data, createdBy: user.id }).returning({ id: contentVersions.id, name: contentVersions.name });
  return v!;
}

/** Brings a saved version back. What was there is kept as a version first, so nothing is lost. */
export async function restoreVersion(id: string, versionId: string, user: User) {
  await kindNode(id, user, ROLE.editor);
  const [v] = await db.select().from(contentVersions).where(and(eq(contentVersions.id, versionId), eq(contentVersions.nodeId, id)));
  if (!v) throw notFound('Version');
  await saveVersion(id, `Before restoring “${v.name}”`, user);
  const [row] = await db
    .update(contents)
    .set({ data: v.data as object, version: sql`${contents.version} + 1`, updatedBy: user.id, updatedAt: new Date() })
    .where(eq(contents.nodeId, id))
    .returning({ version: contents.version });
  await db.update(nodes).set({ updatedAt: new Date() }).where(eq(nodes.id, id));
  return { version: row!.version, name: v.name };
}

export async function versionData(id: string, versionId: string, user: User) {
  await kindNode(id, user);
  const [v] = await db.select().from(contentVersions).where(and(eq(contentVersions.id, versionId), eq(contentVersions.nodeId, id)));
  if (!v) throw notFound('Version');
  return { id: v.id, name: v.name, data: v.data };
}

// ---------- who else is here ----------

/** People with a document or spreadsheet open (in memory; each editor checks in every 20 s). */
const here = new Map<string, Map<string, { name: string; at: number; editing: boolean }>>();

export async function checkIn(id: string, editing: boolean, user: User) {
  await kindNode(id, user);
  const now = Date.now();
  const m = here.get(id) ?? new Map();
  m.set(user.id, { name: user.name, at: now, editing });
  here.set(id, m);
  for (const [uid, p] of m) if (now - p.at > 45_000) m.delete(uid);
  return [...m.entries()].filter(([uid]) => uid !== user.id).map(([userId, p]) => ({ userId, name: p.name, editing: p.editing }));
}

export async function checkOut(id: string, user: User) {
  here.get(id)?.delete(user.id);
}
