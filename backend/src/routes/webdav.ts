import { createHash } from 'node:crypto';
import { and, eq, isNull, or } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { normalizePhone } from '../auth/mds';
import { db, pg } from '../db';
import { appPasswords, users, type Node, type User } from '../db/schema';
import { audit } from '../services/audit';
import * as drive from '../services/drive';
import { poolStorage } from '../storage/pools';
import { AppError } from '../utils/response';

/**
 * Mapped drive (WebDAV) at /dav/: Drive as a network drive in Windows Explorer or the Mac Finder.
 *
 *   /dav/My drive/…          your own folders and files
 *   /dav/Shared with me/…    what others shared with you
 *
 * Sign in with your phone number and an app password (Profile & security). An admin turns the
 * mapped drive on per person. The same access rules apply: opening a file needs "download",
 * changing needs "edit". Vault files and web links do not appear here.
 */
export const webdav = new Hono();

const MY = 'My drive';
const SHARED = 'Shared with me';
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

type Where =
  | { kind: 'root' }
  | { kind: 'my' }
  | { kind: 'shared' }
  | { kind: 'node'; node: Node }
  | { kind: 'missing'; parent: Where; name: string };

const challenge = () =>
  new Response('Sign in with your phone number and an app password from Drive (Profile & security).', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Drive", charset="UTF-8"' },
  });

async function signedIn(c: Context): Promise<User | null> {
  const h = c.req.header('authorization');
  if (!h?.startsWith('Basic ')) return null;
  const raw = Buffer.from(h.slice(6), 'base64').toString('utf8');
  const cut = raw.indexOf(':');
  if (cut < 0) return null;
  const login = raw.slice(0, cut).trim();
  const password = raw.slice(cut + 1);
  const phone = normalizePhone(login);
  const [u] = await db
    .select()
    .from(users)
    .where(or(eq(users.phone, phone ?? '-'), eq(users.email, login.toLowerCase())));
  if (!u?.active || !u.webdavEnabled) return null;
  const [pw] = await db
    .select()
    .from(appPasswords)
    .where(and(eq(appPasswords.userId, u.id), eq(appPasswords.hash, sha(password)), isNull(appPasswords.revokedAt)));
  if (!pw) return null;
  if (!pw.lastUsedAt || Date.now() - pw.lastUsedAt.getTime() > 60_000) await db.update(appPasswords).set({ lastUsedAt: new Date() }).where(eq(appPasswords.id, pw.id));
  return u;
}

/** Items shown in a collection (no vault files, no web links, no trash). */
async function children(where: Where, user: User): Promise<Node[]> {
  const visible = pg`n.trashed_at is null and n.vault_id is null and n.type in ('folder', 'file')`;
  if (where.kind === 'my') return pg<Node[]>`select n.* from nodes n where n.parent_id is null and n.owner_id = ${user.id} and ${visible} order by lower(n.name)`.then(camel);
  if (where.kind === 'shared')
    return pg<Node[]>`select n.* from nodes n where n.owner_id <> ${user.id} and ${visible}
      and exists(select 1 from shares s where s.node_id = n.id and s.user_id = ${user.id}) order by lower(n.name)`.then(camel);
  if (where.kind === 'node' && where.node.type === 'folder') return pg<Node[]>`select n.* from nodes n where n.parent_id = ${where.node.id} and ${visible} order by lower(n.name)`.then(camel);
  return [];
}

/** postgres-js gives snake_case; the Node type is camelCase. */
const camel = (rows: Record<string, unknown>[]) =>
  rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase()), v]))) as Node[];

async function resolve(path: string, user: User): Promise<Where> {
  const parts = path
    .replace(/^\/dav\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));
  if (parts.length === 0) return { kind: 'root' };
  const [top, ...rest] = parts;
  let where: Where;
  if (top === MY) where = { kind: 'my' };
  else if (top === SHARED) where = { kind: 'shared' };
  else return { kind: 'missing', parent: { kind: 'root' }, name: top! };
  for (let i = 0; i < rest.length; i++) {
    const name = rest[i]!;
    const list: Node[] = await children(where, user);
    const found: Node | undefined = list.find((n) => n.name.toLowerCase() === name.toLowerCase());
    if (!found) return i === rest.length - 1 ? { kind: 'missing', parent: where, name } : { kind: 'missing', parent: { kind: 'root' }, name: '' };
    where = { kind: 'node', node: found };
  }
  return where;
}

