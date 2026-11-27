import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowDown, ArrowUp, ChevronRight, Download, ExternalLink, FolderInput, FolderPlus, MoreHorizontal, Pencil, RotateCcw, Share2, Star, StarOff, Trash2, Upload, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { api, download, type Item, type Listing, type User, type View } from '../api/drive';
import { useTarget } from '../components/AppShell';
import { ConfirmDialog, MoveDialog, NameDialog, ShareDialog } from '../components/dialogs';
import { FileIcon } from '../components/FileIcon';
import { Preview } from '../components/Preview';
import { Button, IconButton, Menu, Spinner, cx, useToast, type MenuItem } from '../components/ui';
import { bytes, fullDate, when } from '../lib/format';
import { addUploads } from '../lib/uploads';

type Where = { view: View } | { folderId: string } | { search: string };
type Sort = { by: 'name' | 'updatedAt' | 'size'; dir: 1 | -1 };
type Pending = { kind: 'rename' | 'move' | 'share' | 'trash' | 'delete' | 'empty'; item?: Item } | null;

const titles: Record<View, string> = { my: 'My drive', shared: 'Shared with me', recent: 'Recent', starred: 'Starred', trash: 'Trash' };
const empty: Record<View | 'folder' | 'search', { title: string; hint: string }> = {
  my: { title: 'Nothing here yet', hint: 'Upload files or create a folder. You can also drop files on this page.' },
  folder: { title: 'This folder is empty', hint: 'Drop files here or use New.' },
  shared: { title: 'Nothing shared with you', hint: 'When someone shares a file or folder with you, it shows up here.' },
  recent: { title: 'No recent files', hint: 'Files you upload or change show up here.' },
  starred: { title: 'No starred items', hint: 'Star the files and folders you use most to find them quickly.' },
  trash: { title: 'Trash is empty', hint: 'Items in the trash are deleted for good after 30 days.' },
  search: { title: 'No matches', hint: 'Try another part of the name.' },
};

const readSort = (): Sort => {
  try {
    return JSON.parse(localStorage.getItem('drive:sort') ?? '') as Sort;
  } catch {
    return { by: 'name', dir: 1 };
  }
};

