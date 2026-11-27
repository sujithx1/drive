import { API_URL, ApiError, SESSION_HEADER, getSession, http } from './client';

export interface User {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  role: 'admin' | 'user';
}

export interface Item {
  id: string;
  type: 'folder' | 'file' | 'link';
  name: string;
  /** Saved web address (links only). */
  url: string | null;
  /** Images only: a short-lived URL for thumbnails. */
  previewUrl?: string;
  /** Trash only: the folder it was in. */
  parentName?: string;
  /** Recent only: when you last opened it. */
  openedAt?: string | null;
  mimeType: string | null;
  size: number;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
  ownerId: string;
  ownerName: string;
  starred: boolean;
  shared: boolean;
}

export type Role = 'owner' | 'editor' | 'viewer' | 'none';
export type View = 'my' | 'shared' | 'recent' | 'starred' | 'trash';

export interface Listing {
  folder: { id: string; name: string; role: Role } | null;
  root: View;
  path: { id: string; name: string }[];
  items: Item[];
}

export interface Shares {
  owner: { userId: string; name: string; phone: string | null };
  people: { userId: string; name: string; phone: string | null; role: 'viewer' | 'editor' }[];
}

export const api = {
  config: () => http.get<{ mdsLoginUrl: string; clientId: string }>('/auth/config'),
  startSession: () => http.post<{ user: User }>('/auth/session').then((d) => d.user),
  me: () => http.get<{ user: User }>('/auth/me').then((d) => d.user),
  logout: () => http.post<{ loggedOut: boolean }>('/auth/logout'),

  list: (where: { view?: View; folder?: string }) =>
    http.get<Listing>(where.folder ? `/drive/list?folder=${where.folder}` : `/drive/list?view=${where.view ?? 'my'}`),
  search: (q: string) => http.get<Item[]>(`/drive/search?q=${encodeURIComponent(q)}`),
  usage: () => http.get<{ used: number; files: number; inTrash: number; storage: 'local' | 's3' }>('/drive/usage'),

  createFolder: (name: string, parentId: string | null) => http.post<Item>('/drive/folders', { name, parentId }),
  createLink: (name: string, url: string, parentId: string | null) => http.post<Item>('/drive/links', { name, url, parentId }),
  openLink: (id: string) => http.post<{ url: string }>(`/drive/nodes/${id}/open`),
  details: (id: string) => http.get<{ item: Item; role: Role; root: View; path: { id: string; name: string }[] }>(`/drive/nodes/${id}`),
  zip: (ids: string[]) => http.post<{ url: string; files: number }>('/drive/zip', { ids }),
  rename: (id: string, name: string) => http.patch<Item>(`/drive/nodes/${id}`, { name }),
  move: (id: string, parentId: string | null) => http.patch<Item>(`/drive/nodes/${id}`, { parentId }),
  trash: (id: string) => http.post(`/drive/nodes/${id}/trash`),
  restore: (id: string) => http.post(`/drive/nodes/${id}/restore`),
  deleteForever: (id: string) => http.del(`/drive/nodes/${id}`),
  emptyTrash: () => http.del<{ deleted: number }>('/drive/trash'),
  star: (id: string, on: boolean) => (on ? http.put(`/drive/nodes/${id}/star`) : http.del(`/drive/nodes/${id}/star`)),
  link: (id: string) => http.get<{ url: string; downloadUrl: string }>(`/drive/nodes/${id}/link`),

  shares: (id: string) => http.get<Shares>(`/drive/nodes/${id}/shares`),
  share: (id: string, userId: string, role: 'viewer' | 'editor') => http.post<Shares>(`/drive/nodes/${id}/shares`, { userId, role }),
  unshare: (id: string, userId: string) => http.del(`/drive/nodes/${id}/shares/${userId}`),
  findPeople: (q: string) => http.get<User[]>(`/users/search?q=${encodeURIComponent(q)}`),

  adminUsers: () => http.get<(User & { active: boolean; lastLoginAt: string | null })[]>('/admin/users'),
  addUser: (phone: string, name: string, role: 'admin' | 'user') => http.post<User>('/admin/users', { phone, name, role }),
  updateUser: (id: string, patch: { role?: 'admin' | 'user'; active?: boolean }) => http.patch<User>(`/admin/users/${id}`, patch),
};

const saveUrl = (href: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
};

/**
 * Downloads with the browser's own download (no loading into memory): one file as itself,
 * anything else (several items, folders) as one zip.
 */
export async function download(items: Item | Item[]) {
  const list = (Array.isArray(items) ? items : [items]).filter((i) => i.type !== 'link');
  if (list.length === 0) throw new ApiError(400, 'NOTHING', 'Web links cannot be downloaded');
  if (list.length === 1 && list[0]!.type === 'file') return saveUrl((await api.link(list[0]!.id)).downloadUrl);
  return saveUrl((await api.zip(list.map((i) => i.id))).url);
}

/** One file upload with progress. Resolves with the new item. */
export function uploadFile(file: File, parentId: string | null, onProgress: (sent: number) => void) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Item>((resolve, reject) => {
    const qs = parentId ? `?parentId=${parentId}` : '';
    xhr.open('PUT', `${API_URL}/drive/upload${qs}`);
    const s = getSession();
    if (s) xhr.setRequestHeader(SESSION_HEADER, s);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const body = (() => {
        try {
          return JSON.parse(xhr.responseText);
        } catch {
          return null;
        }
      })();
      if (xhr.status >= 200 && xhr.status < 300 && body?.ok) resolve(body.data as Item);
      else reject(new ApiError(xhr.status, body?.error?.code ?? 'UPLOAD_FAILED', body?.error?.message ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'NETWORK', 'Upload stopped: cannot reach the server'));
    xhr.onabort = () => reject(new ApiError(0, 'CANCELLED', 'Cancelled'));
    xhr.send(file);
  });
  return { promise, cancel: () => xhr.abort() };
}
