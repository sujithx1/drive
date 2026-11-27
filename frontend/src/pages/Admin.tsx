import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { api, type User } from '../api/drive';
import { Avatar } from '../components/dialogs';
import { PersonPanel } from '../components/admin';
import { MdsImportDialog } from '../components/people-admin';
import { Button, Dialog, Input, Spinner, cx, useToast } from '../components/ui';
import { bytes, when } from '../lib/format';

/** Admins: who uses Drive, who is admin, and whose access is off. */
export function Admin() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = qc.getQueryData<User>(['me']);
  const users = useQuery({ queryKey: ['admin-users'], queryFn: api.adminUsers });
  const [adding, setAdding] = useState(false);
  const [person, setPerson] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [filter, setFilter] = useState('');

  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: api.settings });
  const update = async (id: string, patch: { role?: 'admin' | 'user'; active?: boolean; quotaMb?: number | null; webdavEnabled?: boolean }) => {
    try {
      await api.updateUser(id, patch);
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const f = filter.trim().toLowerCase();
  const removedCount = (users.data ?? []).filter((u) => u.removedAt).length;
  const rows = (users.data ?? []).filter((u) => (showRemoved || !u.removedAt) && (!f || u.name.toLowerCase().includes(f) || (u.phone ?? '').includes(f)));

  return (
    <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-semibold tracking-tight">People</h1>
        <div className="ml-auto flex gap-2">
          <Input placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-44" />
          <Button onClick={() => setImporting(true)}>
            <Download size={15} /> Import from MDS
          </Button>
          <Button onClick={() => setAdding(true)}>
            <UserPlus size={15} /> Add person
          </Button>
        </div>
      </div>
      <p className="mb-4 max-w-2xl text-[13px] text-muted">
        Anyone with an active MDS staff account gets in on their first sign-in. Add a phone here to share with someone before they sign in. Turning access off stops them signing in; their files stay.
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-4 py-3 text-[13px]">
        <span className="font-medium">Default storage limit per person</span>
        <QuotaInput
          key={String(settings.data?.defaultQuotaMb)}
          value={settings.data?.defaultQuotaMb ?? null}
          placeholder="No limit"
          onSave={async (mb) => {
            try {
              await api.saveSettings({ defaultQuotaMb: mb });
              await qc.invalidateQueries({ queryKey: ['admin-settings'] });
              await qc.invalidateQueries({ queryKey: ['usage'] });
              toast('Saved');
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        />
        <span className="text-[12px] text-muted">A limit set for one person below wins. Files in the trash count.</span>
      </div>
      {users.isLoading ? (
        <Spinner />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-panel">
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-left text-[12px] text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Phone</th>
                <th className="px-4 py-2 font-medium">Last sign-in</th>
                <th className="px-4 py-2 font-medium">Storage</th>
                <th className="px-4 py-2 font-medium">Role</th>
                <th className="px-4 py-2 font-medium" title="Mapped drive (WebDAV): files without a watermark">
                  Mapped drive
                </th>
                <th className="px-4 py-2 font-medium">Access</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={cx('border-b border-line last:border-0', !u.active && 'text-muted')}>
                  <td className="px-4 py-2">
                    <button className="flex items-center gap-2.5 text-left hover:underline" onClick={() => setPerson(u.id)}>
                      <Avatar name={u.name} size={26} />
                      {u.name}
                      {u.id === me?.id && <span className="text-[12px] text-faint">(you)</span>}
                    </button>
                  </td>
                  <td className="px-4 py-2 tabular">{u.phone ?? '—'}</td>
                  <td className="px-4 py-2 tabular text-muted">{u.lastLoginAt ? when(u.lastLoginAt) : 'Never'}</td>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2">
                      <span className="w-16 text-[12px] text-muted tabular">{bytes(u.usedBytes)}</span>
                      <QuotaInput
                        key={String(u.quotaMb)}
                        value={u.quotaMb}
                        placeholder={settings.data?.defaultQuotaMb ? `Default` : 'No limit'}
                        small
                        onSave={(mb) => update(u.id, { quotaMb: mb })}
                      />
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <select
                      value={u.role}
                      disabled={u.id === me?.id}
                      onChange={(e) => update(u.id, { role: e.target.value as 'admin' | 'user' })}
                      className="h-8 rounded-md border border-line bg-panel px-2 text-[12px] disabled:opacity-60"
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  <td className="px-4 py-2">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={u.webdavEnabled} onChange={(e) => update(u.id, { webdavEnabled: e.target.checked })} className="accent-[var(--accent)]" />
                      {u.webdavEnabled ? 'On' : 'Off'}
                    </label>
                  </td>
                  <td className="px-4 py-2">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={u.active} disabled={u.id === me?.id} onChange={(e) => update(u.id, { active: e.target.checked })} className="accent-[var(--accent)]" />
                      {u.active ? 'On' : 'Off'}
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {removedCount > 0 && (
        <label className="mt-3 inline-flex items-center gap-2 text-[12px] text-muted">
          <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} className="accent-[var(--accent)]" />
          Show {removedCount} removed {removedCount === 1 ? 'person' : 'people'}
        </label>
      )}
      {adding && <AddPerson onClose={() => setAdding(false)} />}
      {importing && <MdsImportDialog onClose={() => setImporting(false)} />}
      {person && <PersonPanel userId={person} onClose={() => setPerson(null)} />}
    </div>
  );
}

function AddPerson({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await api.addUser(phone, name, role);
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Add person"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || phone.replace(/\D/g, '').length < 10} onClick={save}>
            Add
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="text-[12px] text-muted">
          Mobile number
          <Input autoFocus inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" className="mt-1" />
        </label>
        <label className="text-[12px] text-muted">
          Name
          <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
        </label>
        <label className="text-[12px] text-muted">
          Role
          <select value={role} onChange={(e) => setRole(e.target.value as 'user' | 'admin')} className="mt-1 h-9 w-full rounded-md border border-line bg-panel px-2 text-[13px] text-ink">
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        {error && <p className="text-[13px] text-danger">{error}</p>}
      </div>
    </Dialog>
  );
}

/** A storage limit in GB (stored as MB). Empty = no limit / the default. Saves on Enter or leaving the box. */
function QuotaInput({ value, placeholder, small, onSave }: { value: number | null; placeholder: string; small?: boolean; onSave: (mb: number | null) => void }) {
  const [text, setText] = useState(value ? String(+(value / 1024).toFixed(2)) : '');
  const save = () => {
    const gb = parseFloat(text);
    const mb = text.trim() === '' || !(gb > 0) ? null : Math.round(gb * 1024);
    if (mb !== value) onSave(mb);
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ''))}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        placeholder={placeholder}
        aria-label="Storage limit in GB"
        className={cx('rounded-md border border-line bg-panel px-2 text-right placeholder:text-faint focus:border-accent focus:outline-none', small ? 'h-8 w-20 text-[12px]' : 'h-9 w-24 text-[13px]')}
      />
      <span className="text-[12px] text-muted">GB</span>
    </span>
  );
}
