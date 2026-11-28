import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Copy, Download, History, Info, MoreHorizontal, Printer, Save, Share2, Star, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Caps, type Item, type Role, type View } from '../api/drive';
import { Avatar, errText } from '../components/dialogs';
import { FileIcon } from '../components/FileIcon';
import { Button, IconButton, Menu, Spinner, cx, useToast, type MenuItem } from '../components/ui';
import { useActions } from '../lib/actions';
import { fullDate, when } from '../lib/format';
import type { SaveState } from './useContent';

/** The top of a document or spreadsheet: back, name, star, access, save state, people here, Share, menu. */
export function EditorTopBar({
  item,
  role,
  caps,
  root,
  path,
  state,
  savedAt,
  others,
  onSaveVersion,
  onHistory,
  onPrint,
  exports,
  extraMenu,
}: {
  item: Item;
  role: Role;
  caps: Caps;
  root: View;
  path: { id: string; name: string }[];
  state: SaveState;
  savedAt: string | null;
  others: { userId: string; name: string; editing: boolean }[];
  onSaveVersion: () => void;
  onHistory: () => void;
  onPrint: () => void;
  exports: MenuItem[];
  extraMenu?: (MenuItem | 'sep')[];
}) {
  const actions = useActions();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(item.name);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const parent = path.length > 1 ? path[path.length - 2]! : null;

  // Printing follows the access rules: only the page prints, or a notice when it is not allowed.
  const print = () => {
    if (!caps.print) {
      toast('Printing is not allowed by policy for this item', 'error');
      void api.printBlocked(item.id).catch(() => {});
      return;
    }
    void api.printed(item.id).catch(() => {});
    onPrint();
  };
  const printRef = useRef(print);
  printRef.current = print;
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('previewing');
    html.classList.toggle('no-print', !caps.print);
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        printRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      html.classList.remove('previewing', 'no-print');
      window.removeEventListener('keydown', onKey);
    };
  }, [caps.print]);
  const backTo = parent ? { to: '/folder/$folderId' as const, params: { folderId: parent.id } } : { to: root === 'shared' ? ('/shared' as const) : ('/my' as const) };
  const stateText: Record<SaveState, string> = {
    saved: savedAt ? `Saved ${when(savedAt)}` : 'Saved',
    dirty: 'Unsaved changes',
    saving: 'Saving…',
    offline: 'Not saved – retrying',
    conflict: 'Not saved',
    readonly: 'View only',
  };
  const rename = async () => {
    const n = name.trim();
    if (!n || n === item.name) return setName(item.name);
    try {
      await api.rename(item.id, n);
      void qc.invalidateQueries({ queryKey: ['content', item.id] });
      void qc.invalidateQueries({ queryKey: ['list'] });
    } catch (e) {
      toast(errText(e), 'error');
      setName(item.name);
    }
  };

  return (
    <header className="flex h-16 shrink-0 items-center gap-2 bg-background px-2 sm:px-4 print:hidden">
      <Link {...backTo} className="rounded-md p-2 text-muted-foreground hover:bg-hover hover:text-ink" aria-label={`Back to ${parent?.name ?? (root === 'shared' ? 'Shared with me' : 'My drive')}`}>
        <ArrowLeft size={18} />
      </Link>
      <FileIcon item={item} size={20} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          {caps.edit ? (
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') {
                  setName(item.name);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label="Name"
              style={{ width: `${Math.min(48, Math.max(8, name.length + 2))}ch` }}
              className="min-w-0 truncate rounded px-1 text-[16px] font-medium hover:bg-hover focus:bg-hover focus:outline-none"
            />
          ) : (
            <span className="truncate px-1 text-[16px] font-medium">{item.name}</span>
          )}
          <IconButton label={item.starred ? 'Remove star' : 'Add star'} className="size-7" onClick={() => actions.star([item], !item.starred)}>
            <Star size={15} className={item.starred ? 'fill-current text-[#c99a2e]' : ''} />
          </IconButton>
        </div>
        <div className="flex items-center gap-2 px-1 text-[12px] text-muted-foreground">
          <span className={cx(state === 'conflict' || state === 'offline' ? 'text-danger' : '')} title={savedAt ? fullDate(savedAt) : undefined}>
            {stateText[state]}
          </span>
          <span className="hidden sm:inline">· {role === 'owner' ? 'Owner' : role === 'editor' ? (caps.edit ? 'Editor' : 'View only') : 'Viewer'}</span>
        </div>
      </div>
      {others.length > 0 && (
        <div className="hidden items-center -space-x-1.5 sm:flex" title={others.map((o) => `${o.name}${o.editing ? ' (editing)' : ' (viewing)'}`).join(', ')}>
          {others.slice(0, 4).map((o) => (
            <span key={o.userId} className="rounded-full ring-2 ring-panel">
              <Avatar name={o.name} size={26} />
            </span>
          ))}
        </div>
      )}
      {caps.share && (
        <Button variant="primary" onClick={() => actions.ask({ kind: 'share', items: [item] })}>
          <Share2 size={15} />
          <span className="hidden sm:inline">Share</span>
        </Button>
      )}
      {!caps.share && role === 'viewer' && (
        <Button className="hidden sm:inline-flex" onClick={() => actions.ask({ kind: 'request', item })}>
          Request edit access
        </Button>
      )}
      <IconButton
        label="More actions"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.right - 220, y: r.bottom + 4 });
        }}
      >
        <MoreHorizontal size={18} />
      </IconButton>
      {menu && (
        <Menu
          at={menu}
          onClose={() => setMenu(null)}
          items={[
            ...(caps.edit ? [{ label: 'Save version', icon: <Save size={15} />, onSelect: onSaveVersion }] : []),
            { label: 'Version history', icon: <History size={15} />, onSelect: onHistory },
            'sep',
            ...exports.map((x) => ({ ...x, icon: x.icon ?? <Download size={15} />, disabled: x.disabled || !caps.download, hint: 'Not allowed by policy' })),
            { label: 'Print', icon: <Printer size={15} />, disabled: !caps.print, hint: 'Not allowed by policy', onSelect: print },
            'sep',
            ...(extraMenu ?? []),
            { label: 'Details', icon: <Info size={15} />, onSelect: () => actions.showDetails(item.id) },
            { label: 'Copy link', icon: <Copy size={15} />, onSelect: () => actions.copyLink(item) },
            { label: 'Open the folder', icon: <ArrowLeft size={15} />, onSelect: () => navigate(backTo) },
          ]}
        />
      )}
    </header>
  );
}

