import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clearSession, setAdminConfirmHandler } from '../api/client';
import { api, type User } from '../api/drive';
import { bytes } from '../lib/format';
import { Avatar, errText } from './dialogs';
import { Button, Dialog, Input, Spinner, cx, useToast } from './ui';

/**
 * "Confirm administrator access": shown when a risky admin action needs it. MDS checks the
 * sign-in right now; admin changes then work for 15 minutes and the action goes through.
 */
export function AdminConfirmHost() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    setAdminConfirmHandler(
      () =>
        new Promise<boolean>((resolve) => {
          pending.current = resolve;
          setError('');
          setBusy(false);
          setOpen(true);
        }),
    );
  }, []);

  const finish = (ok: boolean) => {
    pending.current?.(ok);
    pending.current = null;
    setOpen(false);
  };

  if (!open) return null;
  return (
    <Dialog
      title="Confirm administrator access"
      onClose={() => finish(false)}
      footer={
        <>
          <Button variant="ghost" onClick={() => finish(false)}>
            Cancel
          </Button>
          {error.includes('Sign in again') ? (
            <Button
              variant="primary"
              onClick={() => {
                clearSession();
                window.location.assign(`/sign-in?r=${encodeURIComponent(window.location.pathname)}`);
              }}
            >
              Sign in again
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await api.adminVerify();
                  finish(true);
                } catch (e) {
                  setError(errText(e));
                  setBusy(false);
                }
              }}
            >
              <ShieldCheck size={15} /> {busy ? 'Checking with MDS…' : 'Confirm'}
            </Button>
          )}
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        This change needs a fresh check that it is really you. Drive asks MDS now whether your sign-in is still valid. Admin changes then work for 15 minutes without asking again. It is recorded in the audit log.
      </p>
      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

/** Admins: search the MDS user directory and add many people at once. */
export function MdsImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [picked, setPicked] = useState<Map<string, { mdsUserId: string; name: string; phone: string; email: string | null }>>(new Map());
  const [busy, setBusy] = useState(false);
  const dir = useQuery({ queryKey: ['mds-dir', term, page], queryFn: () => api.mdsDirectory(term, page), retry: false });

  return (
    <Dialog
      wide
      title="Import people from MDS"
      onClose={onClose}
      footer={
        <>
          <select value={role} onChange={(e) => setRole(e.target.value as 'user' | 'admin')} className="mr-auto h-9 rounded-xl border border-line bg-card px-2.5 text-[13px]" aria-label="Role for imported people">
            <option value="user">Import as users</option>
            <option value="admin">Import as admins</option>
          </select>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!picked.size || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.mdsImport([...picked.values()], role);
                toast(`Added ${r.created} ${r.created === 1 ? 'person' : 'people'}${r.skipped.length ? `, ${r.skipped.length} already here` : ''}`);
                void qc.invalidateQueries({ queryKey: ['admin-users'] });
                onClose();
              } catch (e) {
                toast(errText(e), 'error');
                setBusy(false);
              }
            }}
          >
            Import {picked.size || ''}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted-foreground">The search runs as you, in the MDS directory; MDS decides whether your account may list people. Customers, inactive accounts and people without a phone cannot be added.</p>
      <form
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setTerm(q.trim());
        }}
      >
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or phone, press Enter (empty = everyone)" />
        <Button>Search</Button>
      </form>
      <div className="h-80 overflow-y-auto rounded-md border border-line">
        {dir.isLoading ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : dir.error ? (
          <p className="p-4 text-[13px] text-danger">{(dir.error as Error).message}</p>
        ) : !dir.data?.people.length ? (
          <p className="p-4 text-[13px] text-muted-foreground">No one found.</p>
        ) : (
          dir.data.people.map((p) => {
            const on = picked.has(p.id);
            return (
              <label key={p.id} className={cx('flex items-center gap-3 border-b border-line px-3 py-2 last:border-0', p.importable ? 'cursor-pointer hover:bg-hover' : 'opacity-60')}>
                <input
                  type="checkbox"
                  disabled={!p.importable}
                  checked={on}
                  onChange={() =>
                    setPicked((m) => {
                      const n = new Map(m);
                      if (n.has(p.id)) n.delete(p.id);
                      else n.set(p.id, { mdsUserId: p.id, name: p.name, phone: p.phone!, email: p.email });
                      return n;
                    })
                  }
                  className="accent-[var(--primary)]"
                />
                <Avatar name={p.name || '?'} size={26} />
                <span className="min-w-0 flex-1 text-[13px]">
                  {p.name || 'No name'}
                  <span className="block text-[12px] text-muted-foreground">{[p.phone, p.email].filter(Boolean).join(' · ') || 'No phone'}</span>
                </span>
                <span className="text-[12px] text-muted-foreground">
                  {p.existing ? (p.existing.active ? 'Already added' : 'Added, access off') : p.userType === 'customer' ? 'Customer' : p.status !== 'active' ? 'Inactive' : !p.phone ? 'No phone' : ''}
                </span>
              </label>
            );
          })
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[12px] text-muted-foreground">
        <span>
          Page {page}
          {dir.data?.total ? ` · ${dir.data.total} in MDS` : ''}
          {picked.size ? ` · ${picked.size} chosen` : ''}
        </span>
        <span className="ml-auto flex gap-1">
          <Button variant="ghost" className="h-8" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button variant="ghost" className="h-8" disabled={(dir.data?.people.length ?? 0) < 50} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </span>
      </div>
    </Dialog>
  );
}

