import { useSyncExternalStore } from 'react';
import { uploadFile } from '../api/drive';

/** The upload tray's list: a tiny store outside React so uploads survive page changes. */
export interface Upload {
  id: number;
  name: string;
  size: number;
  sent: number;
  status: 'waiting' | 'sending' | 'done' | 'failed' | 'cancelled';
  error?: string;
  file: File;
  parentId: string | null;
  cancel?: () => void;
}

let uploads: Upload[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
let onDone: (() => void) | null = null;

const emit = () => {
  uploads = [...uploads];
  listeners.forEach((l) => l());
};
const patch = (id: number, p: Partial<Upload>) => {
  uploads = uploads.map((u) => (u.id === id ? { ...u, ...p } : u));
  listeners.forEach((l) => l());
};

/** Called after each finished upload (the app refreshes the list and storage use). */
export const setUploadDoneHandler = (fn: () => void) => {
  onDone = fn;
};

// Two at a time is quick enough and keeps the browser responsive.
const PARALLEL = 2;
function pump() {
  const running = uploads.filter((u) => u.status === 'sending').length;
  for (const u of uploads.filter((x) => x.status === 'waiting').slice(0, Math.max(0, PARALLEL - running))) {
    const job = uploadFile(u.file, u.parentId, (sent) => patch(u.id, { sent }));
    patch(u.id, { status: 'sending', cancel: job.cancel });
    job.promise
      .then(() => {
        patch(u.id, { status: 'done', sent: u.size });
        onDone?.();
      })
      .catch((e: Error & { code?: string }) => patch(u.id, { status: e.code === 'CANCELLED' ? 'cancelled' : 'failed', error: e.message }))
      .finally(pump);
  }
}

export function addUploads(files: File[], parentId: string | null) {
  for (const file of files) {
    uploads.push({ id: nextId++, name: file.name, size: file.size, sent: 0, status: 'waiting', file, parentId });
  }
  emit();
  pump();
}

export const retryUpload = (id: number) => {
  patch(id, { status: 'waiting', sent: 0, error: undefined });
  pump();
};
export const cancelUpload = (id: number) => {
  const u = uploads.find((x) => x.id === id);
  if (u?.status === 'waiting') patch(id, { status: 'cancelled' });
  else u?.cancel?.();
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
