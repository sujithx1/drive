import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Download, X } from 'lucide-react';
import { useState } from 'react';
import { api, downloadWithSession, type Item } from '../api/drive';
import { bytes, fullDate, when } from '../lib/format';
import { AuditTable } from './AuditTable';
import { Avatar, errText } from './dialogs';
import { RemovePersonDialog } from './people-admin';
import { Button, Dialog, IconButton, Input, Spinner, useToast } from './ui';

/** Admins: who viewed, downloaded, printed or changed one item. */
export function ActivityDialog({ item, onClose }: { item: Pick<Item, 'id' | 'name'>; onClose: () => void }) {
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filter = { targetId: item.id, from: from || undefined, to: to || undefined };
  const rows = useQuery({ queryKey: ['audit', filter], queryFn: () => api.audit(filter) });
  return (
    <Dialog
      wide="xl"
      title={`Activity: ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => downloadWithSession(api.auditCsvUrl(filter), 'activity.csv').catch((e) => toast(errText(e), 'error'))}>
            <Download size={14} /> Export CSV
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="mb-3 flex gap-2">
        <label className="text-[12px] text-muted-foreground">
          From
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1" />
        </label>
        <label className="text-[12px] text-muted-foreground">
          To
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1" />
        </label>
      </div>
      <div className="max-h-[50vh] overflow-y-auto">{rows.isLoading ? <Spinner /> : <AuditTable rows={rows.data?.rows ?? []} />}</div>
    </Dialog>
  );
}

/** Admins: one person's profile, sign-ins and recent activity (side panel on People). */
export function PersonPanel({ userId, onClose }: { userId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const me = qc.getQueryData<{ id: string }>(['me']);
  const [removing, setRemoving] = useState(false);
  const d = useQuery({ queryKey: ['person', userId], queryFn: () => api.userDetail(userId) });
  const u = d.data?.user;
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-line bg-popover shadow-pop sm:my-3 sm:mr-3 sm:rounded-2xl sm:border" aria-label="Person details">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
        <span className="flex-1 text-[14px] font-medium">Person</span>
        <IconButton label="Close" onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      {d.isLoading || !u ? (
        <div className="p-4">
          <Spinner />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-4 flex items-center gap-3">
            <Avatar name={u.name} size={40} />
            <div>
              <p className="text-[16px] font-medium">{u.name}</p>
              <p className="text-[13px] text-muted-foreground">{[u.phone, u.email].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <dl className="mb-5 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-[13px]">
            <dt className="text-muted-foreground">Role</dt>
            <dd>{u.role === 'admin' ? 'Admin' : 'User'}</dd>
            <dt className="text-muted-foreground">Access</dt>
            <dd>{u.active ? 'On' : 'Off'}</dd>
            <dt className="text-muted-foreground">MDS account</dt>
            <dd>{u.mdsLinked ? 'Linked' : 'Not signed in yet'}</dd>
            <dt className="text-muted-foreground">Files</dt>
            <dd>
              {d.data!.files} · {bytes(d.data!.usedBytes)}
              {u.quotaMb ? ` of ${bytes(u.quotaMb * 1024 * 1024)}` : ''}
            </dd>
            <dt className="text-muted-foreground">Added</dt>
            <dd>{fullDate(u.createdAt)}</dd>
            <dt className="text-muted-foreground">Last sign-in</dt>
            <dd>{u.lastLoginAt ? fullDate(u.lastLoginAt) : 'Never'}</dd>
          </dl>

          <h3 className="mb-1 text-[12px] font-medium text-muted-foreground">Signed in on</h3>
          {d.data!.sessions.length === 0 ? (
            <p className="mb-5 text-[13px] text-muted-foreground">No active sign-ins.</p>
          ) : (
            <ul className="mb-5 divide-y divide-line">
              {d.data!.sessions.map((s) => (
                <li key={s.id} className="flex items-center gap-2 py-2 text-[13px]">
                  <span className="flex-1">
                    {s.device}
                    {s.personal && <span className="ml-1 text-[12px] text-muted-foreground">(personal)</span>}
                    <span className="block text-[12px] text-muted-foreground">
                      Last active {when(s.lastSeenAt)}
                      {s.ip ? ` · ${s.ip}` : ''}
                    </span>
                  </span>
                  <Button
                    variant="ghost"
                    className="text-danger"
                    onClick={async () => {
                      try {
                        await api.adminSignOut(s.id);
                        toast('Signed out on that device');
                        void qc.invalidateQueries({ queryKey: ['person', userId] });
                      } catch (e) {
                        toast(errText(e), 'error');
                      }
                    }}
                  >
                    Sign out
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {u.id !== me?.id && !u.name.startsWith('Removed person') && (
            <div className="mb-5">
              <Button variant="outline" className="text-danger" onClick={() => setRemoving(true)}>
                Remove for good…
              </Button>
            </div>
          )}
          {removing && (
            <RemovePersonDialog
              person={u}
              onClose={() => setRemoving(false)}
              onDone={() => {
                setRemoving(false);
                void qc.invalidateQueries({ queryKey: ['admin-users'] });
                onClose();
              }}
            />
          )}

          <div className="mb-1 flex items-center gap-3">
            <h3 className="text-[12px] font-medium text-muted-foreground">Recent activity</h3>
            <Link to="/admin/audit" search={{ actorId: userId, actorName: u.name } as never} className="text-[12px] text-primary hover:underline">
              Open in audit log
            </Link>
            <button
              className="text-[12px] text-primary hover:underline"
              onClick={() => downloadWithSession(api.auditCsvUrl({ actorId: userId }), 'activity.csv').catch((e) => toast(errText(e), 'error'))}
            >
              Export CSV
            </button>
          </div>
          <AuditTable rows={d.data!.activity} compact />
        </div>
      )}
    </aside>
  );
}

/** Admins: which storage pool new uploads in this folder go to. */
export function PoolDialog({ item, onClose }: { item: Pick<Item, 'id' | 'name'>; onClose: () => void }) {
  const toast = useToast();
  const pools = useQuery({ queryKey: ['pools'], queryFn: api.pools });
  const [pick, setPick] = useState<string>('');
  return (
    <Dialog
      title={`Storage pool: ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={async () => {
              try {
                await api.pinFolderPool(item.id, pick || null);
                toast(pick ? 'New uploads in this folder go to that pool' : 'This folder follows the default again');
                onClose();
              } catch (e) {
                toast(errText(e), 'error');
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted-foreground">New uploads in this folder (and its subfolders) go to the pool you choose. Files already here stay where they are; move whole pools on the Storage page.</p>
      {pools.isLoading ? (
        <Spinner />
      ) : (
        <select value={pick} onChange={(e) => setPick(e.target.value)} className="h-9 w-full rounded-xl border border-line bg-card px-2.5 text-[13px]">
          <option value="">Follow the default ({pools.data?.pools.find((p) => p.isDefault)?.name})</option>
          {pools.data?.pools.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </Dialog>
  );
}
