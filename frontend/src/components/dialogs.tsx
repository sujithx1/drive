import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, HardDrive, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type Item, type User } from '../api/drive';
import { FileIcon } from './FileIcon';
import { Button, Dialog, Input, Spinner, useToast } from './ui';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** New folder / Rename. */
export function NameDialog({ title, initial, action, onSave, onClose }: { title: string; initial: string; action: string; onSave: (name: string) => Promise<unknown>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = initial.lastIndexOf('.');
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onSave(name.trim());
      onClose();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={busy || !name.trim()}>
            {action}
          </Button>
        </>
      }
    >
      <Input ref={ref} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} maxLength={200} />
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

export function ConfirmDialog({ title, body, action, danger, onConfirm, onClose }: { title: string; body: string; action: string; danger?: boolean; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                toast(errText(e), 'error');
                setBusy(false);
              }
            }}
          >
            {action}
          </Button>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-muted">{body}</p>
    </Dialog>
  );
}

/** Pick a folder to move an item into. Starts in My drive. */
export function MoveDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const [at, setAt] = useState<{ id: string | null; trail: { id: string | null; name: string }[] }>({ id: null, trail: [{ id: null, name: 'My drive' }] });
  const list = useQuery({ queryKey: ['move', at.id], queryFn: () => api.list(at.id ? { folder: at.id } : { view: 'my' }) });
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const folders = (list.data?.items ?? []).filter((i) => i.type === 'folder' && i.id !== item.id);
  const here = at.id === item.parentId;
  const canDrop = at.id === null || (list.data?.folder?.role ?? 'none') !== 'viewer';
  return (
    <Dialog
      wide
      title={`Move “${item.name}”`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy || here || !canDrop}
            onClick={async () => {
              setBusy(true);
              try {
                await api.move(item.id, at.id);
                await qc.invalidateQueries({ queryKey: ['list'] });
                toast(`Moved to ${at.trail[at.trail.length - 1]!.name}`);
                onClose();
              } catch (e) {
                toast(errText(e), 'error');
                setBusy(false);
              }
            }}
          >
            Move here
          </Button>
        </>
      }
    >
      <nav className="mb-2 flex flex-wrap items-center gap-1 text-[13px]">
        {at.trail.map((t, i) => (
          <span key={i} className="flex items-center gap-1">
            {i > 0 && <ChevronRight size={14} className="text-faint" />}
            <button className="rounded px-1 text-muted hover:bg-hover hover:text-ink" onClick={() => setAt({ id: t.id, trail: at.trail.slice(0, i + 1) })}>
              {t.name}
            </button>
          </span>
        ))}
      </nav>
      <div className="h-64 overflow-y-auto rounded-md border border-line">
        {list.isLoading ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : folders.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-[13px] text-muted">
            <HardDrive size={18} className="text-faint" />
            No folders here
          </div>
        ) : (
          folders.map((f) => (
            <button
              key={f.id}
              onDoubleClick={() => setAt({ id: f.id, trail: [...at.trail, { id: f.id, name: f.name }] })}
              onClick={() => setAt({ id: f.id, trail: [...at.trail, { id: f.id, name: f.name }] })}
              className="flex w-full items-center gap-2.5 border-b border-line px-3 py-2 text-left text-[13px] last:border-0 hover:bg-hover"
            >
              <FileIcon item={f} size={16} />
              <span className="flex-1 truncate">{f.name}</span>
              <ChevronRight size={14} className="text-faint" />
            </button>
          ))
        )}
      </div>
      {here && <p className="mt-2 text-[12px] text-muted">It is already in this folder.</p>}
    </Dialog>
  );
}

/** Share with people who use Drive. Sharing a folder shares everything inside it. */
export function ShareDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const shares = useQuery({ queryKey: ['shares', item.id], queryFn: () => api.shares(item.id) });
  const [q, setQ] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const found = useQuery({ queryKey: ['people', q], queryFn: () => api.findPeople(q), enabled: q.trim().length >= 2 });
  const already = new Set([shares.data?.owner.userId, ...(shares.data?.people.map((p) => p.userId) ?? [])]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['shares', item.id] });
    void qc.invalidateQueries({ queryKey: ['list'] });
  };
  const add = async (u: User) => {
    try {
      await api.share(item.id, u.id, role);
      setQ('');
      refresh();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  return (
    <Dialog wide title={`Share “${item.name}”`} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div className="relative flex gap-2">
        <Input autoFocus placeholder="Name or phone number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')} className="h-9 rounded-md border border-line bg-panel px-2 text-[13px]">
          <option value="viewer">Can view</option>
          <option value="editor">Can edit</option>
        </select>
        {q.trim().length >= 2 && (
          <div className="absolute top-10 right-0 left-0 z-10 max-h-56 overflow-y-auto rounded-md border border-line bg-panel shadow-lg">
            {found.isLoading && <div className="px-3 py-2 text-[13px] text-muted">Searching…</div>}
            {found.data?.length === 0 && <div className="px-3 py-2 text-[13px] text-muted">No one found. They need to sign in to Drive once, or an admin can add them.</div>}
            {found.data
              ?.filter((u) => !already.has(u.id))
              .map((u) => (
                <button key={u.id} onClick={() => add(u)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover">
                  <Avatar name={u.name} />
                  <span className="flex-1">
                    <span className="block text-[13px]">{u.name}</span>
                    <span className="block text-[12px] text-muted">{u.phone ?? u.email}</span>
                  </span>
                </button>
              ))}
          </div>
        )}
      </div>
      {item.type === 'folder' && <p className="mt-2 text-[12px] text-muted">People get the same access to everything inside this folder.</p>}

      <h3 className="mt-5 mb-1 text-[12px] font-medium tracking-wide text-muted uppercase">People with access</h3>
      {shares.isLoading ? (
        <Spinner className="my-3" />
      ) : (
        <ul>
          {shares.data && (
            <li className="flex items-center gap-3 py-2">
              <Avatar name={shares.data.owner.name} />
              <span className="flex-1 text-[13px]">
                {shares.data.owner.name}
                <span className="block text-[12px] text-muted">{shares.data.owner.phone}</span>
              </span>
              <span className="text-[12px] text-muted">Owner</span>
            </li>
          )}
          {shares.data?.people.map((p) => (
            <li key={p.userId} className="flex items-center gap-3 py-2">
              <Avatar name={p.name} />
              <span className="flex-1 text-[13px]">
                {p.name}
                <span className="block text-[12px] text-muted">{p.phone}</span>
              </span>
              <select
                value={p.role}
                onChange={async (e) => {
                  try {
                    await api.share(item.id, p.userId, e.target.value as 'viewer' | 'editor');
                    refresh();
                  } catch (err) {
                    toast(errText(err), 'error');
                  }
                }}
                className="h-8 rounded-md border border-line bg-panel px-2 text-[12px]"
              >
                <option value="viewer">Can view</option>
                <option value="editor">Can edit</option>
              </select>
              <button
                aria-label={`Remove ${p.name}`}
                title="Remove"
                className="rounded p-1 text-muted hover:bg-hover hover:text-danger"
                onClick={async () => {
                  try {
                    await api.unshare(item.id, p.userId);
                    refresh();
                  } catch (err) {
                    toast(errText(err), 'error');
                  }
                }}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">
      {initials || '?'}
    </span>
  );
}
