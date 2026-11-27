import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/drive';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict' | 'readonly';

/**
 * Loads a document or spreadsheet and saves it a moment after changes stop (Ctrl/Cmd S saves
 * now). A save based on an older version is refused by the server: the editor then shows
 * "someone else changed this" and offers to reload, instead of overwriting their work.
 */
export function useContent<T>(id: string, getData: () => T | null) {
  const query = useQuery({ queryKey: ['content', id], queryFn: () => api.content<T>(id), staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, retry: false });
  const version = useRef(0);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, setState] = useState<SaveState>('saved');
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [conflict, setConflict] = useState('');
  const canEdit = !!query.data?.caps.edit && !query.data?.item.trashedAt;

  useEffect(() => {
    if (query.data) {
      version.current = query.data.version;
      setSavedAt(query.data.savedAt);
      setState(query.data.caps.edit ? 'saved' : 'readonly');
    }
  }, [query.data]);

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    if (!dirty.current || !canEdit || state === 'conflict') return;
    const data = getData();
    if (data === null) return;
    dirty.current = false;
    setState('saving');
    try {
      const r = await api.saveContent(id, data, version.current);
      version.current = r.version;
      setSavedAt(r.savedAt);
      setState(dirty.current ? 'dirty' : 'saved');
      if (dirty.current) timer.current = setTimeout(() => void save(), 1500);
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      if (err.code === 'CONFLICT') {
        setConflict(err.message);
        setState('conflict');
      } else {
        dirty.current = true;
        setState('offline');
        timer.current = setTimeout(() => void save(), 5000); // try again
      }
    }
  }, [id, getData, canEdit, state]);

  /** Call on every change. */
  const changed = useCallback(() => {
    if (!canEdit) return;
    dirty.current = true;
    setState((s) => (s === 'conflict' ? s : 'dirty'));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1500);
  }, [canEdit, save]);

  // Ctrl/Cmd S, and a warning when leaving with unsaved changes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [save]);

  // Save what is left when the editor closes.
  useEffect(() => () => void save(), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** After restoring a version elsewhere: the next save starts from the new version. */
  const resetVersion = (v: number) => {
    version.current = v;
    dirty.current = false;
    setState('saved');
  };

  return { query, state, savedAt, conflict, changed, save, canEdit, resetVersion };
}

/** Who else has this open (checks in every 20 seconds). */
export function usePresence(id: string, editing: boolean) {
  const [others, setOthers] = useState<{ userId: string; name: string; editing: boolean }[]>([]);
  useEffect(() => {
    let alive = true;
    const tick = () =>
      api.presence(id, editing).then(
        (r) => alive && setOthers(r),
        () => {},
      );
    void tick();
    const t = setInterval(tick, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
      void api.leave(id).catch(() => {});
    };
  }, [id, editing]);
  return others;
}
