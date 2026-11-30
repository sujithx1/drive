import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { FileIcon } from '../components/FileIcon';
import { ScanChip } from '../components/FileList';
import { ActivityDialog } from '../components/admin';
import { Button, Dialog, Input, Spinner, cx, useToast } from '../components/ui';
import { bytes, when } from '../lib/format';

/** Admins: every file in the organisation (names, not contents), and everyone's trash. */
export function AdminFiles() {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [trashed, setTrashed] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<null | { kind: 'delete' } | { kind: 'owner' } | { kind: 'older' }>(null);
  const [activity, setActivity] = useState<{ id: string; name: string } | null>(null);
  const people = useQuery({ queryKey: ['admin-users'], queryFn: api.adminUsers });
  const files = useQuery({ queryKey: ['admin-files', term, ownerId, trashed], queryFn: () => api.adminFiles({ q: term, ownerId: ownerId || undefined, trashed }) });
  const refresh = () => {
    setPicked(new Set());
    void qc.invalidateQueries({ queryKey: ['admin-files'] });
    void qc.invalidateQueries({ queryKey: ['usage'] });
  };

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[24px] leading-tight font-semibold">Files</h1>
        <div className="ml-2 flex rounded-xl border border-line bg-card p-0.5 text-[13px]" role="tablist">
          {[false, true].map((t) => (
            <button
              key={String(t)}
              role="tab"
              aria-selected={trashed === t}
              onClick={() => {
                setTrashed(t);
                setPicked(new Set());
              }}
              className={cx('rounded px-3 py-1', trashed === t ? 'bg-hover font-medium' : 'text-muted-foreground')}
            >
              {t ? 'Trash' : 'All files'}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setTerm(q.trim());
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names, press Enter" className="w-64" />
        </form>
        <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="h-9 rounded-xl border border-line bg-card px-2.5 text-[13px]" aria-label="Owner">
          <option value="">Everyone</option>
          {people.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {trashed && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button className="text-danger" disabled={!picked.size} onClick={() => setConfirm({ kind: 'delete' })}>
              <Trash2 size={14} /> Delete forever{picked.size ? ` (${picked.size})` : ''}
            </Button>
            <Button disabled={!ownerId} onClick={() => setConfirm({ kind: 'owner' })} title={ownerId ? undefined : 'Choose a person first'}>
              Empty trash for this person
            </Button>
            <Button onClick={() => setConfirm({ kind: 'older' })}>Purge older than…</Button>
          </div>
        )}
      </div>
      {files.isLoading ? (
        <Spinner />
      ) : !files.data?.length ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-[13px] text-muted-foreground">{trashed ? 'Nothing in anyone’s trash.' : 'No files match.'}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-left text-[12px] text-muted-foreground">
              <tr>
                {trashed && <th className="w-8 px-3 py-2" />}
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Owner</th>
                <th className="px-3 py-2 font-medium">{trashed ? 'Was in' : 'Folder'}</th>
                <th className="px-3 py-2 font-medium">{trashed ? 'Trashed' : 'Modified'}</th>
                <th className="px-3 py-2 text-right font-medium">Size</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {files.data.map((f) => (
                <tr key={f.id} className="border-b border-line last:border-0">
                  {trashed && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${f.name}`}
                        checked={picked.has(f.id)}
                        onChange={() =>
                          setPicked((s) => {
                            const n = new Set(s);
                            if (n.has(f.id)) n.delete(f.id);
                            else n.add(f.id);
                            return n;
                          })
                        }
                        className="accent-[var(--primary)]"
                      />
                    </td>
                  )}
                  <td className="max-w-72 px-3 py-2">
                    <span className="flex items-center gap-2">
                      <FileIcon item={f} size={16} />
                      <span className="truncate">{f.name}</span>
                      <ScanChip status={f.scanStatus} />
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{f.ownerName}</td>
                  <td className="max-w-40 truncate px-3 py-2 text-muted-foreground">{f.parentName}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground tabular">{when(trashed ? f.trashedAt! : f.updatedAt)}</td>
                  <td className="px-3 py-2 text-right text-muted-foreground tabular">{f.type === 'file' ? bytes(f.size) : '—'}</td>
                  <td className="px-3 py-2 text-right">
                    <button className="text-[12px] text-primary hover:underline" onClick={() => setActivity({ id: f.id, name: f.name })}>
                      Activity
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {activity && <ActivityDialog item={activity} onClose={() => setActivity(null)} />}
      {confirm && (
        <PurgeDialog
          kind={confirm.kind}
          count={picked.size}
          ownerName={people.data?.find((p) => p.id === ownerId)?.name ?? ''}
          onClose={() => setConfirm(null)}
          onConfirm={async (days) => {
            try {
              const r =
                confirm.kind === 'delete' ? await api.adminDelete([...picked]) : confirm.kind === 'owner' ? await api.adminPurge({ ownerId }) : await api.adminPurge({ olderThanDays: days });
              toast(`Deleted ${r.deleted} item${r.deleted === 1 ? '' : 's'}`);
              refresh();
              setConfirm(null);
            } catch (e) {
              toast(errText(e), 'error');
            }
          }}
        />
      )}
    </div>
  );
}

/** Deleting for good needs typing a word, as in mds_drive. */
function PurgeDialog({ kind, count, ownerName, onClose, onConfirm }: { kind: 'delete' | 'owner' | 'older'; count: number; ownerName: string; onClose: () => void; onConfirm: (days?: number) => void }) {
  const [typed, setTyped] = useState('');
  const [days, setDays] = useState('30');
  const word = kind === 'owner' ? ownerName : 'DELETE';
  return (
    <Dialog
      title={kind === 'delete' ? `Delete ${count} item${count === 1 ? '' : 's'} forever?` : kind === 'owner' ? `Empty ${ownerName}’s trash?` : 'Purge old trash?'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={typed !== word || (kind === 'older' && !(Number(days) >= 0))} onClick={() => onConfirm(Number(days))}>
            Delete forever
          </Button>
        </>
      }
    >
      {kind === 'older' && (
        <label className="mb-3 block text-[12px] text-muted-foreground">
          Older than (days)
          <Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} className="mt-1 w-28" />
        </label>
      )}
      <p className="mb-2 text-[13px] text-muted-foreground">This cannot be undone. Shared copies disappear for everyone. Type {kind === 'owner' ? 'their name' : 'DELETE'} to confirm.</p>
      <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={word} />
    </Dialog>
  );
}
