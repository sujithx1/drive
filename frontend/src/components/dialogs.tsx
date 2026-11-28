import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, HardDrive, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type Item, type User } from '../api/drive';
import { FileIcon } from './FileIcon';
import { Button, Dialog, Input, Spinner, useToast } from './ui';

export const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const itemsLabel = (items: Item[]) => (items.length === 1 ? `“${items[0]!.name}”` : count(items.length, 'item'));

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

/** Save a web address in the drive. */
export function LinkDialog({ label, onSave, onClose }: { label: string; onSave: (name: string, url: string) => Promise<unknown>; onClose: () => void }) {
  const [url, setUrl] = useState('https://');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await onSave(name.trim(), url.trim());
      onClose();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Link to a web page in ${label}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={busy || url.trim().length < 10}>
            Save link
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="text-[12px] text-muted-foreground">
          Web address
          <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} className="mt-1" />
        </label>
        <label className="text-[12px] text-muted-foreground">
          Name (optional)
          <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="Shown in the list" className="mt-1" />
        </label>
        {error && <p className="text-[13px] text-danger">{error}</p>}
      </div>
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
      <p className="text-[13px] leading-relaxed text-muted-foreground">{body}</p>
    </Dialog>
  );
}

/** Pick a folder to move items into. Starts in My drive. */
export function MoveDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const [at, setAt] = useState<{ id: string | null; trail: { id: string | null; name: string }[] }>({ id: null, trail: [{ id: null, name: 'My drive' }] });
  const list = useQuery({ queryKey: ['move', at.id], queryFn: () => api.list(at.id ? { folder: at.id } : { view: 'my' }) });
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const moving = new Set(items.map((i) => i.id));
  const folders = (list.data?.items ?? []).filter((i) => i.type === 'folder' && !moving.has(i.id));
  const here = items.every((i) => i.parentId === at.id);
  const canDrop = at.id === null || (list.data?.folder?.role ?? 'none') !== 'viewer';
  const go = (f: { id: string; name: string }) => setAt({ id: f.id, trail: [...at.trail, { id: f.id, name: f.name }] });
  return (
    <Dialog
      wide
      title={`Move ${itemsLabel(items)}`}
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
              const failed: string[] = [];
              for (const i of items) await api.move(i.id, at.id).catch((e) => failed.push(`${i.name}: ${errText(e)}`));
              await qc.invalidateQueries({ queryKey: ['list'] });
              if (failed.length) toast(failed[0]! + (failed.length > 1 ? ` (+${failed.length - 1} more)` : ''), 'error');
              else toast(`Moved to ${at.trail[at.trail.length - 1]!.name}`);
              onClose();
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
            <button className="rounded px-1 text-muted-foreground hover:bg-hover hover:text-ink" onClick={() => setAt({ id: t.id, trail: at.trail.slice(0, i + 1) })}>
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
          <div className="flex h-full flex-col items-center justify-center gap-1 text-[13px] text-muted-foreground">
            <HardDrive size={18} className="text-faint" />
            No folders here
          </div>
        ) : (
          folders.map((f) => (
            <button key={f.id} onClick={() => go(f)} className="flex w-full items-center gap-2.5 border-b border-line px-3 py-2 text-left text-[13px] last:border-0 hover:bg-hover">
              <FileIcon item={f} size={16} />
              <span className="flex-1 truncate">{f.name}</span>
              <ChevronRight size={14} className="text-faint" />
            </button>
          ))
        )}
      </div>
      {here && <p className="mt-2 text-[12px] text-muted-foreground">{items.length === 1 ? 'It is' : 'They are'} already in this folder.</p>}
    </Dialog>
  );
}

