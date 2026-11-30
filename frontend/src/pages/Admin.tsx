import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { api, type User } from '../api/drive';
import { Avatar } from '../components/dialogs';
import { Badge } from '../components/shadcn/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/shadcn/select';
import { Switch } from '../components/shadcn/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/shadcn/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/shadcn/tooltip';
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

  const live = (users.data ?? []).filter((u) => !u.removedAt);
  const admins = live.filter((u) => u.role === 'admin').length;
  const off = live.filter((u) => !u.active).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="text-[24px] leading-tight font-semibold">People</h1>
          <p className="mt-1 font-mono text-[12px] text-muted-foreground tabular">
            {live.length} {live.length === 1 ? 'person' : 'people'} · {admins} admin{admins === 1 ? '' : 's'} · {off} with access off
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Filter by name or phone" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-56 pl-8" />
          </div>
          <Button onClick={() => setImporting(true)}>
            <Download size={15} /> Import from MDS
          </Button>
          <Button variant="primary" onClick={() => setAdding(true)}>
            <UserPlus size={15} /> Add person
          </Button>
        </div>
      </div>

      <div className="mb-6 grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div>
          <h2 className="text-[14px] font-medium">Default storage limit per person</h2>
          <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-muted-foreground">
            A limit set for one person in the table wins. Files in the trash count. Anyone with an active MDS staff account gets in on their first sign-in; turning access off stops them signing in, and their files stay.
          </p>
        </div>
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
      </div>

      {users.isLoading ? (
        <Spinner />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card p-2">
          <Table className="text-[13px]">
            <TableHeader className="bg-muted/50">
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-10 pl-5 text-[12px] font-normal text-muted-foreground">Name</TableHead>
                <TableHead className="h-10 text-[12px] font-normal text-muted-foreground">Phone</TableHead>
                <TableHead className="h-10 text-[12px] font-normal text-muted-foreground">Last sign-in</TableHead>
                <TableHead className="h-10 text-[12px] font-normal text-muted-foreground">Storage</TableHead>
                <TableHead className="h-10 text-[12px] font-normal text-muted-foreground">Role</TableHead>
                <TableHead className="h-10 text-[12px] font-normal text-muted-foreground">
                  <Tooltip>
                    <TooltipTrigger className="cursor-help underline decoration-dotted underline-offset-4">Mapped drive</TooltipTrigger>
                    <TooltipContent>Open Drive as a network drive (WebDAV). Files open there without a watermark.</TooltipContent>
                  </Tooltip>
                </TableHead>
                <TableHead className="h-10 pr-5 text-[12px] font-normal text-muted-foreground">Access</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                    No one matches “{filter}”
                  </TableCell>
                </TableRow>
              )}
              {rows.map((u) => (
                <TableRow key={u.id} className={cx('h-14', !u.active && 'text-muted-foreground')}>
                  <TableCell className="pl-5">
                    <button className="group flex items-center gap-3 rounded-md text-left" onClick={() => setPerson(u.id)}>
                      <Avatar name={u.name} size={32} />
                      <span className="grid leading-tight">
                        <span className="flex items-center gap-2 font-medium group-hover:underline">
                          {u.name}
                          {u.id === me?.id && (
                            <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal">
                              You
                            </Badge>
                          )}
                        </span>
                        {u.removedAt && <span className="text-[12px] text-muted-foreground">Removed</span>}
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="font-mono text-[12px] text-muted-foreground tabular">{u.phone ?? '—'}</TableCell>
                  <TableCell className="text-muted-foreground tabular">{u.lastLoginAt ? when(u.lastLoginAt) : 'Never'}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <span className="w-16 font-mono text-[12px] text-muted-foreground tabular">{bytes(u.usedBytes)}</span>
                      <QuotaInput
                        key={String(u.quotaMb)}
                        value={u.quotaMb}
                        placeholder={settings.data?.defaultQuotaMb ? `Default` : 'No limit'}
                        small
                        onSave={(mb) => update(u.id, { quotaMb: mb })}
                      />
                    </span>
                  </TableCell>
                  <TableCell>
                    <Select value={u.role} disabled={u.id === me?.id} onValueChange={(v) => update(u.id, { role: v as 'admin' | 'user' })}>
                      <SelectTrigger size="sm" className="h-8 w-28 text-[12px]" aria-label={`Role of ${u.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="user">Member</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <Switch checked={u.webdavEnabled} onCheckedChange={(v) => update(u.id, { webdavEnabled: v })} aria-label={`Mapped drive for ${u.name}`} />
                      <span className={cx('text-[12px]', u.webdavEnabled ? 'text-foreground' : 'text-muted-foreground')}>{u.webdavEnabled ? 'On' : 'Off'}</span>
                    </label>
                  </TableCell>
                  <TableCell className="pr-5">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <Switch checked={u.active} disabled={u.id === me?.id} onCheckedChange={(v) => update(u.id, { active: v })} aria-label={`Drive access for ${u.name}`} />
                      <span className={cx('text-[12px]', u.active ? 'text-foreground' : 'text-muted-foreground')}>{u.active ? 'On' : 'Off'}</span>
                    </label>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {removedCount > 0 && (
        <label className="mt-3 inline-flex items-center gap-2 text-[12px] text-muted-foreground">
          <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} className="accent-[var(--primary)]" />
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
        <label className="text-[12px] text-muted-foreground">
          Mobile number
          <Input autoFocus inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" className="mt-1" />
        </label>
        <label className="text-[12px] text-muted-foreground">
          Name
          <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
        </label>
        <label className="text-[12px] text-muted-foreground">
          Role
          <select value={role} onChange={(e) => setRole(e.target.value as 'user' | 'admin')} className="mt-1 h-9 w-full rounded-xl border border-line bg-card px-2.5 text-[13px] text-ink">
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
        className={cx('rounded-xl border border-line bg-card px-2.5 text-right placeholder:text-faint focus:border-primary focus:outline-none', small ? 'h-8 w-20 text-[12px]' : 'h-9 w-24 text-[13px]')}
      />
      <span className="text-[12px] text-muted-foreground">GB</span>
    </span>
  );
}
