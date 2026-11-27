import { Hono } from 'hono';
import { z } from 'zod';
import { fileToken, zipToken } from '../auth/links';
import { env } from '../config/env';
import * as chunked from '../services/chunked';
import * as drive from '../services/drive';
import { badRequest, ok } from '../utils/response';
import { parseBody } from '../utils/validate';

export const driveRoutes = new Hono();

const views = ['my', 'shared', 'recent', 'starred', 'trash'] as const;

/** Images in a list get a short-lived URL, so the grid can show thumbnails without extra calls. */
const IMAGE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/;
function withThumbs<T extends { id: string; type: string; mimeType: string | null }>(apiBase: string, items: T[]) {
  return items.map((i) => (i.type === 'file' && IMAGE.test(i.mimeType ?? '') ? { ...i, previewUrl: `${apiBase}/files/${i.id}?t=${fileToken(i.id)}` } : i));
}
const apiBaseOf = (url: string) => {
  const u = new URL(url);
  return `${u.origin}${u.pathname.replace(/\/drive\/.*$/, '')}`;
};

/** A list: one of the views, or the inside of a folder (?folder=<id>). */
driveRoutes.get('/drive/list', async (c) => {
  const folder = c.req.query('folder');
  const base = apiBaseOf(c.req.url);
  if (folder) {
    const r = await drive.listFolder(folder, c.get('user'));
    return ok(c, { ...r, items: withThumbs(base, r.items) });
  }
  const view = (c.req.query('view') ?? 'my') as drive.View;
  if (!views.includes(view)) throw badRequest('Unknown view');
  return ok(c, { folder: null, root: view, path: [], items: withThumbs(base, await drive.listView(view, c.get('user'))) });
});

driveRoutes.get('/drive/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  return ok(c, q.length < 2 ? [] : withThumbs(apiBaseOf(c.req.url), await drive.search(q, c.get('user'))));
});

driveRoutes.get('/drive/usage', async (c) => ok(c, await drive.usage(c.get('user'))));

driveRoutes.get('/drive/nodes/:id', async (c) => {
  const d = await drive.itemDetails(c.req.param('id'), c.get('user'));
  return ok(c, { ...d, item: withThumbs(apiBaseOf(c.req.url), [d.item])[0] });
});

const folderBody = z.object({ name: z.string().min(1).max(200), parentId: z.string().uuid().nullish() });
driveRoutes.post('/drive/folders', async (c) => {
  const b = await parseBody(c, folderBody);
  return ok(c, await drive.createFolder(b.name, b.parentId, c.get('user')), 201);
});

const linkBody = z.object({ name: z.string().max(200).default(''), url: z.string().min(4).max(2000), parentId: z.string().uuid().nullish() });
driveRoutes.post('/drive/links', async (c) => {
  const b = await parseBody(c, linkBody);
  return ok(c, await drive.createLink(b.name, b.url, b.parentId, c.get('user')), 201);
});

/** Opening a saved web link (files are recorded when their link is made). */
driveRoutes.post('/drive/nodes/:id/open', async (c) => {
  const { node } = await drive.requireNode(c.req.param('id'), c.get('user'));
  await drive.recordOpen(node.id, c.get('user'));
  return ok(c, { url: node.url });
});

// ---------- big files, in pieces ----------

const startBody = z.object({ name: z.string().min(1).max(255), size: z.number().int().min(0), type: z.string().max(200).default(''), parentId: z.string().uuid().nullish() });
driveRoutes.post('/drive/uploads', async (c) => {
  const b = await parseBody(c, startBody);
  return ok(c, await chunked.startChunked({ ...b, parentId: b.parentId ?? null }, c.get('user')), 201);
});
driveRoutes.get('/drive/uploads/:id', async (c) => ok(c, await chunked.chunkStatus(c.req.param('id'), c.get('user'))));
driveRoutes.put('/drive/uploads/:id/chunks/:n', async (c) => {
  const body = c.req.raw.body;
  if (!body) throw badRequest('The piece is empty');
  return ok(c, await chunked.putChunk(c.req.param('id'), Number(c.req.param('n')), body, c.get('user')));
});
driveRoutes.post('/drive/uploads/:id/complete', async (c) => ok(c, await chunked.completeChunked(c.req.param('id'), c.get('user')), 201));
driveRoutes.delete('/drive/uploads/:id', async (c) => {
  await chunked.cancelChunked(c.req.param('id'), c.get('user'));
  return ok(c, { cancelled: true });
});

