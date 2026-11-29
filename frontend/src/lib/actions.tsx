import { copyText } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Copy, Download, ExternalLink, FileUp, Sheet, HardDrive, History, Lock, FolderInput, Info, KeyRound, Link as LinkIcon, Palette, Pencil, RotateCcw, Share2, ShieldCheck, Star, StarOff, Trash2, UserRoundCog } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { api, download, type Item, type Role, type User } from '../api/drive';
import { ConfirmDialog, LinkDialog, MoveDialog, NameDialog, ShareDialog, errText, itemsLabel } from '../components/dialogs';
import { Preview } from '../components/Preview';
import { ShortcutsDialog } from '../components/Shortcuts';
import { RequestAccessDialog, RulesDialog, ShareLinkDialog, TransferDialog } from '../components/security';
import { ActivityDialog, PoolDialog } from '../components/admin';
import { FolderColorDialog } from '../components/folder-color';
import { MakeVaultDialog, replaceVaultFile } from '../components/vault';
import { useToast, type MenuItem } from '../components/ui';

/**
 * Everything you can do to items, in one place: the file list, the details panel, the command
 * box and the viewer all call these, so they behave the same everywhere.
 */
type Ask =
  | { kind: 'rename' | 'color'; item: Item }
  | { kind: 'move' | 'share' | 'trash' | 'delete'; items: Item[] }
  | { kind: 'empty' }
  | { kind: 'folder' | 'link' | 'doc' | 'sheet'; parentId: string | null; label: string }
  | { kind: 'shortcuts' }
  | { kind: 'shareLink' | 'transfer' | 'rules' | 'request' | 'activity' | 'makeVault' | 'pool'; item: Item };

interface Actions {
  open: (item: Item, siblings?: Item[]) => void;
  download: (items: Item[]) => void;
  star: (items: Item[], on: boolean) => void;
  restore: (items: Item[]) => void;
  copyLink: (item: Item) => void;
  ask: (a: Ask) => void;
  detailsId: string | null;
  showDetails: (id: string | null) => void;
  /** The ••• / right-click menu for one item. */
  menuFor: (item: Item, ctx: { trash?: boolean; folderRole?: Role }) => (MenuItem | 'sep')[];
  refresh: () => void;
}

const Ctx = createContext<Actions | null>(null);
export const useActions = () => useContext(Ctx)!;

export const appLink = (item: Pick<Item, 'id' | 'type'>) =>
  `${window.location.origin}/${item.type === 'folder' ? 'folder' : item.type === 'doc' ? 'doc' : item.type === 'sheet' ? 'sheet' : 'file'}/${item.id}`;