function PersonPicker({ exclude, onPick }: { exclude: Set<string | undefined>; onPick: (u: User) => void }) {
  const [q, setQ] = useState('');
  const found = useQuery({ queryKey: ['people', q], queryFn: () => api.findPeople(q), enabled: q.trim().length >= 2 });
  return (
    <div className="relative flex-1">
      <Input autoFocus placeholder="Name or phone number" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim().length >= 2 && (
        <div className="absolute top-10 right-0 left-0 z-10 max-h-56 overflow-y-auto rounded-2xl border border-line bg-popover shadow-pop">
          {found.isLoading && <div className="px-3 py-2 text-[13px] text-muted-foreground">Searching…</div>}
          {found.data?.length === 0 && <div className="px-3 py-2 text-[13px] text-muted-foreground">No one found. They need to sign in to Drive once, or an admin can add them.</div>}
          {found.data
            ?.filter((u) => !exclude.has(u.id))
            .map((u) => (
              <button
                key={u.id}
                onClick={() => {
                  setQ('');
                  onPick(u);
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover"
              >
                <Avatar name={u.name} />
                <span className="flex-1">
                  <span className="block text-[13px]">{u.name}</span>
                  <span className="block text-[12px] text-muted-foreground">{u.phone ?? u.email}</span>
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

const RoleSelect = ({ value, onChange, small }: { value: 'viewer' | 'editor'; onChange: (r: 'viewer' | 'editor') => void; small?: boolean }) => (
  <select value={value} onChange={(e) => onChange(e.target.value as 'viewer' | 'editor')} className={`${small ? 'h-8 text-[12px]' : 'h-9 text-[13px]'} rounded-xl border border-line bg-card px-2.5`}>
    <option value="viewer">Can view</option>
    <option value="editor">Can edit</option>
  </select>
);

/** Share with people who use Drive. Several items: add one person to all of them. */
export function ShareDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
  if (items.length > 1) return <ShareMany items={items} onClose={onClose} />;
  return <ShareOne item={items[0]!} onClose={onClose} />;
}

function ShareMany({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const [added, setAdded] = useState<string[]>([]);
  return (
    <Dialog wide title={`Share ${itemsLabel(items)}`} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div className="flex gap-2">
        <PersonPicker
          exclude={new Set()}
          onPick={async (u) => {
            const failed = (await Promise.all(items.map((i) => api.share(i.id, u.id, role).then(() => null, (e) => `${i.name}: ${errText(e)}`)))).filter(Boolean);
            void qc.invalidateQueries({ queryKey: ['list'] });
            if (failed.length) toast(`${failed.length} not shared. ${failed[0]}`, 'error');
            setAdded((a) => [...a, `${u.name} (${role === 'editor' ? 'can edit' : 'can view'})`]);
          }}
        />
        <RoleSelect value={role} onChange={setRole} />
      </div>
      <p className="mt-2 text-[12px] text-muted-foreground">The person gets this access to every chosen item you own. To change or remove access, share items one at a time.</p>
      {added.length > 0 && (
        <ul className="mt-4 text-[13px]">
          {added.map((a, i) => (
            <li key={i} className="py-1">
              Shared with {a}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function ShareOne({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const shares = useQuery({ queryKey: ['shares', item.id], queryFn: () => api.shares(item.id) });
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const already = new Set([shares.data?.owner.userId, ...(shares.data?.people.map((p) => p.userId) ?? [])]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['shares', item.id] });
    void qc.invalidateQueries({ queryKey: ['list'] });
  };
  const call = async (work: Promise<unknown>) => {
    try {
      await work;
      refresh();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  return (
    <Dialog wide title={`Share “${item.name}”`} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div className="flex gap-2">
        <PersonPicker exclude={already} onPick={(u) => call(api.share(item.id, u.id, role))} />
        <RoleSelect value={role} onChange={setRole} />
      </div>
      {item.type === 'folder' && <p className="mt-2 text-[12px] text-muted-foreground">People get the same access to everything inside this folder.</p>}

      <h3 className="mt-5 mb-1 text-[12px] font-medium text-muted-foreground">People with access</h3>
      {shares.isLoading ? (
        <Spinner className="my-3" />
      ) : (
        <AccessList
          shares={shares.data}
          onRole={(userId, r) => call(api.share(item.id, userId, r))}
          onRemove={(userId) => call(api.unshare(item.id, userId))}
        />
      )}
    </Dialog>
  );
}

/** Owner plus the people an item is shared with. Without handlers it is read-only. */
export function AccessList({
  shares,
  onRole,
  onRemove,
}: {
  shares?: { owner: { userId: string; name: string; phone: string | null }; people: { userId: string; name: string; phone: string | null; role: 'viewer' | 'editor' }[] };
  onRole?: (userId: string, role: 'viewer' | 'editor') => void;
  onRemove?: (userId: string) => void;
}) {
  if (!shares) return null;
  return (
    <ul>
      <li className="flex items-center gap-3 py-2">
        <Avatar name={shares.owner.name} />
        <span className="min-w-0 flex-1 truncate text-[13px]">
          {shares.owner.name}
          <span className="block text-[12px] text-muted-foreground">{shares.owner.phone}</span>
        </span>
        <span className="text-[12px] text-muted-foreground">Owner</span>
      </li>
      {shares.people.map((p) => (
        <li key={p.userId} className="flex items-center gap-3 py-2">
          <Avatar name={p.name} />
          <span className="min-w-0 flex-1 truncate text-[13px]">
            {p.name}
            <span className="block text-[12px] text-muted-foreground">{p.phone}</span>
          </span>
          {onRole ? <RoleSelect small value={p.role} onChange={(r) => onRole(p.userId, r)} /> : <span className="text-[12px] text-muted-foreground">{p.role === 'editor' ? 'Can edit' : 'Can view'}</span>}
          {onRemove && (
            <button aria-label={`Remove ${p.name}`} title="Remove" className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-danger" onClick={() => onRemove(p.userId)}>
              <X size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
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
    <span style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-medium text-primary">
      {initials || '?'}
    </span>
  );
}
