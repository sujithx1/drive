/**
 * Talks to the Drive API. The sign-in session (the MDS session id) is kept in this browser
 * and sent on every call in the app-session-id header, like hrms-v2.
 */
const KEY = 'drive:session';
export const SESSION_HEADER = 'app-session-id';

export const getSession = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export const setSession = (id: string) => {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: the session lasts this tab only */
  }
};
export const clearSession = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
};

/** Empty VITE_API_URL = this page's host on port 4800. {host} is filled with this page's host. */
const configured = (import.meta.env.VITE_API_URL ?? '').trim();
export const API_URL = (() => {
  const host = window.location.hostname;
  if (!configured) return `${window.location.protocol}//${host}:4800/api/v1`;
  const url = configured.replace('{host}', host).replace(/\/+$/, '');
  return url.endsWith('/api/v1') ? url : `${url}/api/v1`;
})();

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Session ended: back to sign-in, then return here. */
export function goToSignIn() {
  clearSession();
  const here = window.location.pathname + window.location.search;
  if (!window.location.pathname.startsWith('/sign-in')) window.location.assign(`/sign-in?r=${encodeURIComponent(here)}`);
}

/**
 * Risky admin actions need "Confirm administrator access" first. The app registers a handler
 * that shows the confirm dialog; when it resolves true the request is sent once more.
 */
let confirmAdmin: (() => Promise<boolean>) | null = null;
export const setAdminConfirmHandler = (fn: () => Promise<boolean>) => {
  confirmAdmin = fn;
};

export async function request<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const s = getSession();
  if (s) headers[SESSION_HEADER] = s;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(API_URL + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check that the API is running.');
  }
  const json = (await res.json().catch(() => null)) as { ok: boolean; data?: T; error?: { code: string; message: string } } | null;
  if (!res.ok || !json?.ok) {
    const err = new ApiError(res.status, json?.error?.code ?? `HTTP_${res.status}`, json?.error?.message ?? `The server answered ${res.status}`);
    if (err.code === 'ADMIN_CONFIRM' && !retried && confirmAdmin && (await confirmAdmin())) return request<T>(method, path, body, true);
    if (res.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/public/')) goToSignIn();
    throw err;
  }
  return json.data as T;
}

export const http = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};