export function DriveView(where: Where) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { setTarget, openUpload, newFolder } = useTarget();
  const me = qc.getQueryData<User>(['me']);
  const key = 'folderId' in where ? where.folderId : 'search' in where ? `search:${where.search}` : where.view;
  const list = useQuery({
    queryKey: ['list', key],
    queryFn: async (): Promise<Listing> =>
      'search' in where
        ? { folder: null, root: 'my', path: [], items: await api.search(where.search) }
        : api.list('folderId' in where ? { folder: where.folderId } : { view: where.view }),
  });
  const [sort, setSort] = useState<Sort>(readSort);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; item: Item } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const isTrash = 'view' in where && where.view === 'trash';
  const folder = list.data?.folder ?? null;
  const canAdd = 'folderId' in where ? folder?.role === 'owner' || folder?.role === 'editor' : 'view' in where && where.view === 'my';
  const kind = 'folderId' in where ? 'folder' : 'search' in where ? 'search' : where.view;
  const showOwner = kind !== 'my';

  useEffect(() => {
    if ('folderId' in where && folder) setTarget({ folderId: folder.id, canAdd, label: folder.name, root: list.data?.root === 'shared' ? 'shared' : 'my' });
    else setTarget({ folderId: null, canAdd: true, label: 'My drive', root: 'my' });
  }, [folder?.id, folder?.name, canAdd, list.data?.root, setTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => {
    const rows = [...(list.data?.items ?? [])];
    if (kind === 'recent' || isTrash) return rows; // already in time order
    return rows.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      const v = sort.by === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : sort.by === 'size' ? a.size - b.size : a.updatedAt.localeCompare(b.updatedAt);
      return v * sort.dir;
    });
  }, [list.data, sort, kind, isTrash]);
  const files = useMemo(() => items.filter((i) => i.type === 'file'), [items]);

  const changeSort = (by: Sort['by']) => {
    const next: Sort = { by, dir: sort.by === by ? (sort.dir === 1 ? -1 : 1) : by === 'name' ? 1 : -1 };
    setSort(next);
    try {
      localStorage.setItem('drive:sort', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['list'] });
    void qc.invalidateQueries({ queryKey: ['usage'] });
  };
  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      refresh();
      toast(done);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const open = (item: Item) => {
    if (isTrash) return;
    if (item.type === 'folder') void navigate({ to: '/folder/$folderId', params: { folderId: item.id } });
    else setPreview(files.findIndex((f) => f.id === item.id));
  };

  const actions = (item: Item): (MenuItem | 'sep')[] => {
    if (isTrash) {
      return [
        { label: 'Restore', icon: <RotateCcw size={15} />, onSelect: () => run(() => api.restore(item.id), `Restored “${item.name}”`) },
        'sep',
        { label: 'Delete forever', icon: <Trash2 size={15} />, danger: true, onSelect: () => setPending({ kind: 'delete', item }) },
      ];
    }
    const mine = item.ownerId === me?.id || folder?.role === 'owner';
    return [
      { label: 'Open', icon: <ExternalLink size={15} />, onSelect: () => open(item) },
      ...(item.type === 'file' ? [{ label: 'Download', icon: <Download size={15} />, onSelect: () => void download(item).catch((e: Error) => toast(e.message, 'error')) }] : []),
      'sep',
      { label: 'Share', icon: <Share2 size={15} />, disabled: !mine, onSelect: () => setPending({ kind: 'share', item }) },
      {
        label: item.starred ? 'Remove star' : 'Add star',
        icon: item.starred ? <StarOff size={15} /> : <Star size={15} />,
        onSelect: () => run(() => api.star(item.id, !item.starred), item.starred ? 'Star removed' : 'Starred'),
      },
      { label: 'Rename', icon: <Pencil size={15} />, onSelect: () => setPending({ kind: 'rename', item }) },
      { label: 'Move to…', icon: <FolderInput size={15} />, onSelect: () => setPending({ kind: 'move', item }) },
      'sep',
      { label: 'Move to trash', icon: <Trash2 size={15} />, danger: true, onSelect: () => setPending({ kind: 'trash', item }) },
    ];
  };

  const openMenu = (e: ReactMouseEvent, item: Item, fromButton = false) => {
    e.preventDefault();
    e.stopPropagation();
    if (fromButton) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setMenu({ at: { x: r.right - 192, y: r.bottom + 4 }, item });
    } else setMenu({ at: { x: e.clientX, y: e.clientY }, item });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!canAdd) return;
    const dropped = [...e.dataTransfer.files];
    if (dropped.length) addUploads(dropped, folder?.id ?? null);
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
        {/* Title row */}
        <div className="mb-4 flex min-h-9 flex-wrap items-center gap-3">
          <Heading where={where} listing={list.data} />
          <div className="ml-auto flex gap-2">
            {canAdd && (
              <>
                <Button onClick={newFolder}>
                  <FolderPlus size={15} />
                  <span className="hidden sm:inline">New folder</span>
                </Button>
                <Button onClick={openUpload}>
                  <Upload size={15} />
                  <span className="hidden sm:inline">Upload</span>
                </Button>
              </>
            )}
            {isTrash && items.length > 0 && (
              <Button variant="outline" className="text-danger" onClick={() => setPending({ kind: 'empty' })}>
                <Trash2 size={15} /> Empty trash
              </Button>
            )}
          </div>
        </div>
        {'folderId' in where && folder?.role === 'viewer' && (
          <p className="mb-3 rounded-md bg-hover px-3 py-2 text-[13px] text-muted">You can view this folder. Ask the owner for edit access to add files.</p>
        )}
        {isTrash && items.length > 0 && <p className="mb-3 text-[13px] text-muted">Items in the trash are deleted for good after 30 days.</p>}

        {/* List */}
        {list.isLoading ? (
          <div className="flex justify-center py-20">
            <Spinner />
          </div>
        ) : list.error ? (
          <div className="py-20 text-center">
            <p className="text-[14px]">{(list.error as Error).message}</p>
            <Link to="/" className="mt-2 inline-block text-[13px] text-accent hover:underline">
              Back to My drive
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line py-20 text-center">
            <p className="text-[14px] font-medium">{empty[kind].title}</p>
            <p className="mx-auto mt-1 max-w-xs text-[13px] text-muted">{empty[kind].hint}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-line bg-panel">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-3 border-b border-line px-4 py-2 text-[12px] font-medium text-muted sm:grid-cols-[minmax(0,1fr)_9rem_7rem_5.5rem_2.5rem]">
              <SortHead label="Name" by="name" sort={sort} onSort={changeSort} disabled={kind === 'recent' || isTrash} />
              <span className="hidden sm:block">{showOwner ? 'Owner' : ''}</span>
              <SortHead label={isTrash ? 'Trashed' : 'Modified'} by="updatedAt" sort={sort} onSort={changeSort} disabled={kind === 'recent' || isTrash} />
              <span className="hidden text-right sm:block">
                <SortHead label="Size" by="size" sort={sort} onSort={changeSort} disabled={kind === 'recent' || isTrash} right />
              </span>
              <span />
            </div>
            <ul>
              {items.map((item) => (
                <li
                  key={item.id}
                  tabIndex={0}
                  onClick={() => open(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open(item);
                    if (e.key === 'Delete' && !isTrash) setPending({ kind: 'trash', item });
                  }}
                  onContextMenu={(e) => openMenu(e, item)}
                  className={cx(
                    'group grid cursor-default grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-3 border-b border-line px-4 py-2 last:border-0 hover:bg-hover focus:bg-hover focus:outline-none sm:grid-cols-[minmax(0,1fr)_9rem_7rem_5.5rem_2.5rem]',
                    !isTrash && 'cursor-pointer',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <FileIcon item={item} />
                    <span className="truncate text-[13.5px]">{item.name}</span>
                    {item.shared && <Users size={13} className="shrink-0 text-faint" aria-label="Shared" />}
                    {item.starred && <Star size={13} className="shrink-0 fill-current text-[#c99a2e]" aria-label="Starred" />}
                  </span>
                  <span className="hidden truncate text-[13px] text-muted sm:block">{showOwner ? (item.ownerId === me?.id ? 'me' : item.ownerName) : ''}</span>
                  <span className="text-[13px] text-muted tabular" title={fullDate(isTrash ? item.trashedAt! : item.updatedAt)}>
                    {when(isTrash ? item.trashedAt! : item.updatedAt)}
                  </span>
                  <span className="hidden text-right text-[13px] text-muted tabular sm:block">{item.type === 'file' ? bytes(item.size) : '—'}</span>
                  <IconButton label="More actions" onClick={(e) => openMenu(e, item, true)} className="opacity-60 group-hover:opacity-100">
                    <MoreHorizontal size={16} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-soft/80">
          <p className="rounded-md bg-panel px-4 py-2 text-[14px] font-medium text-accent shadow">Drop to upload to {folder?.name ?? 'My drive'}</p>
        </div>
      )}

      {menu && <Menu at={menu.at} items={actions(menu.item)} onClose={() => setMenu(null)} />}
      {preview !== null && preview >= 0 && files[preview] && <Preview files={files} index={preview} onIndex={setPreview} onClose={() => setPreview(null)} />}

      {pending?.kind === 'rename' && pending.item && (
        <NameDialog
          title="Rename"
          initial={pending.item.name}
          action="Save"
          onClose={() => setPending(null)}
          onSave={async (name) => {
            await api.rename(pending.item!.id, name);
            refresh();
          }}
        />
      )}
      {pending?.kind === 'move' && pending.item && <MoveDialog item={pending.item} onClose={() => setPending(null)} />}
      {pending?.kind === 'share' && pending.item && <ShareDialog item={pending.item} onClose={() => setPending(null)} />}
      {pending?.kind === 'trash' && pending.item && (
        <ConfirmDialog
          title="Move to trash?"
          body={`“${pending.item.name}”${pending.item.type === 'folder' ? ' and everything in it' : ''} goes to the trash. The owner can restore it for 30 days.`}
          action="Move to trash"
          danger
          onClose={() => setPending(null)}
          onConfirm={async () => {
            await api.trash(pending.item!.id);
            refresh();
            toast('Moved to trash');
          }}
        />
      )}
      {pending?.kind === 'delete' && pending.item && (
        <ConfirmDialog
          title="Delete forever?"
          body={`“${pending.item.name}”${pending.item.type === 'folder' ? ' and everything in it' : ''} will be deleted for good. This cannot be undone.`}
          action="Delete forever"
          danger
          onClose={() => setPending(null)}
          onConfirm={async () => {
            await api.deleteForever(pending.item!.id);
            refresh();
            toast('Deleted');
          }}
        />
      )}
      {pending?.kind === 'empty' && (
        <ConfirmDialog
          title="Empty trash?"
          body="Everything in the trash will be deleted for good. This cannot be undone."
          action="Empty trash"
          danger
          onClose={() => setPending(null)}
          onConfirm={async () => {
            const r = await api.emptyTrash();
            refresh();
            toast(`Deleted ${r.deleted} item${r.deleted === 1 ? '' : 's'}`);
          }}
        />
      )}
    </div>
  );
}

function Heading({ where, listing }: { where: Where; listing?: Listing }) {
  if ('search' in where) return <h1 className="text-[18px] font-semibold tracking-tight">Results for “{where.search}”</h1>;
  if ('view' in where) return <h1 className="text-[18px] font-semibold tracking-tight">{titles[where.view]}</h1>;
  if (!listing) return <h1 className="text-[18px] font-semibold tracking-tight">&nbsp;</h1>;
  const rootLabel = listing.root === 'my' ? 'My drive' : 'Shared with me';
  const rootTo = listing.root === 'my' ? '/' : '/shared';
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
            <span className="truncate px-1">{p.name}</span>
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

function SortHead({ label, by, sort, onSort, disabled, right }: { label: string; by: Sort['by']; sort: Sort; onSort: (b: Sort['by']) => void; disabled?: boolean; right?: boolean }) {
  if (disabled) return <span>{label}</span>;
  const active = sort.by === by;
  return (
    <button onClick={() => onSort(by)} className={cx('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink', right && 'justify-end')}>
      {label}
      {active && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </button>
  );
}
