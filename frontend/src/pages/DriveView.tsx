import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderInput,
  FolderPlus,
  FolderUp,
  Info,
  LayoutGrid,
  List,
  Pencil,
  Share2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useEffect, useState, type DragEvent } from "react";
import {
  api,
  type Item,
  type Listing,
  type User,
  type View,
} from "../api/drive";
import { useTarget } from "../components/AppShell";
import { FileList, type Layout } from "../components/FileList";
import {
  Button,
  IconButton,
  Menu,
  Spinner,
  Stamp,
  cx,
  useToast,
} from "../components/ui";
import {
  FilterChips,
  applyFilters,
  noFilters,
  type Filters,
} from "../components/filters";
import { useDropTarget } from "../lib/dragmove";
import {
  SelectionSlot,
  SelectionSlotProvider,
} from "../components/selection-slot";
import { useActions } from "../lib/actions";
import { addFolderUploads, addUploads, filesFromDrop } from "../lib/uploads";
import { VaultBanner } from "../components/vault";

type Where = { view: View } | { folderId: string } | { search: string };

const titles: Record<View, string> = {
  my: "My Drive",
  shared: "Shared with me",
  recent: "Recent",
  starred: "Starred",
  trash: "Trash",
};
const empty: Record<
  View | "folder" | "search",
  { title: string; hint: string }
> = {
  my: {
    title: "A place for all of your files",
    hint: "Drag your files and folders here or use the New button to upload",
  },
  folder: { title: "Drop files here", hint: "or use the New button" },
  shared: {
    title: "Nothing shared with you",
    hint: "When someone shares a file or folder with you, it shows up here.",
  },
  recent: {
    title: "No recent files",
    hint: "Files you open, and your own files that change, show up here.",
  },
  starred: {
    title: "No starred items",
    hint: "Star the files and folders you use most to find them quickly.",
  },
  trash: {
    title: "Trash is empty",
    hint: "Items in the trash are deleted for good after 30 days.",
  },
  search: { title: "No matches", hint: "Try another part of the name." },
};

export const useLayout = (): [Layout, (l: Layout) => void] => {
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      return localStorage.getItem("drive:layout") === "grid" ? "grid" : "list";
    } catch {
      return "list";
    }
  });
  return [
    layout,
    (l) => {
      setLayout(l);
      try {
        localStorage.setItem("drive:layout", l);
      } catch {
        /* ignore */
      }
    },
  ];
};

/** Drive's list/grid toggle: one outlined pill, the chosen half filled with a check. */
export function LayoutSwitch({
  layout,
  onChange,
}: {
  layout: Layout;
  onChange: (l: Layout) => void;
}) {
  const opt = (value: Layout, label: string, icon: React.ReactNode) => (
    <button
      aria-pressed={layout === value}
      aria-label={`${label} layout`}
      title={`${label} layout`}
      onClick={() => onChange(value)}
      className={cx(
        "flex h-full w-14 items-center justify-center gap-1 transition-colors",
        layout === value
          ? "bg-primary-soft text-primary-soft-foreground"
          : "text-muted-foreground hover:bg-accent",
      )}
    >
      {layout === value && <Check size={16} />}
      {icon}
    </button>
  );
  return (
    <div
      className="flex h-8 divide-x divide-faint overflow-hidden rounded-full border border-faint"
      role="group"
      aria-label="Layout"
    >
      {opt("list", "List", <List size={18} />)}
      {opt("grid", "Grid", <LayoutGrid size={18} />)}
    </div>
  );
}