export function ActionsProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [asking, setAsking] = useState<Ask | null>(null);
  const [preview, setPreview] = useState<{ files: Item[]; index: number } | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('drive:details');
    } catch {
      return null;
    }
  });

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['list'] });
    void qc.invalidateQueries({ queryKey: ['usage'] });
    void qc.invalidateQueries({ queryKey: ['details'] });
  }, [qc]);

  const showDetails = useCallback((id: string | null) => {
    setDetailsId(id);
    try {
      if (id) sessionStorage.setItem('drive:details', id);
      else sessionStorage.removeItem('drive:details');
    } catch {
      /* ignore */
    }
  }, []);

  /** Runs one call per item; reports the first failure. */
  const each = useCallback(
    async (items: Item[], work: (i: Item) => Promise<unknown>, done: string) => {
      const failed: string[] = [];
      for (const i of items) await work(i).catch((e) => failed.push(`${i.name}: ${errText(e)}`));
      refresh();
      if (failed.length) toast(failed[0]! + (failed.length > 1 ? ` (+${failed.length - 1} more)` : ''), 'error');
      else toast(done);
    },
    [refresh, toast],
  );

  const actions = useMemo<Actions>(() => {
    const open: Actions['open'] = (item, siblings) => {
      if (item.type === 'folder') return void navigate({ to: '/folder/$folderId', params: { folderId: item.id } });
      if (item.type === 'doc') return void navigate({ to: '/doc/$docId', params: { docId: item.id } });
      if (item.type === 'sheet') return void navigate({ to: '/sheet/$sheetId', params: { sheetId: item.id } });
      if (item.type === 'link') {
        // Opened right away (a pop-up after a wait would be blocked); the visit is recorded alongside.
        if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
        void api.openLink(item.id).then(() => qc.invalidateQueries({ queryKey: ['list', 'recent'] }));
        return;
      }
      const files = (siblings ?? [item]).filter((i) => i.type === 'file');
      setPreview({ files, index: Math.max(0, files.findIndex((f) => f.id === item.id)) });
    };
    const dl: Actions['download'] = (items) => {
      if (items.length === 1 && (items[0]!.type === 'doc' || items[0]!.type === 'sheet')) {
        void import('../editors/exporters').then((m) => m.exportItem(items[0]!)).catch((e) => toast(errText(e), 'error'));
        return;
      }
      download(items).catch((e) => toast(errText(e), 'error'));
      if (items.length > 1 || items[0]?.type === 'folder') toast('Preparing the zip…');
    };
    const star: Actions['star'] = (items, on) => void each(items, (i) => api.star(i.id, on), on ? 'Starred' : 'Star removed');
    const restore: Actions['restore'] = (items) => void each(items, (i) => api.restore(i.id), `Restored ${itemsLabel(items)}`);
    const copyLink: Actions['copyLink'] = (item) => {
      copyText(appLink(item)).then(
        () => toast('Link copied. It works only for people with access.'),
        () => toast('Could not copy the link', 'error'),
      );
    };
    const menuFor: Actions['menuFor'] = (item, ctx) => {
      if (ctx.trash) {
        return [
          { label: 'Restore', icon: <RotateCcw size={15} />, onSelect: () => restore([item]) },
          'sep',
          { label: 'Delete forever', icon: <Trash2 size={15} />, danger: true, onSelect: () => setAsking({ kind: 'delete', items: [item] }) },
        ];
      }
      const me = qc.getQueryData<User>(['me']);
      // Abilities come with each item; without them (older answers) fall back to ownership.
      const caps = item.caps ?? { edit: true, download: true, print: true, share: item.ownerId === me?.id || ctx.folderRole === 'owner', link: false };
      const policy = 'Not allowed by policy';
      const viewable = item.type === 'file' && !item.vaultId && /^(application\/pdf|image\/|text\/(plain|markdown))/.test(item.mimeType ?? '');
      const vaultFile = item.type === 'file' && !!item.vaultId;
      const replace = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.onchange = () => {
          const f = input.files?.[0];
          if (f)
            replaceVaultFile(item, f).then(
              () => {
                refresh();
                toast('New version saved (encrypted)');
              },
              (e: Error) => toast(e.message, 'error'),
            );
        };
        input.click();
      };
      return [
        { label: item.type === 'link' ? 'Open link' : 'Open', icon: <ExternalLink size={15} />, onSelect: () => open(item) },
        ...(item.type !== 'link'
          ? [
              {
                label: item.type === 'folder' ? 'Download as zip' : item.type === 'doc' ? 'Download as Word' : item.type === 'sheet' ? 'Download as Excel' : 'Download',
                icon: <Download size={15} />,
                disabled: !caps.download,
                hint: policy,
                onSelect: () => dl([item]),
              },
            ]
          : []),
        ...(item.type === 'file' && /\.(xlsx|xlsm|csv|tsv)$/i.test(item.name) && !item.vaultId
          ? [
              {
                label: 'Open as spreadsheet',
                icon: <Sheet size={15} />,
                disabled: !caps.download,
                hint: policy,
                onSelect: () => {
                  toast('Opening as a spreadsheet…');
                  void import('../editors/exporters')
                    .then((m) => m.openAsSpreadsheet(item))
                    .then((sid) => {
                      refresh();
                      void navigate({ to: '/sheet/$sheetId', params: { sheetId: sid } });
                    })
                    .catch((e) => toast(errText(e), 'error'));
                },
              },
            ]
          : []),
        { label: 'Details', icon: <Info size={15} />, onSelect: () => showDetails(item.id) },
        { label: 'Copy link', icon: <Copy size={15} />, onSelect: () => copyLink(item) },
        'sep',
        { label: 'Share', icon: <Share2 size={15} />, disabled: !caps.share, hint: policy, onSelect: () => setAsking({ kind: 'share', items: [item] }) },
        ...(viewable && caps.link ? [{ label: 'Share link…', icon: <LinkIcon size={15} />, onSelect: () => setAsking({ kind: 'shareLink', item }) }] : []),
        { label: item.starred ? 'Remove star' : 'Add star', icon: item.starred ? <StarOff size={15} /> : <Star size={15} />, onSelect: () => star([item], !item.starred) },
        { label: 'Rename', icon: <Pencil size={15} />, disabled: !caps.edit, hint: policy, onSelect: () => setAsking({ kind: 'rename', item }) },
        ...(item.type === 'folder' ? [{ label: 'Change colour…', icon: <Palette size={15} />, disabled: !caps.edit, hint: policy, onSelect: () => setAsking({ kind: 'color', item }) }] : []),
        {
          label: 'Move to…',
          icon: <FolderInput size={15} />,
          disabled: !caps.edit || vaultFile,
          hint: vaultFile ? 'Files cannot be moved in or out of a vault' : policy,
          onSelect: () => setAsking({ kind: 'move', items: [item] }),
        },
        ...(vaultFile && caps.edit ? [{ label: 'Replace with a new version…', icon: <FileUp size={15} />, onSelect: replace }] : []),
        ...(item.type === 'folder' && !item.vaultId && item.ownerId === me?.id && caps.download
          ? [{ label: 'Make this folder a vault…', icon: <Lock size={15} />, onSelect: () => setAsking({ kind: 'makeVault', item }) }]
          : []),
        ...(item.role === 'viewer' ? [{ label: 'Request edit access', icon: <KeyRound size={15} />, onSelect: () => setAsking({ kind: 'request', item }) }] : []),
        ...(item.ownerId === me?.id || me?.role === 'admin'
          ? [{ label: 'Transfer ownership…', icon: <UserRoundCog size={15} />, onSelect: () => setAsking({ kind: 'transfer', item }) }]
          : []),
        ...(me?.role === 'admin'
          ? [
              { label: 'Activity', icon: <History size={15} />, onSelect: () => setAsking({ kind: 'activity', item }) },
              ...(item.type === 'folder' ? [{ label: 'Storage pool…', icon: <HardDrive size={15} />, onSelect: () => setAsking({ kind: 'pool', item }) }] : []),
              { label: 'Access rules…', icon: <ShieldCheck size={15} />, onSelect: () => setAsking({ kind: 'rules', item }) },
            ]
          : []),
        'sep',
        { label: 'Move to trash', icon: <Trash2 size={15} />, danger: true, disabled: !caps.edit, hint: policy, onSelect: () => setAsking({ kind: 'trash', items: [item] }) },
      ];
    };
    return { open, download: dl, star, restore, copyLink, ask: setAsking, detailsId, showDetails, menuFor, refresh };
  }, [navigate, qc, toast, each, detailsId, showDetails, refresh]);

  const close = () => setAsking(null);
  const a = asking;
  const hasFolder = (items: Item[]) => items.some((i) => i.type === 'folder');

  return (
    <Ctx.Provider value={actions}>
      {children}
      {preview && preview.files[preview.index] && (
        <Preview files={preview.files} index={preview.index} onIndex={(index) => setPreview({ ...preview, index })} onClose={() => setPreview(null)} />
      )}
      {a?.kind === 'rename' && (
        <NameDialog
          title="Rename"
          initial={a.item.name}
          action="Save"
          onClose={close}
          onSave={async (name) => {
            await api.rename(a.item.id, name);
            refresh();
          }}
        />
      )}
      {a?.kind === 'folder' && (
        <NameDialog
          title={`New folder in ${a.label}`}
          initial="Untitled folder"
          action="Create"
          onClose={close}
          onSave={async (name) => {
            await api.createFolder(name, a.parentId);
            refresh();
            toast('Folder created');
          }}
        />
      )}
      {(a?.kind === 'doc' || a?.kind === 'sheet') && (
        <NameDialog
          title={`New ${a.kind === 'doc' ? 'document' : 'spreadsheet'} in ${a.label}`}
          initial={a.kind === 'doc' ? 'Untitled document' : 'Untitled spreadsheet'}
          action="Create"
          onClose={close}
          onSave={async (name) => {
            const node = a.kind === 'doc' ? await api.createDoc(name, a.parentId) : await api.createSheet(name, a.parentId);
            refresh();
            if (a.kind === 'doc') void navigate({ to: '/doc/$docId', params: { docId: node.id } });
            else void navigate({ to: '/sheet/$sheetId', params: { sheetId: node.id } });
          }}
        />
      )}
      {a?.kind === 'link' && (
        <LinkDialog
          label={a.label}
          onClose={close}
          onSave={async (name, url) => {
            await api.createLink(name, url, a.parentId);
            refresh();
            toast('Link saved');
          }}
        />
      )}
      {a?.kind === 'color' && <FolderColorDialog item={a.item} onClose={close} onDone={refresh} />}
      {a?.kind === 'move' && <MoveDialog items={a.items} onClose={close} />}
      {a?.kind === 'share' && <ShareDialog items={a.items} onClose={close} />}
      {a?.kind === 'trash' && (
        <ConfirmDialog
          title="Move to trash?"
          body={`${itemsLabel(a.items)}${hasFolder(a.items) ? ' and everything inside' : ''} ${a.items.length === 1 ? 'goes' : 'go'} to the trash. The owner can restore ${a.items.length === 1 ? 'it' : 'them'} for 30 days.`}
          action="Move to trash"
          danger
          onClose={close}
          onConfirm={() => each(a.items, (i) => api.trash(i.id), 'Moved to trash')}
        />
      )}
      {a?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete forever?"
          body={`${itemsLabel(a.items)}${hasFolder(a.items) ? ' and everything inside' : ''} will be deleted for good, also for people it was shared with. This cannot be undone.`}
          action="Delete forever"
          danger
          onClose={close}
          onConfirm={() => each(a.items, (i) => api.deleteForever(i.id), 'Deleted')}
        />
      )}
      {a?.kind === 'empty' && (
        <ConfirmDialog
          title="Empty trash?"
          body="Everything in the trash that you own will be deleted for good. This cannot be undone."
          action="Empty trash"
          danger
          onClose={close}
          onConfirm={async () => {
            const r = await api.emptyTrash();
            refresh();
            toast(`Deleted ${r.deleted} item${r.deleted === 1 ? '' : 's'}`);
          }}
        />
      )}
      {a?.kind === 'shortcuts' && <ShortcutsDialog onClose={close} />}
      {a?.kind === 'shareLink' && <ShareLinkDialog item={a.item} onClose={close} />}
      {a?.kind === 'transfer' && <TransferDialog item={a.item} onClose={close} />}
      {a?.kind === 'rules' && <RulesDialog item={a.item} onClose={close} />}
      {a?.kind === 'request' && <RequestAccessDialog item={a.item} onClose={close} />}
      {a?.kind === 'activity' && <ActivityDialog item={a.item} onClose={close} />}
      {a?.kind === 'makeVault' && <MakeVaultDialog item={a.item} onClose={close} />}
      {a?.kind === 'pool' && <PoolDialog item={a.item} onClose={close} />}
    </Ctx.Provider>
  );
}