const esc = (t: string) => t.replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch]!);
const hrefOf = (segments: string[], folder: boolean) => '/dav/' + segments.map(encodeURIComponent).join('/') + (folder && segments.length ? '/' : '');

function entry(href: string, name: string, folder: boolean, n?: Node) {
  const modified = new Date(n?.updatedAt ?? Date.now()).toUTCString();
  const created = new Date(n?.createdAt ?? Date.now()).toISOString();
  return `<d:response><d:href>${esc(href)}</d:href><d:propstat><d:prop>
<d:displayname>${esc(name)}</d:displayname>
<d:resourcetype>${folder ? '<d:collection/>' : ''}</d:resourcetype>
${folder ? '' : `<d:getcontentlength>${Number(n?.size ?? 0)}</d:getcontentlength><d:getcontenttype>${esc(n?.mimeType ?? 'application/octet-stream')}</d:getcontenttype><d:getetag>"${n?.id}-${n ? new Date(n.updatedAt).getTime() : 0}"</d:getetag>`}
<d:getlastmodified>${modified}</d:getlastmodified><d:creationdate>${created}</d:creationdate>
</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
}

const multistatus = (body: string) =>
  new Response(`<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:">${body}</d:multistatus>`, {
    status: 207,
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });

const isJunk = (name: string) => name.startsWith('._') || name === '.DS_Store' || name === 'desktop.ini' || name === 'Thumbs.db';
const segmentsOf = (path: string) =>
  path
    .replace(/^\/dav\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));

/** The folder id new items go into (null = top of My drive). */
const parentIdOf = (w: Where): string | null | undefined => (w.kind === 'my' ? null : w.kind === 'node' && w.node.type === 'folder' ? w.node.id : undefined);

const fail = (status: number, text: string) => new Response(text, { status });

