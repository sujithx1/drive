import type { Context } from 'hono';
import type { z } from 'zod';
import { badRequest } from './response';

export async function parseBody<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  const raw = await c.req.json().catch(() => ({}));
  const r = schema.safeParse(raw);
  if (!r.success) throw badRequest(r.error.issues[0]?.message ?? 'Bad request');
  return r.data;
}
