import { env } from '../config/env';

/**
 * MDS auth (central SSO) client — same flow as hrms-v2.
 * MDS answers "who is this?"; Drive decides what they may do (users table).
 *
 *   GET  /login?client_id&redirect_uri&state      → OTP page, then redirect_uri?app_session_id
 *   POST /validate-session/server {app_session_id} → { user: { id, name, phone, status, user_type } }
 *   POST /logout {app_session_id}                  → ends the session in every MDS app
 */

export interface MdsUser {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: string;
  userType: string | null;
}

export type ValidateResult = { kind: 'ok'; user: MdsUser } | { kind: 'rejected'; message: string };

/** MDS can't be reached or answered 5xx. */
export class MdsUnreachableError extends Error {}

const base = () => env.MDS_AUTH_URL.replace(/\/+$/, '');

/** +91 / leading 0 → a 10-digit Indian mobile. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d.length ? d : null;
}

export const mdsLoginPage = () => `${base()}/login`;

async function post(path: string, body: unknown): Promise<Response> {
  try {
    return await fetch(`${base()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new MdsUnreachableError(`MDS auth is not reachable: ${(err as Error).message}`);
  }
}

export async function validateMdsSession(appSessionId: string): Promise<ValidateResult> {
  const res = await post('/validate-session/server', { app_session_id: appSessionId });
  if (res.status >= 500) throw new MdsUnreachableError(`MDS auth answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as { user?: Record<string, unknown>; message?: string } | null;
  if (!res.ok) return { kind: 'rejected', message: body?.message ?? `Session not valid (${res.status})` };
  const u = body?.user;
  if (!u || typeof u.id !== 'string') return { kind: 'rejected', message: 'MDS returned no user' };
  return {
    kind: 'ok',
    user: {
      id: u.id,
      name: String(u.name ?? '').trim(),
      phone: normalizePhone(typeof u.phone === 'string' ? u.phone : null),
      email: typeof u.email === 'string' && u.email.includes('@') ? u.email.trim().toLowerCase() : null,
      status: String(u.status ?? 'active'),
      userType: typeof u.user_type === 'string' ? u.user_type : null,
    },
  };
}

/** Ends the MDS session everywhere. Best effort. */
export async function logoutMdsSession(appSessionId: string): Promise<boolean> {
  try {
    return (await post('/logout', { app_session_id: appSessionId })).ok;
  } catch {
    return false;
  }
}

/** MDS refused a directory search (the account may not list users, or its sign-in ended). */
export class MdsDirectoryRefusedError extends Error {}

/**
 * Searches the MDS user directory as the signed-in admin (their own MDS session).
 * MDS decides whether that account may list users.
 */
export async function searchMdsDirectory(search: string, page: number, sessionId: string): Promise<{ people: MdsUser[]; total: number | null }> {
  const q = new URLSearchParams({ search, page: String(page), limit: '50' });
  let res: Response;
  try {
    res = await fetch(`${base()}/admin/get-all-users?${q}`, { headers: { 'app-session-id': sessionId, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    throw new MdsUnreachableError(`MDS auth is not reachable: ${(err as Error).message}`);
  }
  const body = (await res.json().catch(() => null)) as { data?: Record<string, unknown>[]; total?: number; count?: number; message?: string } | null;
  if (res.status === 401 || res.status === 403) throw new MdsDirectoryRefusedError(body?.message || 'MDS did not allow this account to list users');
  if (!res.ok || !Array.isArray(body?.data)) throw new MdsUnreachableError(`MDS directory search failed (${res.status})`);
  const people = body!.data!.slice(0, 50).flatMap((r): MdsUser[] => {
    const id = typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id) : '';
    if (!id) return [];
    return [{
      id,
      name: String(r.name ?? '').trim(),
      phone: normalizePhone(typeof r.phone === 'string' ? r.phone : null),
      email: typeof r.email === 'string' && r.email.includes('@') ? r.email.trim().toLowerCase() : null,
      status: String(r.status ?? 'active'),
      userType: typeof r.user_type === 'string' ? r.user_type : null,
    }];
  });
  return { people, total: typeof body!.total === 'number' ? body!.total : typeof body!.count === 'number' ? body!.count : null };
}