webdav.on(['OPTIONS', 'PROPFIND', 'PROPPATCH', 'GET', 'HEAD', 'PUT', 'DELETE', 'MKCOL', 'MOVE', 'COPY', 'LOCK', 'UNLOCK'], ['/dav', '/dav/*'], async (c) => {
  const method = c.req.method;
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: { DAV: '1, 2', 'MS-Author-Via': 'DAV', Allow: 'OPTIONS, PROPFIND, PROPPATCH, GET, HEAD, PUT, DELETE, MKCOL, MOVE, LOCK, UNLOCK' },
    });
  }
  const user = await signedIn(c);
  if (!user) return challenge();
  const viewer = { ...user, personal: false, sessionId: '' };
  c.set('user', viewer);
  const path = new URL(c.req.url).pathname;
  const segs = segmentsOf(path);
  try {
    const where = await resolve(path, viewer);

    if (method === 'PROPFIND') {
      if (where.kind === 'missing') return fail(404, 'Not found');
      const depth = c.req.header('depth') === '0' ? 0 : 1;
      const folder = where.kind !== 'node' || where.node.type === 'folder';
      const self = where.kind === 'root' ? 'Drive' : where.kind === 'my' ? MY : where.kind === 'shared' ? SHARED : where.node.name;
      let body = entry(hrefOf(segs, folder), self, folder, where.kind === 'node' ? where.node : undefined);
      if (depth === 1 && folder) {
        if (where.kind === 'root') body += entry(hrefOf([MY], true), MY, true) + entry(hrefOf([SHARED], true), SHARED, true);
        else for (const n of await children(where, viewer)) body += entry(hrefOf([...segs, n.name], n.type === 'folder'), n.name, n.type === 'folder', n);
      }
      return multistatus(body);
    }

    if (method === 'PROPPATCH') {
      // Times and attributes the client wants to set are accepted and ignored.
      return multistatus(`<d:response><d:href>${esc(hrefOf(segs, false))}</d:href><d:propstat><d:prop/><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`);
    }

    if (method === 'LOCK') {
      const token = `opaquelocktoken:${crypto.randomUUID()}`;
      return new Response(
        `<?xml version="1.0" encoding="utf-8"?><d:prop xmlns:d="DAV:"><d:lockdiscovery><d:activelock><d:locktype><d:write/></d:locktype><d:lockscope><d:exclusive/></d:lockscope><d:depth>0</d:depth><d:timeout>Second-3600</d:timeout><d:locktoken><d:href>${token}</d:href></d:locktoken></d:activelock></d:lockdiscovery></d:prop>`,
        { status: 200, headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Lock-Token': `<${token}>` } },
      );
    }
    if (method === 'UNLOCK') return new Response(null, { status: 204 });

    if (method === 'GET' || method === 'HEAD') {
      if (where.kind !== 'node') return where.kind === 'missing' ? fail(404, 'Not found') : new Response('Drive mapped drive. Open this address in Explorer or Finder.', { status: 200 });
      if (where.node.type !== 'file') return fail(405, 'Folders cannot be downloaded');
      if (where.node.scanStatus === 'infected' || !where.node.storageKey) return fail(403, 'The virus scanner blocked this file');
      await drive.requireCap(where.node.id, viewer, 'download');
      if (method === 'GET') await audit(c, 'download', where.node.id, { via: 'mapped drive' });
      const store = await poolStorage(where.node.poolId);
      return new Response(method === 'HEAD' ? null : store.get(where.node.storageKey), {
        headers: { 'Content-Type': where.node.mimeType ?? 'application/octet-stream', 'Content-Length': String(where.node.size), 'Last-Modified': new Date(where.node.updatedAt).toUTCString() },
      });
    }

    if (method === 'PUT') {
      const name = segs[segs.length - 1] ?? '';
      if (isJunk(name)) return new Response(null, { status: 201 }); // Finder / Explorer helper files: not kept
      const body = c.req.raw.body ?? new Response('').body!;
      const type = (c.req.header('content-type') || 'application/octet-stream').split(';')[0]!.trim();
      if (where.kind === 'node') {
        await drive.replaceContent(where.node.id, { body, type }, viewer);
        await audit(c, 'upload', where.node.id, { via: 'mapped drive', replaced: true });
        return new Response(null, { status: 204 });
      }
      if (where.kind !== 'missing') return fail(405, 'Not a file');
      const parentId = parentIdOf(where.parent);
      if (parentId === undefined) return fail(409, 'You can only add files inside My drive or a folder');
      const node = await drive.uploadFile({ name: where.name, parentId, type, body }, viewer);
      await audit(c, 'upload', node.id, { via: 'mapped drive' });
      return new Response(null, { status: 201 });
    }

    if (method === 'MKCOL') {
      if (where.kind !== 'missing') return fail(405, 'Already exists');
      const parentId = parentIdOf(where.parent);
      if (parentId === undefined) return fail(409, 'You can only make folders inside My drive or a folder');
      const f = await drive.createFolder(where.name, parentId, viewer);
      await audit(c, 'folder_create', f.id, { via: 'mapped drive' });
      return new Response(null, { status: 201 });
    }

    if (method === 'DELETE') {
      if (where.kind !== 'node') return fail(404, 'Not found');
      await drive.trashNode(where.node.id, viewer);
      await audit(c, 'trash', where.node.id, { via: 'mapped drive' });
      return new Response(null, { status: 204 });
    }

    if (method === 'MOVE') {
      if (where.kind !== 'node') return fail(404, 'Not found');
      const dest = c.req.header('destination');
      if (!dest) return fail(400, 'Destination missing');
      const destPath = new URL(dest, c.req.url).pathname;
      const destSegs = segmentsOf(destPath);
      const target = await resolve(destPath, viewer);
      const newName = destSegs[destSegs.length - 1]!;
      if (target.kind === 'node' && target.node.id !== where.node.id) {
        if (c.req.header('overwrite') === 'F') return fail(412, 'Destination exists');
        await drive.trashNode(target.node.id, viewer);
      }
      const parentWhere = target.kind === 'missing' ? target.parent : await resolve('/dav/' + destSegs.slice(0, -1).map(encodeURIComponent).join('/'), viewer);
      const parentId = parentIdOf(parentWhere);
      if (parentId === undefined) return fail(409, 'Pick a folder');
      if (where.node.parentId !== parentId) {
        await drive.moveNode(where.node.id, parentId, viewer);
        await audit(c, 'move', where.node.id, { via: 'mapped drive' });
      }
      if (newName !== where.node.name) {
        await drive.renameNode(where.node.id, newName, viewer);
        await audit(c, 'rename', where.node.id, { via: 'mapped drive', name: newName });
      }
      return new Response(null, { status: 201 });
    }

    return fail(501, 'Copying inside the mapped drive is not available; copy the file to your computer and back.');
  } catch (err) {
    if (err instanceof AppError) return fail(err.status === 404 ? 404 : err.status === 413 ? 507 : 403, err.message);
    throw err;
  }
});
