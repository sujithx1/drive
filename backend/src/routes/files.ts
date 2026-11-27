import { Hono } from 'hono';
import { checkFileToken } from '../auth/links';
import { fileFor } from '../services/drive';
import { AppError } from '../utils/response';

/**
 * GET /files/:id?t=<token>[&download=1] — the bytes of a file. No sign-in header: the token
 * from /drive/nodes/:id/link is the permission (valid 10 minutes).
 */
export const fileRoutes = new Hono();

// Types that could run script if shown inline on the API's own address are shown as text.
const UNSAFE_INLINE = /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|application\/javascript|text\/javascript)/i;

fileRoutes.get('/files/:id', async (c) => {
  const id = c.req.param('id');
  if (!checkFileToken(id, c.req.query('t'))) throw new AppError(403, 'LINK_EXPIRED', 'This link has expired. Open the file again.');
  const { node, body } = await fileFor(id);
  const download = c.req.query('download') === '1';
  let type = node.mimeType || 'application/octet-stream';
  if (!download && UNSAFE_INLINE.test(type)) type = 'text/plain; charset=utf-8';
  const ascii = node.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Content-Length': String(node.size),
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(node.name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=600',
  };
  // The browser's PDF viewer refuses to run in a sandboxed page, so PDFs go without it.
  if (type !== 'application/pdf') headers['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'";
  return new Response(body, { headers });
});
