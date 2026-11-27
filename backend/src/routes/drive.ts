import { Hono } from 'hono';
import { z } from 'zod';
import { fileToken } from '../auth/links';
import { env } from '../config/env';
import * as drive from '../services/drive';
import { badRequest, ok } from '../utils/response';
import { parseBody } from '../utils/validate';

export const driveRoutes = new Hono();

const views = ['my', 'shared', 'recent', 'starred', 'trash'] as const;

/** A list: one of the views, or the inside of a folder (?folder=<id>). */
driveRoutes.get('/drive/list', async (c) => {
  const folder = c.req.query('folder');
  if (folder) return ok(c, await drive.listFolder(folder, c.get('user')));
  const view = (c.req.query('view') ?? 'my') as drive.View;
  if (!views.includes(view)) throw badRequest('Unknown view');
  return ok(c, { folder: null, root: view, path: [], items: await drive.listView(view, c.get('user')) });
});

driveRoutes.get('/drive/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  return ok(c, q.length < 2 ? [] : await drive.search(q, c.get('user')));
});

driveRoutes.get('/drive/usage', async (c) => ok(c, await drive.usage(c.get('user'))));

driveRoutes.get('/drive/nodes/:id', async (c) => ok(c, await drive.itemDetails(c.req.param('id'), c.get('user'))));

const folderBody = z.object({ name: z.string().min(1).max(200), parentId: z.string().uuid().nullish() });
driveRoutes.post('/drive/folders', async (c) => {
  const b = await parseBody(c, folderBody);
  return ok(c, await drive.createFolder(b.name, b.parentId, c.get('user')), 201);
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
  if (node.type !== 'file') throw badRequest('Folders cannot be downloaded');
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