/** Admins: remove someone for good. Their files go to someone else first. */
export function RemovePersonDialog({ person, onClose, onDone }: { person: User; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const owned = useQuery({ queryKey: ['owned', person.id], queryFn: () => api.ownedBy(person.id) });
  const people = useQuery({ queryKey: ['admin-users'], queryFn: api.adminUsers });
  const [to, setTo] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const word = person.phone ?? person.name;
  const needsTo = (owned.data?.items ?? 0) > 0;
  return (
    <Dialog
      wide
      title={`Remove ${person.name} for good?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy || typed.trim() !== word || (needsTo && !to) || owned.isLoading}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.removeUser(person.id, needsTo ? to : null);
                toast(r.transferred ? `Removed. ${r.transferred} item(s) handed over.` : 'Removed');
                onDone();
              } catch (e) {
                toast(errText(e), 'error');
                setBusy(false);
              }
            }}
          >
            Remove for good
          </Button>
        </>
      }
    >
      <ul className="mb-4 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
        <li>Their name, phone and email are wiped. The audit log keeps what they did.</li>
        <li>Every sign-in, mapped drive password and API key of theirs stops working; what was shared with them is unshared.</li>
        <li>This cannot be undone. If they still have an MDS staff account they could sign in again as a new, empty person; to keep someone out, turn their access off instead.</li>
      </ul>
      {owned.isLoading ? (
        <Spinner />
      ) : needsTo ? (
        <label className="mb-3 block text-[12px] text-muted-foreground">
          They own {owned.data!.items} item(s) ({bytes(owned.data!.bytes)}). Give them to:
          <select value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block h-9 w-full rounded-xl border border-line bg-card px-2.5 text-[13px] text-ink">
            <option value="">Choose a person…</option>
            {people.data
              ?.filter((p) => p.id !== person.id && p.active && !p.removedAt)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.phone ? `(${p.phone})` : ''}
                </option>
              ))}
          </select>
        </label>
      ) : (
        <p className="mb-3 text-[13px] text-muted-foreground">They own no files.</p>
      )}
      <label className="block text-[12px] text-muted-foreground">
        Type {person.phone ? 'their phone number' : 'their name'} to confirm
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={word} className="mt-1" />
      </label>
    </Dialog>
  );
}
