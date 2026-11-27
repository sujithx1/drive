import type { Context } from 'hono';
import { and, desc, eq, gte, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import { db, pg } from '../db';
import { auditLog } from '../db/schema';
import { emitFromAudit } from './integrations';

/**
 * The activity record. Every view, download, print (and blocked print), share, change,
 * sign-in and denied attempt is written here. It never stops the request: a failed write
 * is logged and the work goes on.
 */
export async function audit(c: Context | null, action: string, targetId?: string | null, details?: Record<string, unknown>, actor?: { id: string; name: string } | null) {
  try {
    const user = actor ?? (c?.get('user') as { id: string; name: string } | undefined) ?? null;
    let targetName: string | null = null;
    if (targetId && /^[0-9a-f-]{36}$/i.test(targetId)) {
      const [n] = await pg<{ name: string }[]>`select name from nodes where id = ${targetId}`;
      targetName = n?.name ?? null;
      if (!targetName) {
        const [u] = await pg<{ name: string }[]>`select name from users where id = ${targetId}`;
        targetName = u?.name ?? null;
      }
    }
    const ip = c ? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || null : null;
    await db.insert(auditLog).values({
      actorId: user?.id ?? null,
      actorName: user?.name ?? null,
      action,
      targetId: targetId && /^[0-9a-f-]{36}$/i.test(targetId) ? targetId : null,
      targetName,
      details: details ?? null,
      ip,
    });
    void emitFromAudit(action, { action, targetId: targetId ?? null, targetName, actor: user ? { id: user.id, name: user.name } : null, ...(details ?? {}) }).catch(() => {});
  } catch (err) {
    console.error('audit write failed', action, err);
  }
}

export const AUDIT_GROUPS: Record<string, string[]> = {
  Views: ['view'],
  Downloads: ['download'],
  Prints: ['print'],
  'Blocked prints': ['print_blocked'],
  Denied: ['denied'],
  Shares: ['share', 'unshare', 'link_create', 'link_revoke', 'transfer'],
  Changes: ['upload', 'folder_create', 'link_save', 'doc_create', 'version_save', 'version_restore', 'rename', 'move', 'trash', 'restore', 'delete'],
  'Policy changes': ['policy_change', 'settings_change'],
  'External link opens': ['link_open'],
  'Sign-ins': ['sign_in', 'sign_out', 'session_revoke'],
  'Admin actions': ['user_add', 'user_change', 'user_remove', 'admin_verify', 'admin_delete', 'admin_purge'],
  'Virus scanner': ['scan_blocked'],
};

export interface AuditQuery {
  group?: string;
  actorId?: string;
  targetId?: string;
  from?: string;
  to?: string;
  q?: string;
  limit?: number;
  before?: string;
}

export async function queryAudit(f: AuditQuery) {
  const where: SQL[] = [];
  if (f.group && AUDIT_GROUPS[f.group]) where.push(sql`${auditLog.action} in ${sql.raw(`(${AUDIT_GROUPS[f.group]!.map((a) => `'${a}'`).join(',')})`)}`);
  if (f.actorId) where.push(eq(auditLog.actorId, f.actorId));
  if (f.targetId) where.push(eq(auditLog.targetId, f.targetId));
  if (f.from) where.push(gte(auditLog.at, new Date(f.from)));
  if (f.to) where.push(lte(auditLog.at, new Date(new Date(f.to).getTime() + 86400_000 - 1)));
  if (f.before) where.push(sql`${auditLog.at} < ${new Date(f.before)}`);
  if (f.q) {
    const t = `%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    where.push(or(ilike(auditLog.actorName, t), ilike(auditLog.action, t), ilike(auditLog.targetName, t))!);
  }
  return db
    .select()
    .from(auditLog)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(auditLog.at))
    .limit(Math.min(f.limit ?? 100, 5000));
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
  // Cells starting with = + - @ would run as formulas in Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function auditCsv(rows: Awaited<ReturnType<typeof queryAudit>>) {
  const head = ['Time', 'Who', 'Action', 'Item or person', 'Item id', 'Details', 'IP'];
  const lines = rows.map((r) => [r.at.toISOString(), r.actorName, r.action, r.targetName, r.targetId, r.details, r.ip].map(csvCell).join(','));
  return [head.join(','), ...lines].join('\n');
}
