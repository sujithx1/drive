import { ApiError, http } from './client';

export interface User {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  role: 'admin' | 'user';
  /** Signed in on a personal device: view only, everything watermarked. */
  personal?: boolean;
}

export const CAPS = ['edit', 'download', 'print', 'share', 'link'] as const;
export type Cap = (typeof CAPS)[number];
export type Caps = Record<Cap, boolean>;
export type RoleName = 'viewer' | 'editor' | 'owner';

export interface Watermark {
  name: string;
  contact: string;
  code: string;
}

export interface Rule {
  id: string;
  nodeId: string | null;
  subjectType: 'role' | 'user';
  subject: string;
  capability: Cap;
  allow: boolean;
}

export interface RulesView {
  rules: Rule[];
  effective: Record<RoleName, Caps>;
  inherited: Omit<Rule, 'id'>[];
}

export interface ExternalLink {
  id: string;
  nodeId: string;
  label: string;
  expiresAt: string;
  maxOpens: number | null;
  opens: number;
  allowedEmails: string[];
  createdAt: string;
  lastOpenedAt: string | null;
  status: 'active' | 'expired' | 'revoked' | 'used up';
  fileName?: string;
  createdByName?: string;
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
  /** Virus scan state (null when the scanner is off). */
  scanStatus?: 'pending' | 'clean' | 'infected' | 'skipped' | 'error' | null;
  /** Your role and what you may do with it (lists and details). */
  role?: Role;
  caps?: Caps;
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
  folder: { id: string; name: string; role: Role; caps: Caps; ownerId: string } | null;
  root: View;
  path: { id: string; name: string }[];
  items: Item[];
}

export interface Shares {
  owner: { userId: string; name: string; phone: string | null; email?: string | null };
  people: { userId: string; name: string; phone: string | null; role: 'viewer' | 'editor' }[];
}

export const api = {
  config: () => http.get<{ mdsLoginUrl: string; clientId: string }>('/auth/config'),
  startSession: (personal: boolean) => http.post<{ user: User }>('/auth/session', { personal }).then((d) => d.user),
  me: () => http.get<{ user: User }>('/auth/me').then((d) => d.user),
  logout: () => http.post<{ loggedOut: boolean }>('/auth/logout'),

  list: (where: { view?: View; folder?: string }) =>
    http.get<Listing>(where.folder ? `/drive/list?folder=${where.folder}` : `/drive/list?view=${where.view ?? 'my'}`),
  search: (q: string) => http.get<Item[]>(`/drive/search?q=${encodeURIComponent(q)}`),
  usage: () => http.get<{ used: number; files: number; inTrash: number; storage: 'local' | 's3'; quota: number | null }>('/drive/usage'),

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
  link: (id: string) =>
    http.get<{ url: string; downloadUrl: string | null; caps: Caps; role: Role; personal: boolean; watermark: Watermark | null }>(`/drive/nodes/${id}/link`),
  printed: (id: string) => http.post(`/drive/nodes/${id}/printed`),
  printBlocked: (id: string) => http.post(`/drive/nodes/${id}/print-blocked`),
  transfer: (id: string, userId: string) => http.put(`/drive/nodes/${id}/owner`, { userId }),

  externalLinks: (id: string) => http.get<ExternalLink[]>(`/drive/nodes/${id}/links`),
  createExternalLink: (id: string, b: { label: string; days: 1 | 7 | 14 | 30; maxOpens: number | null; emails: string[] }) =>
    http.post<{ link: ExternalLink; token: string }>(`/drive/nodes/${id}/links`, b),
  revokeExternalLink: (linkId: string) => http.del(`/drive/links/${linkId}`),
  openExternal: (token: string, email?: string) =>
    http.post<{ name: string; mimeType: string | null; size: number; label: string; expiresAt: string; url: string; code: string }>(`/public/links/${token}`, email ? { email } : {}),

  rules: (nodeId: string | null) => http.get<RulesView>(`/admin/rules${nodeId ? `?nodeId=${nodeId}` : ''}`),
  setRule: (b: { nodeId: string | null; subjectType: 'role' | 'user'; subject: string; capability: Cap; allow: boolean | null }) => http.put<RulesView>('/admin/rules', b),
  settings: () => http.get<{ defaultQuotaMb: number | null }>('/admin/settings'),
  saveSettings: (b: { defaultQuotaMb: number | null }) => http.put<{ defaultQuotaMb: number | null }>('/admin/settings', b),
  allExternalLinks: () => http.get<ExternalLink[]>('/admin/links'),

  shares: (id: string) => http.get<Shares>(`/drive/nodes/${id}/shares`),
  share: (id: string, userId: string, role: 'viewer' | 'editor') => http.post<Shares>(`/drive/nodes/${id}/shares`, { userId, role }),
  unshare: (id: string, userId: string) => http.del(`/drive/nodes/${id}/shares/${userId}`),
  findPeople: (q: string) => http.get<User[]>(`/users/search?q=${encodeURIComponent(q)}`),

  adminUsers: () => http.get<(User & { active: boolean; lastLoginAt: string | null; quotaMb: number | null; usedBytes: number })[]>('/admin/users'),
  addUser: (phone: string, name: string, role: 'admin' | 'user') => http.post<User>('/admin/users', { phone, name, role }),
  updateUser: (id: string, patch: { role?: 'admin' | 'user'; active?: boolean; quotaMb?: number | null }) => http.patch<User>(`/admin/users/${id}`, patch),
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
  if (list.length === 1 && list[0]!.type === 'file') {
    const { downloadUrl } = await api.link(list[0]!.id);
    if (!downloadUrl) throw new ApiError(403, 'FORBIDDEN', 'Not allowed by policy: downloading this file is turned off for you');
    return saveUrl(downloadUrl);
  }
  return saveUrl((await api.zip(list.map((i) => i.id))).url);
}