/** A zip of the chosen files and folders: returns a short-lived download URL. */
const zipBody = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });
driveRoutes.post('/drive/zip', async (c) => {
  const { ids } = await parseBody(c, zipBody);
  const entries = await drive.zipEntries(ids, c.get('user'));
  if (!entries.length) throw badRequest('There are no files in what you chose');
  return ok(c, { url: `${apiBaseOf(c.req.url)}/files/zip/${zipToken(ids, c.get('user').id)}`, files: entries.length });
});

/**
 * One file per request, the raw bytes as the body (streams to storage; no form parsing).
 * Name in the X-File-Name header (URI-encoded), folder in ?parentId=.
 */
driveRoutes.put('/drive/upload', async (c) => {
  const rawName = c.req.header('x-file-name');
  if (!rawName) throw badRequest('X-File-Name header is missing');
  const size = Number(c.req.header('content-length') ?? 0);
  if (size > env.MAX_UPLOAD_MB * 1024 * 1024) throw badRequest(`Files larger than ${env.MAX_UPLOAD_MB} MB cannot be uploaded`);
  const body = c.req.raw.body;
  if (!body) throw badRequest('The file is empty');
  let name: string;
  try {
    name = decodeURIComponent(rawName);
  } catch {
    throw badRequest('Bad file name');
  }
  const type = (c.req.header('content-type') || 'application/octet-stream').split(';')[0]!.trim();
  const node = await drive.uploadFile({ name, parentId: c.req.query('parentId') || null, type, body }, c.get('user'));
  return ok(c, node, 201);
});

const patchBody = z.object({ name: z.string().min(1).max(200).optional(), parentId: z.string().uuid().nullable().optional() });
driveRoutes.patch('/drive/nodes/:id', async (c) => {
  const b = await parseBody(c, patchBody);
  const id = c.req.param('id');
  const user = c.get('user');
  let node = null;
  if (b.parentId !== undefined) node = await drive.moveNode(id, b.parentId, user);
  if (b.name !== undefined) node = await drive.renameNode(id, b.name, user);
  if (!node) throw badRequest('Nothing to change');
  return ok(c, node);
});

driveRoutes.post('/drive/nodes/:id/trash', async (c) => {
  await drive.trashNode(c.req.param('id'), c.get('user'));
  return ok(c, { trashed: true });
});
driveRoutes.post('/drive/nodes/:id/restore', async (c) => {
  await drive.restoreNode(c.req.param('id'), c.get('user'));
  return ok(c, { restored: true });
});
driveRoutes.delete('/drive/nodes/:id', async (c) => {
  await drive.deleteForever(c.req.param('id'), c.get('user'));
  return ok(c, { deleted: true });
});
driveRoutes.delete('/drive/trash', async (c) => ok(c, { deleted: await drive.emptyTrash(c.get('user')) }));

driveRoutes.put('/drive/nodes/:id/star', async (c) => {
  await drive.setStar(c.req.param('id'), true, c.get('user'));
  return ok(c, { starred: true });
});
driveRoutes.delete('/drive/nodes/:id/star', async (c) => {
  await drive.setStar(c.req.param('id'), false, c.get('user'));
  return ok(c, { starred: false });
});

/** A short-lived URL to open (preview) or download a file. */
driveRoutes.get('/drive/nodes/:id/link', async (c) => {
  const id = c.req.param('id');
  const { node } = await drive.requireNode(id, c.get('user'));
  if (node.type !== 'file') throw badRequest('Only files can be opened this way');
  await drive.recordOpen(id, c.get('user'));
  const base = new URL(c.req.url);
  const url = `${base.origin}${base.pathname.replace(/\/drive\/nodes\/.+$/, '')}/files/${id}?t=${fileToken(id)}`;
  return ok(c, { url, downloadUrl: `${url}&download=1` });
});

driveRoutes.get('/drive/nodes/:id/shares', async (c) => ok(c, await drive.listShares(c.req.param('id'), c.get('user'))));

const shareBody = z.object({ userId: z.string().uuid(), role: z.enum(['viewer', 'editor']) });
driveRoutes.post('/drive/nodes/:id/shares', async (c) => {
  const b = await parseBody(c, shareBody);
  await drive.share(c.req.param('id'), b.userId, b.role, c.get('user'));
  return ok(c, await drive.listShares(c.req.param('id'), c.get('user')));
});
driveRoutes.delete('/drive/nodes/:id/shares/:userId', async (c) => {
  await drive.unshare(c.req.param('id'), c.req.param('userId'), c.get('user'));
  return ok(c, { removed: true });
});
