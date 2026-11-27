import { ArrowDown, ArrowUp, Check, Download, FolderInput, MoreHorizontal, RotateCcw, Share2, Star, Trash2, Users, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { Item, Role, User } from '../api/drive';
import { bytes, fullDate, when } from '../lib/format';
import { useActions } from '../lib/actions';
import { FileIcon } from './FileIcon';
import { Button, IconButton, Menu, cx } from './ui';

export type Sort = { by: 'name' | 'updatedAt' | 'size'; dir: 1 | -1 };
export type Layout = 'list' | 'grid';

interface Props {
  items: Item[];
  layout: Layout;
  /** Trash: restore / delete forever instead of the usual actions. */
  trash?: boolean;
  /** Keep the order the server gave (Recent, Trash). */
  fixedOrder?: boolean;
  showOwner?: boolean;
  /** Role on the folder on screen (owners of a folder may share what is inside). */
  folderRole?: Role;
  /** Recent: show "Opened …" instead of the modified date. */
  showOpened?: boolean;
}

const readSort = (): Sort => {
  try {
    const s = JSON.parse(localStorage.getItem('drive:sort') ?? '') as Sort;
    return s.by ? s : { by: 'name', dir: 1 };
  } catch {
    return { by: 'name', dir: 1 };
  }
};

export function FileList({ items: raw, layout, trash, fixedOrder, showOwner, folderRole, showOpened }: Props) {
  const actions = useActions();
  const meId = useQueryClient().getQueryData<User>(['me'])?.id;
  const [sort, setSort] = useState<Sort>(readSort);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState(-1);
  const [anchor, setAnchor] = useState(-1);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; item: Item } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    if (fixedOrder) return raw;
    return [...raw].sort((a, b) => {
      if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1;
      const v = sort.by === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : sort.by === 'size' ? a.size - b.size : a.updatedAt.localeCompare(b.updatedAt);
      return v * sort.dir;
    });
  }, [raw, sort, fixedOrder]);

  // Drop selections that left the list (moved, trashed, filtered out).
  useEffect(() => {
    setSelected((s) => {
      const ids = new Set(items.map((i) => i.id));
      const next = new Set([...s].filter((id) => ids.has(id)));
      return next.size === s.size ? s : next;
    });
    setFocus((f) => Math.min(f, items.length - 1));
  }, [items]);

  const chosen = items.filter((i) => selected.has(i.id));
  const all = (cap: 'edit' | 'download' | 'share') => chosen.every((i) => !i.caps || i.caps[cap]);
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

  const toggle = (i: number) => {
    const id = items[i]!.id;
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    setAnchor(i);
  };
  const selectRange = (from: number, to: number) => {
    const [a, b] = from < to ? [from, to] : [to, from];
    setSelected(new Set(items.slice(a, b + 1).map((x) => x.id)));
  };
  const open = (item: Item) => !trash && actions.open(item, files);

  const openMenu = (item: Item, at: { x: number; y: number }) => setMenu({ item, at });
  const menuFromEvent = (e: ReactMouseEvent, item: Item, button = false) => {
    e.preventDefault();
    e.stopPropagation();
    if (button) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(item, { x: r.right - 192, y: r.bottom + 4 });
    } else openMenu(item, { x: e.clientX, y: e.clientY });
  };

  const onRowClick = (e: ReactMouseEvent, i: number) => {
    setFocus(i);
    if (e.shiftKey && anchor >= 0) return selectRange(anchor, i);
    if (e.metaKey || e.ctrlKey) return toggle(i);
    if (selected.size > 0) return toggle(i); // while selecting, a click adds or removes
    open(items[i]!);
  };

  /** Columns in the grid, to move up and down by a row. */
  const columns = () => {
    const el = box.current?.querySelector<HTMLElement>('[data-card]');
    if (layout !== 'grid' || !el || !box.current) return 1;
    return Math.max(1, Math.round(box.current.clientWidth / (el.offsetWidth + 12)));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, [role="menu"]')) return;
    const n = items.length;
    if (!n) return;
    const step = { ArrowDown: columns(), ArrowUp: -columns(), ArrowRight: layout === 'grid' ? 1 : 0, ArrowLeft: layout === 'grid' ? -1 : 0 }[e.key];
    if (step !== undefined) {
      if (!step) return;
      e.preventDefault();
      const next = Math.min(n - 1, Math.max(0, (focus < 0 ? (step > 0 ? -1 : n) : focus) + step));
      setFocus(next);
      if (e.shiftKey) selectRange(anchor >= 0 ? anchor : focus >= 0 ? focus : next, next);
      else setAnchor(next);
      box.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const current = items[focus];
    if (e.key === 'Enter' && current) return void (e.preventDefault(), open(current));
    if (e.key === ' ' && focus >= 0) return void (e.preventDefault(), toggle(focus));
    if ((e.key === 'a' || e.key === 'A') && (e.metaKey || e.ctrlKey)) return void (e.preventDefault(), setSelected(new Set(items.map((i) => i.id))));
    if (e.key === 'Escape') return setSelected(new Set());
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const target = chosen.length ? chosen : current ? [current] : [];
      if (target.length && !trash && target.every((i) => !i.caps || i.caps.edit)) actions.ask({ kind: 'trash', items: target });
      return;
    }
    if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      e.preventDefault();
      if (!current) return;
      const r = box.current?.querySelector(`[data-index="${focus}"]`)?.getBoundingClientRect();
      openMenu(current, r ? { x: r.left + 40, y: r.bottom } : { x: 100, y: 100 });
    }
  };

  const bar = chosen.length > 0 && (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-lg border border-accent/40 bg-accent-soft px-2 py-1.5">
      <IconButton label="Clear selection" onClick={() => setSelected(new Set())}>
        <X size={16} />
      </IconButton>
      <span className="mr-2 text-[13px] font-medium text-accent">{chosen.length} selected</span>
      {trash ? (
        <>
          <Button variant="ghost" onClick={() => actions.restore(chosen)}>
            <RotateCcw size={15} /> Restore
          </Button>
          <Button variant="ghost" className="text-danger" onClick={() => actions.ask({ kind: 'delete', items: chosen })}>
            <Trash2 size={15} /> Delete forever
          </Button>
        </>
      ) : (
        <>
          <Button variant="ghost" onClick={() => actions.download(chosen)} disabled={chosen.every((i) => i.type === 'link') || !all('download')} title={!all('download') ? 'Not allowed by policy for some of these' : undefined}>
            <Download size={15} /> <span className="hidden sm:inline">Download</span>
          </Button>
          <Button variant="ghost" onClick={() => actions.ask({ kind: 'share', items: chosen })} disabled={!all('share')} title={!all('share') ? 'You may not share some of these' : undefined}>
            <Share2 size={15} /> <span className="hidden sm:inline">Share</span>
          </Button>
          <Button variant="ghost" onClick={() => actions.ask({ kind: 'move', items: chosen })} disabled={!all('edit')}>
            <FolderInput size={15} /> <span className="hidden sm:inline">Move</span>
          </Button>
          <Button variant="ghost" className="text-danger" onClick={() => actions.ask({ kind: 'trash', items: chosen })} disabled={!all('edit')}>
            <Trash2 size={15} /> <span className="hidden sm:inline">Trash</span>
          </Button>
        </>
      )}
    </div>
  );

  const date = (i: Item) => (trash ? i.trashedAt! : showOpened && i.openedAt ? i.openedAt : i.updatedAt);
  const checkbox = (i: number, className?: string) => {
    const on = selected.has(items[i]!.id);
    return (
      <button
        role="checkbox"
        aria-checked={on}
        aria-label={`Select ${items[i]!.name}`}
        onClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey && anchor >= 0) selectRange(anchor, i);
          else toggle(i);
        }}
        className={cx(
          'flex size-[18px] shrink-0 items-center justify-center rounded border transition-opacity',
          on ? 'border-accent bg-accent text-accent-ink' : 'border-faint bg-panel opacity-0 group-hover:opacity-100 focus:opacity-100',
          selected.size > 0 && 'opacity-100',
          className,
        )}
      >
        {on && <Check size={12} strokeWidth={3} />}
      </button>
    );
  };

  return (
    <div ref={box} tabIndex={0} onKeyDown={onKey} className="flex flex-col gap-3 outline-none" aria-label="Files">
      {bar}
      {layout === 'list' ? (
        <div className="overflow-hidden rounded-lg border border-line bg-panel">
          <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto_2.5rem] items-center gap-3 border-b border-line px-3 py-2 text-[12px] font-medium text-muted sm:grid-cols-[1.5rem_minmax(0,1fr)_9rem_7rem_5.5rem_2.5rem]">
            <button
              role="checkbox"
              aria-checked={chosen.length === items.length && items.length > 0}
              aria-label="Select all"
              onClick={() => setSelected(chosen.length === items.length ? new Set() : new Set(items.map((i) => i.id)))}
              className={cx('flex size-[18px] items-center justify-center rounded border', chosen.length && chosen.length === items.length ? 'border-accent bg-accent text-accent-ink' : 'border-faint')}
            >
              {chosen.length > 0 && <Check size={12} strokeWidth={3} />}
            </button>
            <SortHead label="Name" by="name" sort={sort} onSort={changeSort} disabled={fixedOrder} />
            <span className="hidden sm:block">{trash ? 'Was in' : showOwner ? 'Owner' : ''}</span>
            <SortHead label={trash ? 'Trashed' : showOpened ? 'Last opened' : 'Modified'} by="updatedAt" sort={sort} onSort={changeSort} disabled={fixedOrder} />
            <span className="hidden justify-end sm:flex">
              <SortHead label="Size" by="size" sort={sort} onSort={changeSort} disabled={fixedOrder} />
            </span>
            <span />
          </div>
          <ul>
            {items.map((item, i) => (
              <li
                key={item.id}
                data-index={i}
                onClick={(e) => onRowClick(e, i)}
                onContextMenu={(e) => menuFromEvent(e, item)}
                className={cx(
                  'group grid grid-cols-[1.5rem_minmax(0,1fr)_auto_2.5rem] items-center gap-3 border-b border-line px-3 py-2 last:border-0 sm:grid-cols-[1.5rem_minmax(0,1fr)_9rem_7rem_5.5rem_2.5rem]',
                  selected.has(item.id) ? 'bg-accent-soft' : 'hover:bg-hover',
                  focus === i && 'shadow-[inset_2px_0_0_var(--accent)]',
                  !trash && 'cursor-pointer',
                )}
              >
                {checkbox(i)}
                <span className="flex min-w-0 items-center gap-3">
                  <FileIcon item={item} />
                  <span className="truncate text-[13.5px]">{item.name}</span>
                  {item.shared && <Users size={13} className="shrink-0 text-faint" aria-label="Shared" />}
                  {item.starred && <Star size={13} className="shrink-0 fill-current text-[#c99a2e]" aria-label="Starred" />}
                  <ScanChip status={item.scanStatus} />
                </span>
                <span className="hidden truncate text-[13px] text-muted sm:block">{trash ? item.parentName : showOwner ? (item.ownerId === meId ? 'me' : item.ownerName) : ''}</span>
                <span className="text-[13px] text-muted tabular" title={fullDate(date(item))}>
                  {when(date(item))}
                </span>
                <span className="hidden text-right text-[13px] text-muted tabular sm:block">{item.type === 'file' ? bytes(item.size) : '—'}</span>
                <IconButton label="More actions" onClick={(e) => menuFromEvent(e, item, true)} className="opacity-60 group-hover:opacity-100">
                  <MoreHorizontal size={16} />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
          {items.map((item, i) => (
            <div
              key={item.id}
              data-card
              data-index={i}
              onClick={(e) => onRowClick(e, i)}
              onContextMenu={(e) => menuFromEvent(e, item)}
              className={cx(
                'group relative flex flex-col overflow-hidden rounded-lg border bg-panel transition-colors',
                item.type === 'folder' && 'self-start',
                selected.has(item.id) ? 'border-accent bg-accent-soft' : 'border-line hover:border-faint',
                focus === i && 'ring-2 ring-accent',
                !trash && 'cursor-pointer',
              )}
            >
              {item.type !== 'folder' && (
                <div className="flex aspect-[4/3] items-center justify-center overflow-hidden border-b border-line bg-hover">
                  {item.previewUrl ? <img src={item.previewUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <FileIcon item={item} size={36} />}
                </div>
              )}
              <div className="flex items-center gap-2 px-2.5 py-2">
                <FileIcon item={item} size={16} />
                <span className="min-w-0 flex-1 truncate text-[13px]">{item.name}</span>
                <ScanChip status={item.scanStatus} />
                <IconButton label="More actions" className="-mr-1 size-7 opacity-60 group-hover:opacity-100" onClick={(e) => menuFromEvent(e, item, true)}>
                  <MoreHorizontal size={15} />
                </IconButton>
              </div>
              {checkbox(i, 'absolute top-2 left-2 shadow-sm')}
            </div>
          ))}
        </div>
      )}
      {menu && <Menu at={menu.at} items={actions.menuFor(menu.item, { trash, folderRole })} onClose={() => setMenu(null)} />}
    </div>
  );
}

function SortHead({ label, by, sort, onSort, disabled }: { label: string; by: Sort['by']; sort: Sort; onSort: (b: Sort['by']) => void; disabled?: boolean }) {
  if (disabled) return <span>{label}</span>;
  const active = sort.by === by;
  return (
    <button onClick={() => onSort(by)} className={cx('inline-flex items-center gap-1 text-left hover:text-ink', active && 'text-ink')}>
      {label}
      {active && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </button>
  );
}

/** Virus scan state, shown only when it matters. */
export function ScanChip({ status }: { status?: Item['scanStatus'] }) {
  if (status === 'infected') return <span className="shrink-0 rounded bg-danger-soft px-1.5 py-0.5 text-[11px] font-medium text-danger">Blocked</span>;
  if (status === 'pending') return <span className="shrink-0 text-[11px] text-faint">Scanning…</span>;
  return null;
}
