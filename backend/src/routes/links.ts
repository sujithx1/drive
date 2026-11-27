import { Hono } from 'hono';
import { z } from 'zod';
import { fileToken } from '../auth/links';
import { audit } from '../services/audit';
import { createLink, listLinks, openLink, revokeLink } from '../services/external';
import { ok } from '../utils/response';
import { parseBody } from '../utils/validate';

/** External view links, for signed-in people (create, list, revoke). */
export const linkRoutes = new Hono();

const createBody = z.object({
  label: z.string().max(100).default(''),
  days: z.union([z.literal(1), z.literal(7), z.literal(14), z.literal(30)]),
  maxOpens: z.number().int().min(1).max(10000).nullable().default(null),
  emails: z.array(z.string().max(200)).max(50).default([]),
});
linkRoutes.post('/drive/nodes/:id/links', async (c) => {
  const b = await parseBody(c, createBody);
  const r = await createLink(c.req.param('id'), b, c.get('user'));
  await audit(c, 'link_create', c.req.param('id'), { linkId: r.link.id, days: b.days });
  return ok(c, r, 201);
});
linkRoutes.get('/drive/nodes/:id/links', async (c) => ok(c, await listLinks(c.req.param('id'), c.get('user'))));
linkRoutes.delete('/drive/links/:linkId', async (c) => {
  const l = await revokeLink(c.req.param('linkId'), c.get('user'));
  await audit(c, 'link_revoke', l.nodeId, { linkId: l.id });
  return ok(c, { revoked: true });
});

/** The visitor side: no sign-in. */
export const publicRoutes = new Hono();
publicRoutes.post('/public/links/:token', async (c) => {
  const { email } = await parseBody(c, z.object({ email: z.string().max(200).optional() }));
  const { link, node } = await openLink(c.req.param('token'), email);
  console.log(JSON.stringify({ audit: 'link_open', target: node.id, linkId: link.id, email: email ?? null }));
  const u = new URL(c.req.url);
  const base = `${u.origin}${u.pathname.replace(/\/public\/.*$/, '')}`;
  return ok(c, {
    name: node.name,
    mimeType: node.mimeType,
    size: node.size,
    label: link.label,
    expiresAt: link.expiresAt,
    url: `${base}/files/${node.id}?t=${fileToken(node.id, 'v')}`,
    code: `L-${link.id.slice(0, 6).toUpperCase()}`,
  });
});
