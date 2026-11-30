import { Hono } from 'hono';
import { z } from 'zod';
import { fileToken, zipToken } from '../auth/links';
import { env } from '../config/env';
import * as chunked from '../services/chunked';
import * as drive from '../services/drive';
import * as previews from '../services/previews';
import { AppError, badRequest, ok } from '../utils/response';
import { audit } from '../services/audit';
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
driveRoutes.get('/drive/largest', async (c) => ok(c, await drive.largestFiles(c.get('user'))));
/** A small content preview for grid cards (not recorded as opening the file). */
driveRoutes.get('/drive/nodes/:id/preview', async (c) => ok(c, await previews.preview(c.req.param('id'), c.get('user'))));

driveRoutes.get('/drive/nodes/:id', async (c) => {
  const d = await drive.itemDetails(c.req.param('id'), c.get('user'));
  return ok(c, { ...d, item: withThumbs(apiBaseOf(c.req.url), [d.item])[0] });
});

const folderBody = z.object({ name: z.string().min(1).max(200), parentId: z.string().uuid().nullish() });
driveRoutes.post('/drive/folders', async (c) => {
  const b = await parseBody(c, folderBody);
  const f = await drive.createFolder(b.name, b.parentId, c.get('user'));
  await audit(c, 'folder_create', f.id, { parentId: b.parentId ?? null });
  return ok(c, f, 201);
});

const linkBody = z.object({ name: z.string().max(200).default(''), url: z.string().min(4).max(2000), parentId: z.string().uuid().nullish() });
driveRoutes.post('/drive/links', async (c) => {
  const b = await parseBody(c, linkBody);
  const l = await drive.createLink(b.name, b.url, b.parentId, c.get('user'));
  await audit(c, 'link_save', l.id, { url: l.url });
  return ok(c, l, 201);
});

/** Opening a saved web link (files are recorded when their link is made). */
driveRoutes.post('/drive/nodes/:id/open', async (c) => {
  const { node } = await drive.requireNode(c.req.param('id'), c.get('user'));
  await drive.recordOpen(node.id, c.get('user'));
  await audit(c, 'view', node.id);
  return ok(c, { url: node.url });
});

// ---------- big files, in pieces ----------

const startBody = z.object({ name: z.string().min(1).max(255), size: z.number().int().min(0), type: z.string().max(200).default(''), parentId: z.string().uuid().nullish(), vault: z.boolean().optional() });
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
driveRoutes.post('/drive/uploads/:id/complete', async (c) => {
  const node = await chunked.completeChunked(c.req.param('id'), c.get('user'));
  await audit(c, 'upload', node.id, { size: node.size, pieces: true });
  return ok(c, node, 201);
});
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
  for (const id of ids) await audit(c, 'download', id, { zip: true, files: entries.length });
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
  const vaultEncrypted = c.req.header('x-vault-encrypted') === '1';
  const node = await drive.uploadFile({ name, parentId: c.req.query('parentId') || null, type, body, size: size || undefined, vaultEncrypted }, c.get('user'));
  await audit(c, 'upload', node.id, { size: node.size });
  return ok(c, node, 201);
});

const patchBody = z.object({
  name: z.string().min(1).max(200).optional(),
  parentId: z.string().uuid().nullable().optional(),
  color: z.enum(drive.FOLDER_COLORS).nullable().optional(),
});
driveRoutes.patch('/drive/nodes/:id', async (c) => {
  const b = await parseBody(c, patchBody);
  const id = c.req.param('id');
  const user = c.get('user');
  let node = null;
  if (b.parentId !== undefined) {
    node = await drive.moveNode(id, b.parentId, user);
    await audit(c, 'move', id, { to: b.parentId });
  }
  if (b.name !== undefined) {
    node = await drive.renameNode(id, b.name, user);
    await audit(c, 'rename', id, { name: node.name });
  }
  if (b.color !== undefined) {
    node = await drive.setColor(id, b.color, user);
    await audit(c, 'settings_change', id, { color: b.color });
  }
  if (!node) throw badRequest('Nothing to change');
  return ok(c, node);
});

driveRoutes.post('/drive/nodes/:id/trash', async (c) => {
  await drive.trashNode(c.req.param('id'), c.get('user'));
  await audit(c, 'trash', c.req.param('id'));
  return ok(c, { trashed: true });
});
driveRoutes.post('/drive/nodes/:id/restore', async (c) => {
  await drive.restoreNode(c.req.param('id'), c.get('user'));
  await audit(c, 'restore', c.req.param('id'));
  return ok(c, { restored: true });
});
driveRoutes.delete('/drive/nodes/:id', async (c) => {
  await audit(c, 'delete', c.req.param('id')); // written first: the name is gone afterwards
  await drive.deleteForever(c.req.param('id'), c.get('user'));
  return ok(c, { deleted: true });
});
driveRoutes.delete('/drive/trash', async (c) => {
  const deleted = await drive.emptyTrash(c.get('user'));
  await audit(c, 'delete', null, { emptyTrash: true, items: deleted });
  return ok(c, { deleted });
});

