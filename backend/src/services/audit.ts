import type { Context } from 'hono';

/**
 * Activity record. Batch 4 stores these in the audit_log table; for now they go to the log.
 */
export async function audit(c: Context, action: string, targetId?: string | null, details?: Record<string, unknown>) {
  const user = c.get('user');
  console.log(JSON.stringify({ audit: action, actor: user?.id, target: targetId ?? null, ...details }));
}
