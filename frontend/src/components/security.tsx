import { copyText } from '@/lib/utils';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Mail, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api, CAPS, type Cap, type Item, type RoleName, type RulesView, type User, type Watermark as WM } from '../api/drive';
import { appLink } from '../lib/actions';
import { when } from '../lib/format';
import { Avatar, errText } from './dialogs';
import { Button, Dialog, Input, Spinner, cx, useToast } from './ui';

// ---------- watermark ----------

/**
 * Faint diagonal text over a file: name, contact, date and time, document code. It does not
 * block clicks. A screenshot or photo of the screen then shows who took it and when.
 */
export function Watermark({ wm, extra }: { wm: WM | { name: string; contact: string; code: string }; extra?: string }) {
  const url = useMemo(() => {
    const stamp = new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const lines = [wm.name, wm.contact, `${stamp} · ${wm.code}`, extra].filter(Boolean) as string[];
    const esc = (t: string) => t.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[ch]!);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="220"><g transform="rotate(-28 180 110)" font-family="system-ui,sans-serif" font-size="14" fill="rgba(110,110,110,0.28)" text-anchor="middle">${lines
      .map((l, i) => `<text x="180" y="${90 + i * 20}">${esc(l)}</text>`)
      .join('')}</g></svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }, [wm.name, wm.contact, wm.code, extra]);
  return <div aria-hidden className="pointer-events-none absolute inset-0 z-10 print:fixed" style={{ backgroundImage: url, backgroundRepeat: 'repeat' }} />;
}

// ---------- external view links ----------