driveRoutes.put('/drive/nodes/:id/star', async (c) => {
  await drive.setStar(c.req.param('id'), true, c.get('user'));
  return ok(c, { starred: true });
});
driveRoutes.delete('/drive/nodes/:id/star', async (c) => {
  await drive.setStar(c.req.param('id'), false, c.get('user'));
  return ok(c, { starred: false });
});

/**
 * A short-lived URL to open (preview) a file, plus a download URL when downloading is allowed,
 * the abilities (print …) and the watermark to draw when the person may not download.
 */
driveRoutes.get('/drive/nodes/:id/link', async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const { node, caps, role } = await drive.requireNode(id, user);
  if (node.type !== 'file') throw badRequest('Only files can be opened this way');
  if (node.scanStatus === 'infected') throw new AppError(403, 'BLOCKED', 'The virus scanner blocked this file. It cannot be opened or downloaded; ask the owner to delete it.');
  await drive.recordOpen(id, user);
  const purpose = c.req.query('purpose') === 'download' && caps.download ? 'download' : 'view';
  await audit(c, purpose, id);
  const base = `${apiBaseOf(c.req.url)}/files/${id}`;
  const watermark = !node.vaultId && (!caps.download || user.personal)
    ? { name: user.name, contact: user.phone ?? user.email ?? '', code: `${id.slice(0, 4)}-${user.id.slice(0, 4)}`.toUpperCase() }
    : null;
  return ok(c, {
    url: `${base}?t=${fileToken(id, caps.download ? 'd' : 'v')}`,
    downloadUrl: caps.download ? `${base}?t=${fileToken(id, 'd')}&download=1` : null,
    caps,
    role: drive.roleName(role),
    personal: user.personal,
    watermark,
  });
});

/** New contents for a file ("Replace with a new version", vault files encrypted in the browser). */
driveRoutes.put('/drive/nodes/:id/content', async (c) => {
  const body = c.req.raw.body;
  if (!body) throw badRequest('The file is empty');
  const type = (c.req.header('content-type') || '').split(';')[0]!.trim() || undefined;
  const node = await drive.replaceContent(c.req.param('id'), { body, type, size: Number(c.req.header('content-length') ?? 0) || undefined, vaultEncrypted: c.req.header('x-vault-encrypted') === '1' }, c.get('user'));
  await audit(c, 'upload', node.id, { replaced: true, size: node.size });
  return ok(c, node);
});

const vaultBody = z.object({ salt: z.string().min(16).max(200), iterations: z.number().int().min(100_000).max(5_000_000), wrappedKey: z.string().min(40).max(500) });
driveRoutes.post('/drive/nodes/:id/vault', async (c) => {
  const b = await parseBody(c, vaultBody);
  await drive.makeVault(c.req.param('id'), b, c.get('user'));
  await audit(c, 'settings_change', c.req.param('id'), { vaultCreated: true });
  return ok(c, { vault: true }, 201);
});
driveRoutes.get('/drive/nodes/:id/vault', async (c) => ok(c, await drive.vaultKeyInfo(c.req.param('id'), c.get('user'))));

/** Gives an item to someone else (the old owner keeps edit access). */
driveRoutes.put('/drive/nodes/:id/owner', async (c) => {
  const { userId } = await parseBody(c, z.object({ userId: z.string().uuid() }));
  await drive.transferOwnership(c.req.param('id'), userId, c.get('user'));
  await audit(c, 'transfer', c.req.param('id'), { to: userId });
  return ok(c, { transferred: true });
});

/** A print the policy blocked (Ctrl P, the browser menu). Kept for the audit log. */
driveRoutes.post('/drive/nodes/:id/print-blocked', async (c) => {
  await drive.requireNode(c.req.param('id'), c.get('user'));
  await audit(c, 'print_blocked', c.req.param('id'));
  return ok(c, { recorded: true });
});

/** A print that was allowed. */
driveRoutes.post('/drive/nodes/:id/printed', async (c) => {
  await drive.requireCap(c.req.param('id'), c.get('user'), 'print');
  await audit(c, 'print', c.req.param('id'));
  return ok(c, { recorded: true });
});

driveRoutes.get('/drive/nodes/:id/shares', async (c) => ok(c, await drive.listShares(c.req.param('id'), c.get('user'))));

const shareBody = z.object({ userId: z.string().uuid(), role: z.enum(['viewer', 'editor']) });
driveRoutes.post('/drive/nodes/:id/shares', async (c) => {
  const b = await parseBody(c, shareBody);
  await drive.share(c.req.param('id'), b.userId, b.role, c.get('user'));
  await audit(c, 'share', c.req.param('id'), { with: b.userId, role: b.role });
  return ok(c, await drive.listShares(c.req.param('id'), c.get('user')));
});
driveRoutes.delete('/drive/nodes/:id/shares/:userId', async (c) => {
  await drive.unshare(c.req.param('id'), c.req.param('userId'), c.get('user'));
  await audit(c, 'unshare', c.req.param('id'), { with: c.req.param('userId') });
  return ok(c, { removed: true });
});
