import { X } from 'lucide-react';
import { useState } from 'react';
import type { AuditRow } from '../api/drive';
import { fullDate, when } from '../lib/format';
import { Button, Dialog, cx } from './ui';

export const ACTION_LABEL: Record<string, string> = {
  view: 'Viewed',
  download: 'Downloaded',
  print: 'Printed',
  print_blocked: 'Print blocked',
  denied: 'Denied',
  share: 'Shared',
  unshare: 'Removed access',
  link_create: 'Made an external link',
  link_revoke: 'Revoked an external link',
  link_open: 'External link opened',
  transfer: 'Gave ownership',
  upload: 'Uploaded',
  folder_create: 'Made a folder',
  link_save: 'Saved a web link',
  rename: 'Renamed',
  move: 'Moved',
  trash: 'Moved to trash',
  restore: 'Restored',
  delete: 'Deleted forever',
  policy_change: 'Changed an access rule',
  settings_change: 'Changed settings',
  sign_in: 'Signed in',
  sign_out: 'Signed out',
  session_revoke: 'Signed a device out',
  user_add: 'Added a person',
  user_change: 'Changed a person',
  user_remove: 'Removed a person',
  admin_verify: 'Confirmed admin access',
  admin_delete: 'Admin deleted',
  admin_purge: 'Admin emptied trash',
  scan_blocked: 'Virus scanner blocked',
};

const warn = new Set(['denied', 'print_blocked', 'scan_blocked', 'delete', 'admin_delete', 'admin_purge', 'user_remove']);

/** A list of activity rows. Click one for its details. */
export function AuditTable({ rows, onActor, onTarget, compact }: { rows: AuditRow[]; onActor?: (id: string, name: string) => void; onTarget?: (id: string, name: string) => void; compact?: boolean }) {
  const [open, setOpen] = useState<AuditRow | null>(null);
  if (!rows.length) return <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted-foreground">Nothing recorded for this.</p>;
  return (
    <>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-[13px]">
          <thead className="border-b border-line text-left text-[12px] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">When</th>
              {!compact && <th className="px-3 py-2 font-medium">Who</th>}
              <th className="px-3 py-2 font-medium">What</th>
              <th className="px-3 py-2 font-medium">Item or person</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer border-b border-line last:border-0 hover:bg-hover">
                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground tabular" title={fullDate(r.at)}>
                  {when(r.at)}
                </td>
                {!compact && <td className="px-3 py-2 whitespace-nowrap">{r.actorName ?? (r.action === 'link_open' ? 'Outside visitor' : 'System')}</td>}
                <td className={cx('px-3 py-2 whitespace-nowrap', warn.has(r.action) && 'text-danger')}>{ACTION_LABEL[r.action] ?? r.action}</td>
                <td className="max-w-64 truncate px-3 py-2">{r.targetName ?? (r.details && 'items' in r.details ? `${String(r.details.items)} items` : '—')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <Dialog
          wide
          title={ACTION_LABEL[open.action] ?? open.action}
          onClose={() => setOpen(null)}
          footer={
            <>
              {onActor && open.actorId && (
                <Button
                  onClick={() => {
                    onActor(open.actorId!, open.actorName ?? '');
                    setOpen(null);
                  }}
                >
                  Only this person
                </Button>
              )}
              {onTarget && open.targetId && (
                <Button
                  onClick={() => {
                    onTarget(open.targetId!, open.targetName ?? '');
                    setOpen(null);
                  }}
                >
                  Only this item
                </Button>
              )}
              <Button variant="primary" onClick={() => setOpen(null)}>
                Close
              </Button>
            </>
          }
        >
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-[13px]">
            <dt className="text-muted-foreground">When</dt>
            <dd>{fullDate(open.at)}</dd>
            <dt className="text-muted-foreground">Who</dt>
            <dd>{open.actorName ?? (open.action === 'link_open' ? 'Outside visitor (external link)' : 'System')}</dd>
            <dt className="text-muted-foreground">Item or person</dt>
            <dd className="break-all">
              {open.targetName ?? '—'}
              {open.targetId && <span className="block text-[12px] text-faint">{open.targetId}</span>}
            </dd>
            {open.ip && (
              <>
                <dt className="text-muted-foreground">IP address</dt>
                <dd>{open.ip}</dd>
              </>
            )}
            {open.details && Object.keys(open.details).length > 0 && (
              <>
                <dt className="text-muted-foreground">Details</dt>
                <dd>
                  <pre className="overflow-x-auto rounded bg-hover p-2 font-mono text-[12px] whitespace-pre-wrap">{JSON.stringify(open.details, null, 2)}</pre>
                </dd>
              </>
            )}
          </dl>
        </Dialog>
      )}
    </>
  );
}

export function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft py-0.5 pr-1 pl-2.5 text-[12px] text-primary">
      {label}
      <button aria-label={`Remove filter ${label}`} onClick={onClear} className="rounded-full p-0.5 hover:bg-primary/15">
        <X size={12} />
      </button>
    </span>
  );
}
