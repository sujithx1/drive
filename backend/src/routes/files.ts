import { Hono } from 'hono';
import { checkFileToken, zipFor } from '../auth/links';
import { db } from '../db';
import { users } from '../db/schema';
import { eq } from 'drizzle-orm';
import { zipStream } from '../services/zip';
import { fileFor, zipEntries } from '../services/drive';
import { AppError } from '../utils/response';

/**
 * GET /files/:id?t=<token>[&download=1] — the bytes of a file. No sign-in header: the token
 * from /drive/nodes/:id/link is the permission (valid 10 minutes).
 */
export const fileRoutes = new Hono();

// Types that could run script if shown inline on the API's own address are shown as text.
const UNSAFE_INLINE = /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|application\/javascript|text\/javascript)/i;

/** GET /files/zip/:token — the zip made by POST /drive/zip (access is checked again here). */
fileRoutes.get('/files/zip/:token', async (c) => {
  const z = zipFor(c.req.param('token'));
  if (!z) throw new AppError(403, 'LINK_EXPIRED', 'This download link has expired. Start the download again.');
  const [user] = await db.select().from(users).where(eq(users.id, z.userId));
  if (!user?.active) throw new AppError(403, 'LINK_EXPIRED', 'This download link has expired.');
  const entries = await zipEntries(z.ids, user);
  const name = `drive-${new Date().toISOString().slice(0, 10)}.zip`;
  return new Response(zipStream(entries), {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' },
  });
});

fileRoutes.get('/files/:id', async (c) => {
  const id = c.req.param('id');
  const mode = checkFileToken(id, c.req.query('t'));
  if (!mode) throw new AppError(403, 'LINK_EXPIRED', 'This link has expired. Open the file again.');
  const { node, key, store } = await fileFor(id);
  const download = c.req.query('download') === '1';
  if (download && mode !== 'd') throw new AppError(403, 'FORBIDDEN', 'Not allowed by policy: downloading this file is turned off for you');
  // Vault files are scrambled bytes: never shown by the browser as what they claim to be.
  let type = node.vaultId ? 'application/octet-stream' : node.mimeType || 'application/octet-stream';
  if (!download && UNSAFE_INLINE.test(type)) type = 'text/plain; charset=utf-8';
  // Range requests let a video jump to any point without loading what comes before.
  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('range') ?? '');
  let part: { start: number; end: number } | undefined;
  if (range && node.size > 0) {
    const start = range[1] ? Number(range[1]) : Math.max(0, node.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), node.size - 1) : node.size - 1;
    if (start > end || start >= node.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${node.size}` } });
    }
    part = { start, end };
  }
  const body = store.get(key, part);
  const ascii = node.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Content-Length': String(part ? part.end - part.start + 1 : node.size),
    'Accept-Ranges': 'bytes',
    ...(part ? { 'Content-Range': `bytes ${part.start}-${part.end}/${node.size}` } : {}),
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(node.name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=600',
  };
  // The browser's PDF viewer refuses to run in a sandboxed page, so PDFs go without it.
  if (type !== 'application/pdf') headers['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'";
  return new Response(body, { status: part ? 206 : 200, headers });
});
