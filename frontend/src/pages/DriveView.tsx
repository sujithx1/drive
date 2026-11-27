import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronDown, ChevronRight, Copy, FolderInput, FolderPlus, Info, LayoutGrid, List, Pencil, Search, Share2, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { api, type Item, type Listing, type User, type View } from '../api/drive';
import { useTarget } from '../components/AppShell';
import { FileList, type Layout } from '../components/FileList';
import { Button, IconButton, Menu, Spinner, cx, useToast } from '../components/ui';
import { useActions } from '../lib/actions';
import { addFolderUploads, addUploads, filesFromDrop } from '../lib/uploads';
import { VaultBanner } from '../components/vault';

type Where = { view: View } | { folderId: string } | { search: string };

const titles: Record<View, string> = { my: 'My drive', shared: 'Shared with me', recent: 'Recent', starred: 'Starred', trash: 'Trash' };
const empty: Record<View | 'folder' | 'search', { title: string; hint: string }> = {
  my: { title: 'Nothing here yet', hint: 'Upload files or create a folder. You can also drop files on this page.' },
  folder: { title: 'This folder is empty', hint: 'Drop files here or use New.' },
  shared: { title: 'Nothing shared with you', hint: 'When someone shares a file or folder with you, it shows up here.' },
  recent: { title: 'No recent files', hint: 'Files you open, and your own files that change, show up here.' },
  starred: { title: 'No starred items', hint: 'Star the files and folders you use most to find them quickly.' },
  trash: { title: 'Trash is empty', hint: 'Items in the trash are deleted for good after 30 days.' },
  search: { title: 'No matches', hint: 'Try another part of the name.' },
};

export const useLayout = (): [Layout, (l: Layout) => void] => {
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      return localStorage.getItem('drive:layout') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  return [
    layout,
    (l) => {
      setLayout(l);
      try {
        localStorage.setItem('drive:layout', l);
      } catch {
        /* ignore */
      }
    },
  ];
};

export function LayoutSwitch({ layout, onChange }: { layout: Layout; onChange: (l: Layout) => void }) {
  return (
    <div className="flex rounded-md border border-line bg-panel p-0.5" role="group" aria-label="Layout">
      <IconButton label="List" aria-pressed={layout === 'list'} className={cx('size-7', layout === 'list' && 'bg-hover text-ink')} onClick={() => onChange('list')}>
        <List size={15} />
      </IconButton>
      <IconButton label="Grid" aria-pressed={layout === 'grid'} className={cx('size-7', layout === 'grid' && 'bg-hover text-ink')} onClick={() => onChange('grid')}>
        <LayoutGrid size={15} />
      </IconButton>
    </div>
  );
}

