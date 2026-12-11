import type { Context } from 'hono';
import { env } from '../config/env';

/**
 * The API's address as the browser sees it, ending in /api/v1. File, thumbnail and share links
 * are built from it, so they must point back through the same proxy the request came in by.
 *
 * - PUBLIC_API_URL set → always that (e.g. https://dev-api.mgdh.in/drive).
 * - Else from the proxy's headers: X-Forwarded-Proto (https), X-Forwarded-Host or Host, and
 *   X-Forwarded-Prefix (the path the proxy removes, e.g. /drive).
 * - No proxy → the address the request was sent to.
 */
export function apiBase(c: Context): string {
  if (env.PUBLIC_API_URL) {
    const fixed = env.PUBLIC_API_URL.replace(/\/+$/, '');
    return fixed.endsWith('/api/v1') ? fixed : `${fixed}/api/v1`;
  }
  const url = new URL(c.req.url);
  const first = (h: string | undefined) => h?.split(',')[0]?.trim() || undefined;
  const proto = first(c.req.header('x-forwarded-proto')) ?? url.protocol.replace(':', '');
  const host = first(c.req.header('x-forwarded-host')) ?? c.req.header('host') ?? url.host;
  const prefix = (first(c.req.header('x-forwarded-prefix')) ?? '').replace(/\/+$/, '');
  const apiPath = /^(.*?\/api\/v1)(\/|$)/.exec(url.pathname)?.[1] ?? '/api/v1';
  return `${proto}://${host}${prefix}${apiPath}`;
}
