import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Every response: { ok: true, data } or { ok: false, error: { code, message } }. */
export class AppError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const ok = <T>(c: Context, data: T, status: ContentfulStatusCode = 200) => c.json({ ok: true, data }, status);

export const fail = (c: Context, status: ContentfulStatusCode, code: string, message: string) =>
  c.json({ ok: false, error: { code, message } }, status);

export const notFound = (what = 'Item') => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const forbidden = (message = 'You do not have access to this') => new AppError(403, 'FORBIDDEN', message);
export const badRequest = (message: string) => new AppError(400, 'BAD_REQUEST', message);