export function DriveView(where: Where) {
  const actions = useActions();
  const toast = useToast();
  const { setTarget, openUpload } = useTarget();
  const key = 'folderId' in where ? where.folderId : 'search' in where ? `search:${where.search}` : where.view;
  const list = useQuery({
    queryKey: ['list', key],
    queryFn: async (): Promise<Listing> =>
      'search' in where ? { folder: null, root: 'my', path: [], items: await api.search(where.search) } : api.list('folderId' in where ? { folder: where.folderId } : { view: where.view }),
  });
  const [layout, setLayout] = useLayout();
  const [filter, setFilter] = useState('');
  const [dragging, setDragging] = useState(false);
  const [folderMenu, setFolderMenu] = useState<{ x: number; y: number } | null>(null);

  const isTrash = 'view' in where && where.view === 'trash';
  const folder = list.data?.folder ?? null;
  const me = useQueryClient().getQueryData<User>(['me']);
  const canAdd = me?.personal ? false : 'folderId' in where ? !!folder?.caps.edit : 'view' in where && where.view === 'my';
  const kind = 'folderId' in where ? 'folder' : 'search' in where ? 'search' : where.view;
  const root = list.data?.root === 'shared' ? 'shared' : 'my';

  useEffect(() => {
    if ('folderId' in where && folder) setTarget({ folderId: folder.id, canAdd, label: folder.name, root, vaultId: folder.vaultId });
    else setTarget({ folderId: null, canAdd: true, label: 'My drive', root: 'my' });
  }, [folder?.id, folder?.name, folder?.vaultId, canAdd, root, setTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  // The current folder as an item, for its own menu.
  const folderItem: Item | null = folder && list.data
    ? ({ id: folder.id, type: 'folder', name: folder.name, ownerId: folder.ownerId, parentId: null, role: folder.role, caps: folder.caps, vaultId: folder.vaultId } as Item)
    : null;

  const f = filter.trim().toLowerCase();
  const items = (list.data?.items ?? []).filter((i) => !f || i.name.toLowerCase().includes(f));

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!canAdd) return;
    const target = folder?.id ?? null;
    filesFromDrop(e.dataTransfer)
      .then((entries) => {
        if (folder?.vaultId) {
          if (entries.some((x) => x.path.includes('/'))) throw new Error('A vault holds files only: drop files, not folders');
          return addUploads(entries.map((x) => x.file), target, folder.vaultId);
        }
        if (entries.some((x) => x.path.includes('/'))) return addFolderUploads(entries, target);
        if (entries.length) addUploads(entries.map((x) => x.file), target);
      })
      .catch((err: Error) => toast(err.message, 'error'));
  };


  return (
    <div
      className="relative min-h-full"
      onDragOver={(e) => {
        if (!canAdd || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6">
        <div className="mb-4 flex min-h-9 flex-wrap items-center gap-2">
          <Heading where={where} listing={list.data} onFolderMenu={(at) => setFolderMenu(at)} />
          <div className="ml-auto flex items-center gap-2">
            <div className="relative hidden sm:block">
              <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
                placeholder="Filter"
                aria-label="Filter this list"
                className="h-9 w-36 rounded-md border border-line bg-panel pr-2 pl-8 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none"
              />
            </div>
            {canAdd && (
              <>
                {!folder?.vaultId && (
                  <Button onClick={() => actions.ask({ kind: 'folder', parentId: folder?.id ?? null, label: folder?.name ?? 'My drive' })}>
                    <FolderPlus size={15} />
                    <span className="hidden lg:inline">New folder</span>
                  </Button>
                )}
                <Button onClick={openUpload}>
                  <Upload size={15} />
                  <span className="hidden lg:inline">Upload</span>
                </Button>
              </>
            )}
            {isTrash && (list.data?.items.length ?? 0) > 0 && (
              <Button variant="outline" className="text-danger" onClick={() => actions.ask({ kind: 'empty' })}>
                <Trash2 size={15} /> Empty trash
              </Button>
            )}
            <LayoutSwitch layout={layout} onChange={setLayout} />
          </div>
        </div>
        {'folderId' in where && folder && !canAdd && (
          <p className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-hover px-3 py-2 text-[13px] text-muted">
            {me?.personal ? 'Personal device: view only.' : folder.role === 'viewer' ? 'You can view this folder but not add to it.' : 'Not allowed by policy: this folder is view only for you.'}
            {folder.role === 'viewer' && !me?.personal && folderItem && (
              <button className="text-accent hover:underline" onClick={() => actions.ask({ kind: 'request', item: folderItem })}>
                Request edit access
              </button>
            )}
          </p>
        )}
        {folder?.vaultId && <VaultBanner vaultId={folder.vaultId} name={folder.name} />}
        {isTrash && items.length > 0 && <p className="mb-3 text-[13px] text-muted">Items in the trash are deleted for good after 30 days.</p>}

        {list.isLoading ? (
          <div className="flex justify-center py-20">
            <Spinner />
          </div>
        ) : list.error ? (
          <div className="py-20 text-center">
            <p className="text-[14px]">{(list.error as Error).message}</p>
            <Link to="/my" className="mt-2 inline-block text-[13px] text-accent hover:underline">
              Back to My drive
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line py-20 text-center">
            <p className="text-[14px] font-medium">{f ? `Nothing here matches “${filter}”` : empty[kind].title}</p>
            <p className="mx-auto mt-1 max-w-xs text-[13px] text-muted">{f ? 'Clear the filter to see everything.' : empty[kind].hint}</p>
          </div>
        ) : (
          <FileList
            items={items}
            layout={layout}
            trash={isTrash}
            fixedOrder={kind === 'recent' || isTrash}
            showOwner={kind !== 'my'}
            showOpened={kind === 'recent'}
            folderRole={folder?.role}
          />
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-soft/80">
          <p className="rounded-md bg-panel px-4 py-2 text-[14px] font-medium text-accent shadow">Drop to upload to {folder?.name ?? 'My drive'}</p>
        </div>
      )}
      {folderMenu && folderItem && (
        <Menu
          at={folderMenu}
          onClose={() => setFolderMenu(null)}
          items={[
            { label: 'Share', icon: <Share2 size={15} />, disabled: !folder?.caps.share, hint: 'Not allowed by policy', onSelect: () => actions.ask({ kind: 'share', items: [folderItem] }) },
            { label: 'Rename', icon: <Pencil size={15} />, disabled: !canAdd, onSelect: () => actions.ask({ kind: 'rename', item: folderItem }) },
            { label: 'Move to…', icon: <FolderInput size={15} />, disabled: !canAdd, onSelect: () => actions.ask({ kind: 'move', items: [folderItem] }) },
            { label: 'Details', icon: <Info size={15} />, onSelect: () => actions.showDetails(folderItem.id) },
            ...(me?.role === 'admin' ? [{ label: 'Access rules…', icon: <ShieldCheck size={15} />, onSelect: () => actions.ask({ kind: 'rules', item: folderItem }) }] : []),
            { label: 'Copy link', icon: <Copy size={15} />, onSelect: () => actions.copyLink(folderItem) },
          ]}
        />
      )}
    </div>
  );
}

function Heading({ where, listing, onFolderMenu }: { where: Where; listing?: Listing; onFolderMenu: (at: { x: number; y: number }) => void }) {
  if ('search' in where) return <h1 className="text-[18px] font-semibold tracking-tight">Results for “{where.search}”</h1>;
  if ('view' in where) return <h1 className="text-[18px] font-semibold tracking-tight">{titles[where.view]}</h1>;
  if (!listing) return <h1 className="text-[18px] font-semibold tracking-tight">&nbsp;</h1>;
  const rootLabel = listing.root === 'my' ? 'My drive' : 'Shared with me';
  const rootTo = listing.root === 'my' ? '/my' : '/shared';
  const trail = listing.path;
  return (
    <nav aria-label="Folder path" className="flex min-w-0 flex-wrap items-center gap-1 text-[18px] font-semibold tracking-tight">
      <Link to={rootTo} className="rounded px-1 text-muted hover:bg-hover hover:text-ink">
        {rootLabel}
      </Link>
      {trail.map((p, i) => (
        <span key={p.id} className="flex min-w-0 items-center gap-1">
          <ChevronRight size={16} className="shrink-0 text-faint" />
          {i === trail.length - 1 ? (
            <button
              className="flex min-w-0 items-center gap-1 rounded px-1 hover:bg-hover"
              aria-label={`${p.name}: folder actions`}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                onFolderMenu({ x: r.left, y: r.bottom + 4 });
              }}
            >
              <span className="truncate">{p.name}</span>
              <ChevronDown size={16} className="shrink-0 text-muted" />
            </button>
          ) : (
            <Link to="/folder/$folderId" params={{ folderId: p.id }} className="truncate rounded px-1 text-muted hover:bg-hover hover:text-ink">
              {p.name}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}
