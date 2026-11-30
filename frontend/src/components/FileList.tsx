import {
  ArrowDown,
  ArrowUp,
  Download,
  FolderInput,
  Link2,
  MoreVertical,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { Item, Role, User } from "../api/drive";
import { bytes, fullDate, when } from "../lib/format";
import { useActions } from "../lib/actions";
import { canDrop, dragSource, droppedIds, moveItems } from "../lib/dragmove";
import { FileIcon } from "./FileIcon";
import { ContentThumb, hasContentPreview } from "./ContentThumb";
import { Avatar } from "./dialogs";
import { IconButton, Menu, cx, useToast } from "./ui";
import { createPortal } from "react-dom";
import { useSelectionSlot } from "./selection-slot";

export type Sort = { by: "name" | "updatedAt" | "size"; dir: 1 | -1 };
export type Layout = "list" | "grid";

interface Props {
  items: Item[];
  layout: Layout;
  /** Trash: restore / delete forever instead of the usual actions. */
  trash?: boolean;
  /** Keep the order the server gave (Recent, Trash). */
  fixedOrder?: boolean;
  /** Kept for callers; the Owner column always shows now, as in Drive. */
  showOwner?: boolean;
  /** Role on the folder on screen (owners of a folder may share what is inside). */
  folderRole?: Role;
  /** Recent: show "Opened …" instead of the modified date. */
  showOpened?: boolean;
}

const readSort = (): Sort => {
  try {
    const s = JSON.parse(localStorage.getItem("drive:sort") ?? "") as Sort;
    return s.by ? s : { by: "name", dir: 1 };
  } catch {
    return { by: "name", dir: 1 };
  }
};

/** Columns of a list row: checkbox, name, owner, date, size, more. */
const listCols =
  "grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_9rem_6rem_2.5rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_9rem_6rem_10rem]";

/** A touch screen: a tap opens instead of selecting. */
const coarse = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches;

export function FileList({
  items: raw,
  layout,
  trash,
  fixedOrder,
  folderRole,
  showOpened,
}: Props) {
  const actions = useActions();
  const toast = useToast();
  const slot = useSelectionSlot();
  const setSlotActive = slot?.setActive;
  const meId = useQueryClient().getQueryData<User>(["me"])?.id;
  const [sort, setSort] = useState<Sort>(readSort);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState(-1);
  const [anchor, setAnchor] = useState(-1);
  const [menu, setMenu] = useState<{
    at: { x: number; y: number };
    item: Item;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    if (fixedOrder) return raw;
    return [...raw].sort((a, b) => {
      if ((a.type === "folder") !== (b.type === "folder"))
        return a.type === "folder" ? -1 : 1;
      const v =
        sort.by === "name"
          ? a.name.localeCompare(b.name, undefined, { numeric: true })
          : sort.by === "size"
            ? a.size - b.size
            : a.updatedAt.localeCompare(b.updatedAt);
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
  const all = (cap: "edit" | "download" | "share") =>
    chosen.every((i) => !i.caps || i.caps[cap]);
  const files = useMemo(() => items.filter((i) => i.type === "file"), [items]);

  const changeSort = (by: Sort["by"]) => {
    const next: Sort = {
      by,
      dir: sort.by === by ? (sort.dir === 1 ? -1 : 1) : by === "name" ? 1 : -1,
    };
    setSort(next);
    try {
      localStorage.setItem("drive:sort", JSON.stringify(next));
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

  const openMenu = (item: Item, at: { x: number; y: number }) =>
    setMenu({ item, at });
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
    // Like Drive: on a touch screen a tap opens; with a mouse a click selects and a double-click opens.
    if (coarse()) return selected.size > 0 ? toggle(i) : open(items[i]!);
    setSelected(new Set([items[i]!.id]));
    setAnchor(i);
  };
  // Drag items onto a folder to move them there (the selection, if the dragged item is in it).
  const [dropId, setDropId] = useState<string | null>(null);
  const dnd = (item: Item) => ({
    ...(!trash && (!item.caps || item.caps.edit) ? dragSource(() => (selected.has(item.id) ? [...selected] : [item.id])) : {}),
    ...(item.type === "folder" && !trash
      ? {
          onDragOver: (e: DragEvent<HTMLElement>) => {
            if (!canDrop(e, item.id)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "move";
            if (dropId !== item.id) setDropId(item.id);
          },
          onDragLeave: (e: DragEvent<HTMLElement>) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropId((d) => (d === item.id ? null : d));
          },
          onDrop: (e: DragEvent<HTMLElement>) => {
            if (!canDrop(e, item.id)) return;
            e.preventDefault();
            e.stopPropagation();
            setDropId(null);
            setSelected(new Set());
            void moveItems(droppedIds(e), item.id, item.name, { refresh: actions.refresh, toast });
          },
        }
      : {}),
  });
  const onRowDoubleClick = (e: ReactMouseEvent, i: number) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey || coarse()) return;
    open(items[i]!);
  };

  /** Columns in the grid, to move up and down by a row. */
  const columns = () => {
    const el = box.current?.querySelector<HTMLElement>("[data-card]");
    if (layout !== "grid" || !el || !box.current) return 1;
    return Math.max(
      1,
      Math.round(box.current.clientWidth / (el.offsetWidth + 12)),
    );
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (
      (e.target as HTMLElement | null)?.closest?.(
        'input, select, textarea, [role="menu"]',
      )
    )
      return;
    const n = items.length;
    if (!n) return;
    const step = {
      ArrowDown: columns(),
      ArrowUp: -columns(),
      ArrowRight: layout === "grid" ? 1 : 0,
      ArrowLeft: layout === "grid" ? -1 : 0,
    }[e.key];
    if (step !== undefined) {
      if (!step) return;
      e.preventDefault();
      const next = Math.min(
        n - 1,
        Math.max(0, (focus < 0 ? (step > 0 ? -1 : n) : focus) + step),
      );
      setFocus(next);
      if (e.shiftKey)
        selectRange(anchor >= 0 ? anchor : focus >= 0 ? focus : next, next);
      else setAnchor(next);
      box.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.scrollIntoView({ block: "nearest" });
      return;
    }
    const current = items[focus];
    if (e.key === "Enter" && current)
      return void (e.preventDefault(), open(current));
    if (e.key === " " && focus >= 0)
      return void (e.preventDefault(), toggle(focus));
    if ((e.key === "a" || e.key === "A") && (e.metaKey || e.ctrlKey))
      return void (
        e.preventDefault(),
        setSelected(new Set(items.map((i) => i.id)))
      );
    if (e.key === "Escape") return setSelected(new Set());
    if (e.key === "Delete" || e.key === "Backspace") {
      const target = chosen.length ? chosen : current ? [current] : [];
      if (
        target.length &&
        !trash &&
        target.every((i) => !i.caps || i.caps.edit)
      )
        actions.ask({ kind: "trash", items: target });
      return;
    }
    if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
      e.preventDefault();
      if (!current) return;
      const r = box.current
        ?.querySelector(`[data-index="${focus}"]`)
        ?.getBoundingClientRect();
      openMenu(
        current,
        r ? { x: r.left + 40, y: r.bottom } : { x: 100, y: 100 },
      );
    }
  };

  // Tell the page's slot whether the bar is showing (so it hides the chips), and clear on unmount.
  const anySelected = chosen.length > 0;
  useEffect(() => setSlotActive?.(anySelected), [setSlotActive, anySelected]);
  useEffect(() => () => setSlotActive?.(false), [setSlotActive]);
  const bar = chosen.length > 0 && (
    <div className={slot?.target ? "flex min-w-0 flex-1" : "sticky top-0 z-10 flex h-12 items-center bg-card"}>
      <div className="flex h-10 min-w-0 flex-1 items-center gap-0.5 rounded-full bg-muted pr-2 pl-1">
        <IconButton
          label="Clear selection"
          className="size-9"
          onClick={() => setSelected(new Set())}
        >
          <X size={20} />
        </IconButton>
        <span className="mr-3 ml-1 text-[14px] whitespace-nowrap">
          {chosen.length} selected
        </span>
        {trash ? (
          <>
            <IconButton
              label="Restore"
              className="size-9"
              onClick={() => actions.restore(chosen)}
            >
              <RotateCcw size={19} />
            </IconButton>
            <IconButton
              label="Delete forever"
              className="size-9"
              onClick={() => actions.ask({ kind: "delete", items: chosen })}
            >
              <Trash2 size={19} />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton
              label={
                !all("share") ? "You may not share some of these" : "Share"
              }
              className="size-9"
              onClick={() => actions.ask({ kind: "share", items: chosen })}
              disabled={!all("share")}
            >
              <UserPlus size={19} />
            </IconButton>
            <IconButton
              label={
                !all("download")
                  ? "Not allowed by policy for some of these"
                  : "Download"
              }
              className="size-9"
              onClick={() => actions.download(chosen)}
              disabled={
                chosen.every((i) => i.type === "link") || !all("download")
              }
            >
              <Download size={19} />
            </IconButton>
            <IconButton
              label="Move"
              className="size-9"
              onClick={() => actions.ask({ kind: "move", items: chosen })}
              disabled={!all("edit")}
            >
              <FolderInput size={19} />
            </IconButton>
            <IconButton
              label="Move to trash"
              className="size-9"
              onClick={() => actions.ask({ kind: "trash", items: chosen })}
              disabled={!all("edit")}
            >
              <Trash2 size={19} />
            </IconButton>
            {chosen.length === 1 && (
              <IconButton
                label="Copy link"
                className="size-9"
                onClick={() => actions.copyLink(chosen[0]!)}
              >
                <Link2 size={19} />
              </IconButton>
            )}
          </>
        )}
        {chosen.length === 1 && (
          <IconButton
            label="More actions"
            className="size-9"
            onClick={(e) => menuFromEvent(e, chosen[0]!, true)}
          >
            <MoreVertical size={19} />
          </IconButton>
        )}
      </div>
    </div>
  );

  const date = (i: Item) =>
    trash ? i.trashedAt! : showOpened && i.openedAt ? i.openedAt : i.updatedAt;
  const owner = (i: Item) => (i.ownerId === meId ? "me" : i.ownerName);

  return (
    <div
      ref={box}
      tabIndex={0}
      onKeyDown={onKey}
      className="flex flex-col outline-none"
      aria-label="Files"
    >
      {slot?.target ? bar && createPortal(bar, slot.target) : bar}
      {layout === "list" ? (
        <div role="table">
          <div
            role="row"
            className={cx(
              listCols,
              "h-12 border-b pr-2 pl-4 text-[14px] font-medium text-foreground max-sm:hidden",
            )}
          >
            <SortHead
              label="Name"
              by="name"
              sort={sort}
              onSort={changeSort}
              disabled={fixedOrder}
            />
            <span>{trash ? "Original location" : "Owner"}</span>
            <SortHead
              label={
                trash
                  ? "Date trashed"
                  : showOpened
                    ? "Last opened by me"
                    : "Date modified"
              }
              by="updatedAt"
              sort={sort}
              onSort={changeSort}
              disabled={fixedOrder}
            />
            <SortHead
              label="File size"
              by="size"
              sort={sort}
              onSort={changeSort}
              disabled={fixedOrder}
            />
            <span />
          </div>
          <ul>
            {items.map((item, i) => {
              const on = selected.has(item.id);
              return (
                <li
                  key={item.id}
                  role="row"
                  aria-selected={on}
                  data-index={i}
                  onClick={(e) => onRowClick(e, i)}
                  onDoubleClick={(e) => onRowDoubleClick(e, i)}
                  onContextMenu={(e) => menuFromEvent(e, item)}
                  {...dnd(item)}
                  className={cx(
                    listCols,
                    dropId === item.id && "bg-primary-soft ring-2 ring-primary",
                    "group h-12 rounded-xl pr-2 pl-4 select-none max-sm:h-16",
                    on
                      ? "bg-primary-soft text-primary-soft-foreground"
                      : "hover:bg-accent",
                    focus === i &&
                      !on &&
                      "outline-2 -outline-offset-2 outline-primary",
                    !trash && "cursor-default",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-4">
                    <FileIcon item={item} size={20} />
                    <span className="grid min-w-0">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[14px] font-medium">
                          {item.name}
                        </span>
                        {item.shared && (
                          <Users
                            size={14}
                            className="shrink-0 opacity-60"
                            aria-label="Shared"
                          />
                        )}
                        {item.starred && (
                          <Star
                            size={14}
                            className="shrink-0 fill-current opacity-60"
                            aria-label="Starred"
                          />
                        )}
                        <ScanChip status={item.scanStatus} />
                      </span>
                      <span className="truncate font-mono text-[11.5px] text-muted-foreground tabular sm:hidden">
                        {trash ? "Trashed" : showOpened ? "Opened" : "Modified"}{" "}
                        {when(date(item))}
                        {item.type === "file" && ` · ${bytes(item.size)}`}
                      </span>
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-[14px] text-muted-foreground max-sm:hidden">
                    {trash ? (
                      <span className="truncate">{item.parentName}</span>
                    ) : (
                      <>
                        <Avatar name={item.ownerName} size={24} />
                        <span className="truncate">{owner(item)}</span>
                      </>
                    )}
                  </span>
                  <span
                    className="font-mono text-[12.5px] text-muted-foreground tabular max-sm:hidden"
                    title={fullDate(date(item))}
                  >
                    {when(date(item))}
                  </span>
                  <span className="font-mono text-[12.5px] text-muted-foreground tabular max-sm:hidden">
                    {item.type === "file" ? bytes(item.size) : "—"}
                  </span>
                  <span className="flex items-center justify-end">
                    {!trash && (
                      <span className="mr-1 hidden items-center lg:group-hover:flex">
                        {(!item.caps || item.caps.share) && (
                          <IconButton
                            label="Share"
                            className="size-8"
                            onClick={(e) => (
                              e.stopPropagation(),
                              actions.ask({ kind: "share", items: [item] })
                            )}
                          >
                            <UserPlus size={18} />
                          </IconButton>
                        )}
                        {item.type !== "link" &&
                          (!item.caps || item.caps.download) && (
                            <IconButton
                              label="Download"
                              className="size-8"
                              onClick={(e) => (
                                e.stopPropagation(),
                                actions.download([item])
                              )}
                            >
                              <Download size={18} />
                            </IconButton>
                          )}
                        {(!item.caps || item.caps.edit) && (
                          <IconButton
                            label="Rename"
                            className="size-8"
                            onClick={(e) => (
                              e.stopPropagation(),
                              actions.ask({ kind: "rename", item })
                            )}
                          >
                            <Pencil size={18} />
                          </IconButton>
                        )}
                        <IconButton
                          label={
                            item.starred
                              ? "Remove from Starred"
                              : "Add to Starred"
                          }
                          className="size-8"
                          onClick={(e) => (
                            e.stopPropagation(),
                            actions.star([item], !item.starred)
                          )}
                        >
                          <Star
                            size={18}
                            className={item.starred ? "fill-current" : ""}
                          />
                        </IconButton>
                      </span>
                    )}
                    <IconButton
                      label="More actions"
                      className="size-8"
                      onClick={(e) => menuFromEvent(e, item, true)}
                    >
                      <MoreVertical size={18} />
                    </IconButton>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <div className="flex flex-col gap-4 pt-2">
          {(() => {
            const card = (item: Item, i: number) => {
              const on = selected.has(item.id);
              return (
                <div
                  key={item.id}
                  data-card
                  data-index={i}
                  onClick={(e) => onRowClick(e, i)}
                  onDoubleClick={(e) => onRowDoubleClick(e, i)}
                  onContextMenu={(e) => menuFromEvent(e, item)}
                  {...dnd(item)}
                  className={cx(
                    dropId === item.id && "ring-2 ring-primary",
                    "group relative flex flex-col rounded-2xl select-none transition-colors",
                    item.type === "folder" ? "self-start" : "px-1 pb-1",
                    on
                      ? "bg-primary-soft text-primary-soft-foreground"
                      : "bg-muted hover:bg-[var(--muted-hover)]",
                    focus === i &&
                      !on &&
                      "outline-2 outline-offset-2 outline-primary",
                  )}
                >
                  <div
                    className={cx(
                      "flex items-center gap-3",
                      item.type === "folder"
                        ? "h-12 pr-1 pl-4"
                        : "h-12 pr-0 pl-3",
                    )}
                  >
                    <FileIcon item={item} size={20} />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                      {item.name}
                    </span>
                    <ScanChip status={item.scanStatus} />
                    <IconButton
                      label="More actions"
                      className="size-8"
                      onClick={(e) => menuFromEvent(e, item, true)}
                    >
                      <MoreVertical size={18} />
                    </IconButton>
                  </div>
                  {item.type !== "folder" && (
                    <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-card">
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : hasContentPreview(item) ? (
                        <ContentThumb item={item} fallback={<FileIcon item={item} size={64} />} />
                      ) : (
                        <FileIcon item={item} size={64} />
                      )}
                    </div>
                  )}
                </div>
              );
            };
            const indexed = items.map((item, i) => ({ item, i }));
            const folders = indexed.filter((x) => x.item.type === "folder");
            const rest = indexed.filter((x) => x.item.type !== "folder");
            const grid = (xs: typeof indexed) => (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-4">
                {xs.map((x) => card(x.item, x.i))}
              </div>
            );
            if (!folders.length || !rest.length) return grid(indexed);
            return (
              <>
                <h3 className="font-display text-[14px] font-medium">
                  Folders
                </h3>
                {grid(folders)}
                <h3 className="mt-2 font-display text-[14px] font-medium">
                  Files
                </h3>
                {grid(rest)}
              </>
            );
          })()}
        </div>
      )}
      {menu && (
        <Menu
          at={menu.at}
          items={actions.menuFor(menu.item, { trash, folderRole })}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

function SortHead({
  label,
  by,
  sort,
  onSort,
  disabled,
}: {
  label: string;
  by: Sort["by"];
  sort: Sort;
  onSort: (b: Sort["by"]) => void;
  disabled?: boolean;
}) {
  if (disabled) return <span>{label}</span>;
  const active = sort.by === by;
  return (
    <button
      onClick={() => onSort(by)}
      className={cx(
        "inline-flex items-center gap-1 text-left hover:text-ink",
        active && "text-ink",
      )}
    >
      {label}
      {active &&
        (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </button>
  );
}

/** Virus scan state, shown only when it matters. */
export function ScanChip({ status }: { status?: Item["scanStatus"] }) {
  if (status === "infected")
    return (
      <span className="shrink-0 rounded bg-danger-soft px-1.5 py-0.5 text-[12px] font-medium text-danger">
        Blocked
      </span>
    );
  if (status === "pending")
    return <span className="shrink-0 text-[12px] text-faint">Scanning…</span>;
  return null;
}