export function ShareLinkDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const links = useQuery({ queryKey: ['ext-links', item.id], queryFn: () => api.externalLinks(item.id) });
  const [label, setLabel] = useState('');
  const [days, setDays] = useState<1 | 7 | 14 | 30>(7);
  const [maxOpens, setMaxOpens] = useState('');
  const [emails, setEmails] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.createExternalLink(item.id, {
        label,
        days,
        maxOpens: maxOpens ? Math.max(1, Number(maxOpens)) : null,
        emails: emails.split(/[\s,;]+/).filter(Boolean),
      });
      setMade(`${window.location.origin}/x/${r.token}`);
      void qc.invalidateQueries({ queryKey: ['ext-links', item.id] });
    } catch (e) {
      setError(errText(e));
    }
    setBusy(false);
  };

  return (
    <Dialog wide title={`Share link to “${item.name}”`} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <p className="mb-3 text-[13px] text-muted-foreground">Someone outside the company can view this file in the browser, without an account, until the link expires. No download or print; it carries a watermark.</p>
      {made ? (
        <div className="mb-4 rounded-md border border-primary/40 bg-primary-soft p-3">
          <p className="mb-2 text-[12px] text-primary">Copy the link now. It is shown only once.</p>
          <div className="flex gap-2">
            <Input readOnly value={made} onFocus={(e) => e.currentTarget.select()} />
            <Button
              variant="primary"
              onClick={() => copyText(made).then(() => toast('Link copied'), () => toast('Could not copy', 'error'))}
            >
              <Copy size={14} /> Copy link
            </Button>
          </div>
          <button className="mt-2 text-[12px] text-primary hover:underline" onClick={() => setMade(null)}>
            Make another link
          </button>
        </div>
      ) : (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <label className="col-span-2 text-[12px] text-muted-foreground">
            Label (optional)
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="For the auditors" className="mt-1" />
          </label>
          <label className="text-[12px] text-muted-foreground">
            Expires in
            <select value={days} onChange={(e) => setDays(Number(e.target.value) as 1 | 7 | 14 | 30)} className="mt-1 h-9 w-full rounded-xl border border-line bg-card px-2.5 text-[13px] text-ink">
              <option value={1}>1 day</option>
              <option value={7}>7 days</option>
              <option value={14}>14 days</option>
              <option value={30}>30 days</option>
            </select>
          </label>
          <label className="text-[12px] text-muted-foreground">
            Maximum opens (optional)
            <Input inputMode="numeric" value={maxOpens} onChange={(e) => setMaxOpens(e.target.value.replace(/\D/g, ''))} placeholder="No limit" className="mt-1" />
          </label>
          <label className="col-span-2 text-[12px] text-muted-foreground">
            Only these email addresses (optional)
            <Input value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@company.com, other@firm.in" className="mt-1" />
          </label>
          {error && <p className="col-span-2 text-[13px] text-danger">{error}</p>}
          <div className="col-span-2">
            <Button variant="primary" disabled={busy} onClick={create}>
              Create link
            </Button>
          </div>
        </div>
      )}
      <h3 className="mb-1 text-[12px] font-medium text-muted-foreground">Links</h3>
      {links.isLoading ? (
        <Spinner />
      ) : !links.data?.length ? (
        <p className="text-[13px] text-muted-foreground">No links yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {links.data.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{l.label || 'Link'}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {l.opens} open{l.opens === 1 ? '' : 's'}
                  {l.maxOpens ? ` of ${l.maxOpens}` : ''} · expires {when(l.expiresAt)}
                  {l.allowedEmails.length ? ` · ${l.allowedEmails.length} email${l.allowedEmails.length === 1 ? '' : 's'}` : ''}
                </span>
              </span>
              <LinkStatus status={l.status} />
              {l.status === 'active' && (
                <Button
                  variant="ghost"
                  className="text-danger"
                  onClick={async () => {
                    await api.revokeExternalLink(l.id).catch((e) => toast(errText(e), 'error'));
                    void qc.invalidateQueries({ queryKey: ['ext-links', item.id] });
                  }}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function LinkStatus({ status }: { status: string }) {
  return (
    <span className={cx('rounded px-1.5 py-0.5 text-[12px] font-medium', status === 'active' ? 'bg-primary-soft text-primary' : 'bg-hover text-muted-foreground')}>
      {status === 'active' ? 'Active' : status === 'used up' ? 'Used up' : status[0]!.toUpperCase() + status.slice(1)}
    </span>
  );
}

// ---------- transfer ownership ----------

export function TransferDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [to, setTo] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const found = useQuery({ queryKey: ['people', q], queryFn: () => api.findPeople(q), enabled: q.trim().length >= 2 && !to });
  return (
    <Dialog
      title={`Give “${item.name}” to someone else`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!to || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.transfer(item.id, to!.id);
                void qc.invalidateQueries({ queryKey: ['list'] });
                void qc.invalidateQueries({ queryKey: ['details'] });
                toast(`${to!.name} is now the owner`);
                onClose();
              } catch (e) {
                toast(errText(e), 'error');
                setBusy(false);
              }
            }}
          >
            Transfer
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted-foreground">The new owner can share, restore and delete it. You keep edit access.{item.type === 'folder' ? ' What you own inside the folder moves too.' : ''}</p>
      {to ? (
        <div className="flex items-center gap-3 rounded-md border border-line p-2">
          <Avatar name={to.name} />
          <span className="flex-1 text-[13px]">
            {to.name}
            <span className="block text-[12px] text-muted-foreground">{to.phone}</span>
          </span>
          <Button variant="ghost" onClick={() => setTo(null)}>
            Change
          </Button>
        </div>
      ) : (
        <div className="relative">
          <Input autoFocus placeholder="Name or phone number" value={q} onChange={(e) => setQ(e.target.value)} />
          {found.data && (
            <div className="mt-1 max-h-48 overflow-y-auto rounded-md border border-line">
              {found.data.map((u) => (
                <button key={u.id} onClick={() => setTo(u)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover">
                  <Avatar name={u.name} />
                  <span className="text-[13px]">
                    {u.name}
                    <span className="block text-[12px] text-muted-foreground">{u.phone}</span>
                  </span>
                </button>
              ))}
              {found.data.length === 0 && <p className="px-3 py-2 text-[13px] text-muted-foreground">No one found.</p>}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

// ---------- access rules ----------

const capLabel: Record<Cap, string> = { edit: 'Edit', download: 'Download', print: 'Print', share: 'Share', link: 'External links' };
const roles: RoleName[] = ['viewer', 'editor', 'owner'];
const roleLabel: Record<RoleName, string> = { viewer: 'Viewer', editor: 'Editor', owner: 'Owner' };

/** The rules table for the organisation (nodeId null) or one item, with a live preview. */
export function RulesEditor({ nodeId }: { nodeId: string | null }) {
  const toast = useToast();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['rules', nodeId], queryFn: () => api.rules(nodeId) });
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const found = useQuery({ queryKey: ['people', q], queryFn: () => api.findPeople(q), enabled: q.trim().length >= 2 });
  const people = useQuery({ queryKey: ['admin-users'], queryFn: api.adminUsers });

  const set = async (subjectType: 'role' | 'user', subject: string, capability: Cap, allow: boolean | null) => {
    try {
      const r = await api.setRule({ nodeId, subjectType, subject, capability, allow });
      qc.setQueryData<RulesView>(['rules', nodeId], r);
      void qc.invalidateQueries({ queryKey: ['list'] });
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  if (data.isLoading || !data.data) return <Spinner />;
  const rules = data.data.rules;
  const value = (type: 'role' | 'user', subject: string, cap: Cap) => {
    const r = rules.find((x) => x.subjectType === type && x.subject === subject && x.capability === cap);
    return r ? (r.allow ? 'allow' : 'deny') : 'inherit';
  };
  const userIds = [...new Set(rules.filter((r) => r.subjectType === 'user').map((r) => r.subject))];
  const nameOf = (id: string) => people.data?.find((p) => p.id === id)?.name ?? 'Someone';

  const row = (type: 'role' | 'user', subject: string, label: string) => (
    <tr key={`${type}:${subject}`} className="border-b border-line last:border-0">
      <td className="py-2 pr-3 text-[13px] whitespace-nowrap">{label}</td>
      {CAPS.map((cap) => (
        <td key={cap} className="px-1 py-2">
          <select
            aria-label={`${label}: ${capLabel[cap]}`}
            value={value(type, subject, cap)}
            onChange={(e) => void set(type, subject, cap, e.target.value === 'inherit' ? null : e.target.value === 'allow')}
            className={cx(
              'h-8 w-full min-w-[5.5rem] rounded-lg border bg-card px-1.5 text-[12px]',
              value(type, subject, cap) === 'allow' ? 'border-primary text-primary' : value(type, subject, cap) === 'deny' ? 'border-danger text-danger' : 'border-line text-muted-foreground',
            )}
          >
            <option value="inherit">Inherit</option>
            <option value="allow">Allow</option>
            <option value="deny">Deny</option>
          </select>
        </td>
      ))}
    </tr>
  );

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="text-left text-[12px] text-muted-foreground">
              <th className="pb-1 font-medium">Who</th>
              {CAPS.map((c) => (
                <th key={c} className="px-1 pb-1 font-medium">
                  {capLabel[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => row('role', r, roleLabel[r]))}
            {userIds.map((id) => row('user', id, nameOf(id)))}
          </tbody>
        </table>
      </div>
      {adding ? (
        <div className="relative mt-2 max-w-sm">
          <Input autoFocus placeholder="Add a rule for a person: name or phone" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)} />
          {found.data && (
            <div className="absolute top-10 right-0 left-0 z-10 max-h-48 overflow-y-auto rounded-2xl border border-line bg-popover shadow-pop">
              {found.data.map((u) => (
                <button
                  key={u.id}
                  className="block w-full px-3 py-2 text-left text-[13px] hover:bg-hover"
                  onClick={async () => {
                    // A first rule makes the row appear; it repeats the current result, so nothing changes yet.
                    await set('user', u.id, 'download', data.data!.effective.viewer.download);
                    setAdding(false);
                    setQ('');
                  }}
                >
                  {u.name} <span className="text-muted-foreground">{u.phone}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <button className="mt-2 inline-flex items-center gap-1 text-[13px] text-primary hover:underline" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add a rule for a person
        </button>
      )}

      <h4 className="mt-5 mb-1 text-[12px] font-medium text-muted-foreground">Result {nodeId ? 'here' : 'everywhere (unless a folder says otherwise)'}</h4>
      <table className="w-full text-[13px]">
        <tbody>
          {roles.map((r) => (
            <tr key={r} className="border-b border-line last:border-0">
              <td className="py-1.5 pr-3">{roleLabel[r]}</td>
              <td className="py-1.5 text-muted-foreground">
                {CAPS.filter((c) => data.data!.effective[r][c])
                  .map((c) => capLabel[c])
                  .join(', ') || 'View only'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {nodeId && data.data.inherited.length > 0 && (
        <p className="mt-2 text-[12px] text-muted-foreground">
          {data.data.inherited.length} rule{data.data.inherited.length === 1 ? '' : 's'} come from folders above this one; a rule set here wins over them.
        </p>
      )}
    </div>
  );
}

export function RulesDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  return (
    <Dialog wide="xl" title="Access rules" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <p className="mb-1 truncate text-[14px] font-medium" title={item.name}>
        {item.name}
      </p>
      <p className="mb-4 text-[13px] text-muted-foreground">
        What each role may do with this {item.type === 'folder' ? 'folder and everything inside it' : 'item'}. Inherit = use the folder above, or the organisation default.
      </p>
      <div className="-mx-1 min-w-0">
        <RulesEditor nodeId={item.id} />
      </div>
    </Dialog>
  );
}

// ---------- request access ----------

export function RequestAccessDialog({ item, onClose }: { item: Pick<Item, 'id' | 'name' | 'type'>; onClose: () => void }) {
  const toast = useToast();
  const shares = useQuery({ queryKey: ['shares', item.id], queryFn: () => api.shares(item.id) });
  const owner = shares.data?.owner;
  const text = `Hello${owner ? ` ${owner.name.split(' ')[0]}` : ''}, could you give me edit access to “${item.name}” in Drive? ${appLink(item)}`;
  return (
    <Dialog title="Request edit access" onClose={onClose} footer={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {shares.isLoading ? (
        <Spinner />
      ) : (
        <>
          <p className="mb-3 text-[13px] text-muted-foreground">Only the owner can give you edit access. Send them this request:</p>
          {owner && (
            <div className="mb-3 flex items-center gap-3">
              <Avatar name={owner.name} />
              <span className="text-[13px]">
                {owner.name}
                <span className="block text-[12px] text-muted-foreground">{[owner.phone, owner.email].filter(Boolean).join(' · ')}</span>
              </span>
            </div>
          )}
          <p className="mb-3 rounded-md bg-hover p-3 text-[13px]">{text}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => copyText(text).then(() => toast('Request copied'), () => toast('Could not copy', 'error'))}>
              <Copy size={14} /> Copy request
            </Button>
            {owner?.email && (
              <a
                className="inline-flex h-9 items-center gap-2 rounded-md border border-line px-3.5 text-[13px] font-medium hover:bg-hover"
                href={`mailto:${owner.email}?subject=${encodeURIComponent(`Edit access to ${item.name}`)}&body=${encodeURIComponent(text)}`}
              >
                <Mail size={14} /> Email the owner
              </a>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