/** Saved versions: open one to look at it, restore it. */
export function VersionPanel({ id, canRestore, onClose, onPreview, onRestored }: { id: string; canRestore: boolean; onClose: () => void; onPreview?: (vid: string, name: string) => void; onRestored: (version: number) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ['versions', id], queryFn: () => api.versions(id) });
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <aside className="flex w-full flex-col border-l bg-card sm:w-80 print:hidden" aria-label="Version history">
      <div className="flex h-12 shrink-0 items-center border-b border-line px-4">
        <span className="flex-1 text-[14px] font-medium">Version history</span>
        <IconButton label="Close" onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      <div className="flex-1 overflow-y-auto">
        {list.isLoading ? (
          <div className="p-4">
            <Spinner />
          </div>
        ) : !list.data?.length ? (
          <p className="p-4 text-[13px] text-muted-foreground">No saved versions yet. Use ••• › Save version to keep a copy you can go back to.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((v) => (
              <li key={v.id} className="px-4 py-2.5 text-[13px]">
                <div className="font-medium">{v.name}</div>
                <div className="text-[12px] text-muted-foreground">
                  {fullDate(v.createdAt)}
                  {v.createdByName ? ` · ${v.createdByName}` : ''}
                </div>
                <div className="mt-1 flex gap-2">
                  {onPreview && (
                    <button className="text-[12px] text-primary hover:underline" onClick={() => onPreview(v.id, v.name)}>
                      Look at it
                    </button>
                  )}
                  {canRestore && (
                    <button
                      className="text-[12px] text-primary hover:underline disabled:opacity-50"
                      disabled={busy === v.id}
                      onClick={async () => {
                        setBusy(v.id);
                        try {
                          const r = await api.restoreVersion(id, v.id);
                          toast(`Restored “${v.name}”. What was there is kept as a version.`);
                          void qc.invalidateQueries({ queryKey: ['versions', id] });
                          onRestored(r.version);
                        } catch (e) {
                          toast(errText(e), 'error');
                        }
                        setBusy(null);
                      }}
                    >
                      Restore
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

export function ConflictBar({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 bg-danger-soft px-4 py-2 text-[13px] text-danger print:hidden">
      <span className="flex-1">{text} Your latest changes are not saved; copy anything you need first.</span>
      <Button variant="outline" className="h-8" onClick={() => window.location.reload()}>
        Reload now
      </Button>
    </div>
  );
}

export const EditorShell = ({ children }: { children: ReactNode }) => <div className="flex h-full flex-col">{children}</div>;

/** Saves a text/blob as a file in the browser. */
export function saveBlob(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