export function DriveView(where: Where) {
  const actions = useActions();
  const toast = useToast();
  const { setTarget, openUpload, openFolderUpload } = useTarget();
  const key =
    "folderId" in where
      ? where.folderId
      : "search" in where
        ? `search:${where.search}`
        : where.view;
  const list = useQuery({
    queryKey: ["list", key],
    queryFn: async (): Promise<Listing> =>
      "search" in where
        ? {
            folder: null,
            root: "my",
            path: [],
            items: await api.search(where.search),
          }
        : api.list(
            "folderId" in where
              ? { folder: where.folderId }
              : { view: where.view },
          ),
  });
  const [layout, setLayout] = useLayout();
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [rootMenu, setRootMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const [folderMenu, setFolderMenu] = useState<{ x: number; y: number } | null>(
    null,
  );

  const isTrash = "view" in where && where.view === "trash";
  const folder = list.data?.folder ?? null;
  const me = useQueryClient().getQueryData<User>(["me"]);
  const canAdd = me?.personal
    ? false
    : "folderId" in where
      ? !!folder?.caps.edit
      : "view" in where && where.view === "my";
  const kind =
    "folderId" in where ? "folder" : "search" in where ? "search" : where.view;
  const root = list.data?.root === "shared" ? "shared" : "my";

  useEffect(() => {
    if ("folderId" in where && folder)
      setTarget({
        folderId: folder.id,
        canAdd,
        label: folder.name,
        root,
        vaultId: folder.vaultId,
      });
    else
      setTarget({
        folderId: null,
        canAdd: true,
        label: "My drive",
        root: "my",
      });
  }, [folder?.id, folder?.name, folder?.vaultId, canAdd, root, setTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  // The current folder as an item, for its own menu.
  const folderItem: Item | null =
    folder && list.data
      ? ({
          id: folder.id,
          type: "folder",
          name: folder.name,
          ownerId: folder.ownerId,
          parentId: null,
          role: folder.role,
          caps: folder.caps,
          vaultId: folder.vaultId,
        } as Item)
      : null;

  const filtering = !!(filters.type || filters.people || filters.modified);
  const showOpened = kind === "recent";
  const items = applyFilters(list.data?.items ?? [], filters, (i) =>
    isTrash
      ? i.trashedAt!
      : showOpened && i.openedAt
        ? i.openedAt
        : i.updatedAt,
  );
  useEffect(() => setFilters(noFilters), [key]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!canAdd) return;
    const target = folder?.id ?? null;
    filesFromDrop(e.dataTransfer)
      .then((entries) => {
        if (folder?.vaultId) {
          if (entries.some((x) => x.path.includes("/")))
            throw new Error(
              "A vault holds files only: drop files, not folders",
            );
          return addUploads(
            entries.map((x) => x.file),
            target,
            folder.vaultId,
          );
        }
        if (entries.some((x) => x.path.includes("/")))
          return addFolderUploads(entries, target);
        if (entries.length)
          addUploads(
            entries.map((x) => x.file),
            target,
          );
      })
      .catch((err: Error) => toast(err.message, "error"));
  };

  return (
    <SelectionSlotProvider>
      <div
        className="relative min-h-full"
        onDragOver={(e) => {
          if (!canAdd || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
        onDrop={onDrop}
      >
        <div className="px-4 pb-6 sm:px-6">
          <div className="flex min-h-16 flex-wrap items-center gap-2 pt-2">
            <Heading
              where={where}
              listing={list.data}
              vault={!!folder?.vaultId}
              onFolderMenu={(at) => setFolderMenu(at)}
              onRootMenu={
                kind === "my" && canAdd ? (at) => setRootMenu(at) : undefined
              }
            />
            {list.data && (
              <span className="font-mono text-[12px] text-muted-foreground tabular">
                {items.length === (list.data.items.length ?? 0)
                  ? `${items.length} ${items.length === 1 ? "item" : "items"}`
                  : `${items.length} of ${list.data.items.length}`}
              </span>
            )}
          </div>
          <div className="mb-2 flex min-h-10 flex-wrap items-center gap-2">
            <SelectionSlot>
              <FilterChips
                items={list.data?.items ?? []}
                value={filters}
                onChange={setFilters}
                meId={me?.id}
                people={kind !== "my"}
              />
            </SelectionSlot>
            <div className="ml-auto flex items-center gap-1">
              <LayoutSwitch layout={layout} onChange={setLayout} />
              {folderItem && (
                <IconButton
                  label="View details"
                  className="size-10"
                  onClick={() =>
                    actions.showDetails(
                      actions.detailsId ? null : folderItem.id,
                    )
                  }
                >
                  <Info size={20} />
                </IconButton>
              )}
            </div>
          </div>
          {"folderId" in where && folder && !canAdd && (
            <p className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-muted px-4 py-3 text-[14px] text-muted-foreground">
              {me?.personal
                ? "Personal device: view only."
                : folder.role === "viewer"
                  ? "You can view this folder but not add to it."
                  : "Not allowed by policy: this folder is view only for you."}
              {folder.role === "viewer" && !me?.personal && folderItem && (
                <button
                  className="font-medium text-primary hover:underline"
                  onClick={() =>
                    actions.ask({ kind: "request", item: folderItem })
                  }
                >
                  Request edit access
                </button>
              )}
            </p>
          )}
          {folder?.vaultId && (
            <VaultBanner vaultId={folder.vaultId} name={folder.name} />
          )}
          {isTrash && (list.data?.items.length ?? 0) > 0 && (
            <div className="mb-3 flex min-h-12 flex-wrap items-center gap-3 rounded-lg bg-muted py-1.5 pr-2 pl-4 text-[14px]">
              <span className="text-muted-foreground">
                Items in the trash are deleted forever after 30 days
              </span>
              <Button
                variant="ghost"
                className="ml-auto text-primary"
                onClick={() => actions.ask({ kind: "empty" })}
              >
                Empty trash
              </Button>
            </div>
          )}

          {list.isLoading ? (
            <div className="flex justify-center py-20">
              <Spinner />
            </div>
          ) : list.error ? (
            <div className="py-20 text-center">
              <p className="text-[14px]">{(list.error as Error).message}</p>
              <Link
                to="/my"
                className="mt-2 inline-block text-[14px] font-medium text-primary hover:underline"
              >
                Back to My Drive
              </Link>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center py-24 text-center">
              <p className="font-display text-[22px]">
                {filtering ? "No files match your filters" : empty[kind].title}
              </p>
              <p className="mx-auto mt-2 max-w-sm text-[14px] text-muted-foreground">
                {filtering ? "Clear a filter to see more." : empty[kind].hint}
              </p>
              {filtering && (
                <Button
                  variant="ghost"
                  className="mt-3 text-primary"
                  onClick={() => setFilters(noFilters)}
                >
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <FileList
              items={items}
              layout={layout}
              trash={isTrash}
              fixedOrder={kind === "recent" || isTrash}
              showOpened={showOpened}
              folderRole={folder?.role}
            />
          )}
        </div>

        {dragging && (
          <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-primary-soft/80">
            <p className="rounded-full bg-popover px-5 py-2.5 text-[14px] font-medium text-primary shadow-pop">
              Drop to upload to {folder?.name ?? "My drive"}
            </p>
          </div>
        )}
        {rootMenu && (
          <Menu
            at={rootMenu}
            onClose={() => setRootMenu(null)}
            items={[
              {
                label: "New folder",
                icon: <FolderPlus size={15} />,
                onSelect: () =>
                  actions.ask({
                    kind: "folder",
                    parentId: null,
                    label: "My drive",
                  }),
              },
              "sep",
              {
                label: "File upload",
                icon: <Upload size={15} />,
                onSelect: openUpload,
              },
              {
                label: "Folder upload",
                icon: <FolderUp size={15} />,
                onSelect: openFolderUpload,
              },
            ]}
          />
        )}
        {folderMenu && folderItem && (
          <Menu
            at={folderMenu}
            onClose={() => setFolderMenu(null)}
            items={[
              {
                label: "Share",
                icon: <Share2 size={15} />,
                disabled: !folder?.caps.share,
                hint: "Not allowed by policy",
                onSelect: () =>
                  actions.ask({ kind: "share", items: [folderItem] }),
              },
              {
                label: "Rename",
                icon: <Pencil size={15} />,
                disabled: !canAdd,
                onSelect: () =>
                  actions.ask({ kind: "rename", item: folderItem }),
              },
              {
                label: "Move to…",
                icon: <FolderInput size={15} />,
                disabled: !canAdd,
                onSelect: () =>
                  actions.ask({ kind: "move", items: [folderItem] }),
              },
              {
                label: "Details",
                icon: <Info size={15} />,
                onSelect: () => actions.showDetails(folderItem.id),
              },
              ...(me?.role === "admin"
                ? [
                    {
                      label: "Access rules…",
                      icon: <ShieldCheck size={15} />,
                      onSelect: () =>
                        actions.ask({ kind: "rules", item: folderItem }),
                    },
                  ]
                : []),
              {
                label: "Copy link",
                icon: <Copy size={15} />,
                onSelect: () => actions.copyLink(folderItem),
              },
            ]}
          />
        )}
      </div>
    </SelectionSlotProvider>
  );
}

/** Drive's page title: a name in 24px, a breadcrumb inside folders, ▾ for the menu of what is on screen. */
function Heading({
  where,
  listing,
  vault,
  onFolderMenu,
  onRootMenu,
}: {
  where: Where;
  listing?: Listing;
  vault?: boolean;
  onFolderMenu: (at: { x: number; y: number }) => void;
  onRootMenu?: (at: { x: number; y: number }) => void;
}) {
  const title = "text-[24px] leading-tight font-semibold";
  const pill =
    "flex h-10 min-w-0 items-center gap-1 rounded-full px-3 -ml-1 transition-colors hover:bg-accent";
  const at = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };
  if ("search" in where)
    return (
      <h1 className={cx(title, "px-2")}>Search results for “{where.search}”</h1>
    );
  if ("view" in where) {
    return onRootMenu ? (
      <h1 className={title}>
        <button className={pill} onClick={(e) => onRootMenu(at(e))}>
          {titles[where.view]}
          <ChevronDown size={20} className="text-muted-foreground" />
        </button>
      </h1>
    ) : (
      <h1 className={cx(title, "px-2")}>{titles[where.view]}</h1>
    );
  }
  if (!listing) return <h1 className={title}>&nbsp;</h1>;
  const rootLabel = listing.root === "my" ? "My Drive" : "Shared with me";
  const rootTo = listing.root === "my" ? "/my" : "/shared";
  const trail = listing.path;
  return (
    <nav
      aria-label="Folder path"
      className={cx(
        "flex min-w-0 flex-wrap items-center gap-0.5 font-display",
        title,
      )}
    >
      <DropCrumb
        folderId={listing.root === "my" ? null : undefined}
        label={rootLabel}
      >
        {(over, props) => (
          <Link
            to={rootTo}
            {...props}
            className={cx(
              "flex h-10 items-center rounded-full px-3 text-muted-foreground transition-colors hover:bg-accent",
              over && "bg-primary-soft text-primary-soft-foreground",
            )}
          >
            {rootLabel}
          </Link>
        )}
      </DropCrumb>
      {trail.map((p, i) => (
        <span key={p.id} className="flex min-w-0 items-center gap-0.5">
          <ChevronRight size={20} className="shrink-0 text-muted-foreground" />
          {i === trail.length - 1 ? (
            <button
              className={cx(pill, "ml-0")}
              aria-label={`${p.name}: folder actions`}
              onClick={(e) => onFolderMenu(at(e))}
            >
              <span className="truncate">{p.name}</span>
              <ChevronDown
                size={20}
                className="shrink-0 text-muted-foreground"
              />
            </button>
          ) : (
            <DropCrumb folderId={p.id} label={p.name}>
              {(over, props) => (
                <Link
                  to="/folder/$folderId"
                  params={{ folderId: p.id }}
                  {...props}
                  className={cx(
                    "flex h-10 items-center truncate rounded-full px-3 text-muted-foreground transition-colors hover:bg-accent",
                    over && "bg-primary-soft text-primary-soft-foreground",
                  )}
                >
                  {p.name}
                </Link>
              )}
            </DropCrumb>
          )}
        </span>
      ))}
      {vault && (
        <span className="ml-2 flex items-center">
          <Stamp
            kind="encrypted"
            title="Files here are encrypted on your device before upload"
          >
            Encrypted vault
          </Stamp>
        </span>
      )}
    </nav>
  );
}

/** A breadcrumb that takes dragged items (folderId undefined: not a drop target, e.g. Shared with me). */
function DropCrumb({
  folderId,
  label,
  children,
}: {
  folderId: string | null | undefined;
  label: string;
  children: (
    over: boolean,
    props: ReturnType<typeof useDropTarget>["props"] | object,
  ) => React.ReactNode;
}) {
  const drop = useDropTarget(folderId ?? null, label);
  return (
    <>
      {folderId === undefined
        ? children(false, {})
        : children(drop.over, drop.props)}
    </>
  );
}
