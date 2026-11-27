import { Hono } from 'hono';
import { z } from 'zod';
import { audit } from '../services/audit';
import * as c2 from '../services/contents';
import { ok } from '../utils/response';
import { parseBody } from '../utils/validate';

/** Documents and spreadsheets. */
export const contentRoutes = new Hono();

const createBody = z.object({ name: z.string().max(200).default(''), parentId: z.string().uuid().nullish(), data: z.unknown().optional() });
for (const kind of ['doc', 'sheet'] as const) {
  contentRoutes.post(`/drive/${kind}s`, async (c) => {
    const b = await parseBody(c, createBody);
    const node = await c2.createContent(kind, b.name, b.parentId, c.get('user'), b.data);
    await audit(c, 'doc_create', node.id, { kind, imported: b.data !== undefined });
    return ok(c, node, 201);
  });
}

contentRoutes.get('/drive/contents/:id', async (c) => {
  const r = await c2.readContent(c.req.param('id'), c.get('user'));
  await audit(c, 'view', c.req.param('id'));
  return ok(c, r);
});

const saveBody = z.object({ data: z.unknown(), baseVersion: z.number().int().min(1) });
contentRoutes.put('/drive/contents/:id', async (c) => {
  const b = await parseBody(c, saveBody);
  return ok(c, await c2.saveContent(c.req.param('id'), b.data, b.baseVersion, c.get('user')));
});

contentRoutes.get('/drive/contents/:id/versions', async (c) => ok(c, await c2.listVersions(c.req.param('id'), c.get('user'))));
contentRoutes.post('/drive/contents/:id/versions', async (c) => {
  const { name } = await parseBody(c, z.object({ name: z.string().max(100).optional() }));
  const v = await c2.saveVersion(c.req.param('id'), name, c.get('user'));
  await audit(c, 'version_save', c.req.param('id'), { version: v.name });
  return ok(c, v, 201);
});
contentRoutes.get('/drive/contents/:id/versions/:vid', async (c) => ok(c, await c2.versionData(c.req.param('id'), c.req.param('vid'), c.get('user'))));
contentRoutes.post('/drive/contents/:id/versions/:vid/restore', async (c) => {
  const r = await c2.restoreVersion(c.req.param('id'), c.req.param('vid'), c.get('user'));
  await audit(c, 'version_restore', c.req.param('id'), { version: r.name });
  return ok(c, r);
});

contentRoutes.post('/drive/contents/:id/presence', async (c) => {
  const { editing } = await parseBody(c, z.object({ editing: z.boolean().default(false) }));
  return ok(c, await c2.checkIn(c.req.param('id'), editing, c.get('user')));
});
contentRoutes.delete('/drive/contents/:id/presence', async (c) => {
  await c2.checkOut(c.req.param('id'), c.get('user'));
  return ok(c, { left: true });
});
