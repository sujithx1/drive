import { useSyncExternalStore } from 'react';
import { API_URL, ApiError, SESSION_HEADER, getSession, http } from '../api/client';
import { api, type Item } from '../api/drive';

/**
 * The upload tray's list: a small store outside React so uploads keep going between pages.
 * Files up to 32 MB go in one request. Bigger files go in 8 MB pieces: a failed piece is
 * sent again (3 tries), and Retry carries on from the last piece that arrived.
 */
export interface Upload {
  id: number;
  name: string;
  size: number;
  sent: number;
  status: 'waiting' | 'sending' | 'done' | 'failed' | 'cancelled';
  error?: string;
  file: File;
  parentId: string | null;
  /** Big files: the server's id for this upload, kept so Retry can carry on. */
  uploadId?: string;
  /** Uploading into a vault: encrypted in this tab first. */
  vaultId?: string | null;
}

const SINGLE_LIMIT = 32 * 1024 * 1024;
const PARALLEL = 2;

let uploads: Upload[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const aborts = new Map<number, () => void>();
const cancelled = new Set<number>();
let onDone: (() => void) | null = null;

const emit = () => listeners.forEach((l) => l());
const patch = (id: number, p: Partial<Upload>) => {
  uploads = uploads.map((u) => (u.id === id ? { ...u, ...p } : u));
  emit();
};
const get = (id: number) => uploads.find((u) => u.id === id)!;

/** Called after each finished upload (the app refreshes the list and storage use). */
export const setUploadDoneHandler = (fn: () => void) => {
  onDone = fn;
};

/** Sends a body with progress; resolves with the API's data. */
function send<T>(id: number, method: string, url: string, body: Blob, headers: Record<string, string>, onProgress: (n: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    const s = getSession();
    if (s) xhr.setRequestHeader(SESSION_HEADER, s);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let json: { ok?: boolean; data?: T; error?: { code: string; message: string } } | null = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && json?.ok) resolve(json.data as T);
      else reject(new ApiError(xhr.status, json?.error?.code ?? 'UPLOAD_FAILED', json?.error?.message ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'NETWORK', 'Connection lost'));
    xhr.onabort = () => reject(new ApiError(0, 'CANCELLED', 'Cancelled'));
    aborts.set(id, () => xhr.abort());
    xhr.send(body);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sendSingle(u: Upload, body: Blob) {
  const qs = u.parentId ? `?parentId=${u.parentId}` : '';
  const headers: Record<string, string> = { 'X-File-Name': encodeURIComponent(u.name), 'Content-Type': u.file.type || 'application/octet-stream' };
  if (u.vaultId) headers['X-Vault-Encrypted'] = '1';
  return send<Item>(u.id, 'PUT', `${API_URL}/drive/upload${qs}`, body, headers, (n) => patch(u.id, { sent: Math.round((n / body.size) * u.size) }));
}

async function sendInPieces(u: Upload, body: Blob) {
  let uploadId = u.uploadId;
  let chunkSize = 8 * 1024 * 1024;
  let received = new Set<number>();
  if (uploadId) {
    try {
      const st = await http.get<{ received: number[]; chunkSize: number }>(`/drive/uploads/${uploadId}`);
      received = new Set(st.received);
      chunkSize = st.chunkSize;
    } catch {
      uploadId = undefined; // gone on the server (restart, a day old): start again
    }
  }
  if (!uploadId) {
    const st = await http.post<{ uploadId: string; chunkSize: number }>('/drive/uploads', { name: u.name, size: body.size, type: u.file.type, parentId: u.parentId, vault: !!u.vaultId });
    uploadId = st.uploadId;
    chunkSize = st.chunkSize;
    patch(u.id, { uploadId });
  }
  const total = body.size;
  const chunks = Math.max(1, Math.ceil(total / chunkSize));
  const sizeOf = (n: number) => Math.min(total, (n + 1) * chunkSize) - n * chunkSize;
  const shown = (bytes: number) => Math.round((bytes / total) * u.size);
  let done = [...received].reduce((t, n) => t + sizeOf(n), 0);
  for (let n = 0; n < chunks; n++) {
    if (received.has(n)) continue;
    const blob = body.slice(n * chunkSize, n * chunkSize + sizeOf(n));
    for (let attempt = 1; ; attempt++) {
      if (cancelled.has(u.id)) throw new ApiError(0, 'CANCELLED', 'Cancelled');
      try {
        await send(u.id, 'PUT', `${API_URL}/drive/uploads/${uploadId}/chunks/${n}`, blob, { 'Content-Type': 'application/octet-stream' }, (sent) => patch(u.id, { sent: shown(done + sent) }));
        break;
      } catch (e) {
        if ((e as ApiError).code === 'CANCELLED' || attempt >= 3) throw e;
        await sleep(1000 * attempt);
      }
    }
    done += blob.size;
    patch(u.id, { sent: shown(done) });
  }
  return http.post<Item>(`/drive/uploads/${uploadId}/complete`);
}

/** The bytes to send: the file itself, or (vault) the file encrypted in this tab. */
async function prepare(u: Upload): Promise<Blob> {
  if (!u.vaultId) return u.file;
  const { keyFor, encryptFile } = await import('./vault');
  const key = keyFor(u.vaultId);
  if (!key) throw new ApiError(0, 'VAULT_LOCKED', 'The vault is locked. Unlock it, then Retry.');
  return encryptFile(u.file, key);
}

function pump() {
  const running = uploads.filter((u) => u.status === 'sending').length;
  for (const u of uploads.filter((x) => x.status === 'waiting').slice(0, Math.max(0, PARALLEL - running))) {
    cancelled.delete(u.id);
    patch(u.id, { status: 'sending' });
    prepare(u)
      .then((body) => (body.size > SINGLE_LIMIT ? sendInPieces(get(u.id), body) : sendSingle(u, body)))
      .then(() => {
        patch(u.id, { status: 'done', sent: u.size, uploadId: undefined });
        onDone?.();
      })
      .catch((e: ApiError) => patch(u.id, { status: e.code === 'CANCELLED' ? 'cancelled' : 'failed', error: e.message }))
      .finally(() => {
        aborts.delete(u.id);
        pump();
      });
  }
}

export function addUploads(files: File[], parentId: string | null, vaultId?: string | null) {
  uploads = [...uploads, ...files.map((file) => ({ id: nextId++, name: file.name, size: file.size, sent: 0, status: 'waiting' as const, file, parentId, vaultId: vaultId ?? null }))];
  emit();
  pump();
}

/**
 * Uploads files that came with folders (a dropped folder, or Upload folder). Each path is
 * like "Reports/2026/march.pdf": the folders are created first, then the files go into them.
 */
export async function addFolderUploads(entries: { file: File; path: string }[], parentId: string | null) {
  const ids = new Map<string, string | null>([['', parentId]]);
  const ensure = async (dir: string): Promise<string | null> => {
    if (ids.has(dir)) return ids.get(dir)!;
    const cut = dir.lastIndexOf('/');
    const parent = await ensure(cut < 0 ? '' : dir.slice(0, cut));
    const folder = await api.createFolder(cut < 0 ? dir : dir.slice(cut + 1), parent);
    ids.set(dir, folder.id);
    return folder.id;
  };
  const byDir = new Map<string, File[]>();
  for (const { file, path } of entries) {
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    byDir.set(dir, [...(byDir.get(dir) ?? []), file]);
  }
  for (const dir of [...byDir.keys()].sort()) addUploads(byDir.get(dir)!, await ensure(dir));
  onDone?.();
}

/** Files from a drop, walking into dropped folders. Must be called inside the drop handler. */
export async function filesFromDrop(dt: DataTransfer): Promise<{ file: File; path: string }[]> {
  const roots = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (roots.length === 0) return [...dt.files].map((file) => ({ file, path: file.name }));
  const out: { file: File; path: string }[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail));
      out.push({ file, path: prefix + file.name });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const r of roots) await walk(r, '');
  return out;
}

export const retryUpload = (id: number) => {
  patch(id, { status: 'waiting', error: undefined });
  pump();
};

export const cancelUpload = (id: number) => {
  const u = uploads.find((x) => x.id === id);
  if (!u) return;
  cancelled.add(id);
  if (u.status === 'waiting') patch(id, { status: 'cancelled' });
  else aborts.get(id)?.();
  if (u.uploadId) {
    void http.del(`/drive/uploads/${u.uploadId}`).catch(() => {});
    patch(id, { uploadId: undefined, sent: 0 });
  }
};

export const clearFinished = () => {
  uploads = uploads.filter((u) => u.status === 'waiting' || u.status === 'sending');
  emit();
};

export const useUploads = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => uploads,
  );
