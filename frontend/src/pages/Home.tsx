import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, MoreVertical } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Item, type User } from "../api/drive";
import { useTarget } from "../components/AppShell";
import { FileIcon } from "../components/FileIcon";
import { FileList } from "../components/FileList";
import {
  FilterChips,
  applyFilters,
  noFilters,
  type Filters,
} from "../components/filters";
import {
  SelectionSlot,
  SelectionSlotProvider,
} from "../components/selection-slot";
import { IconButton, Menu, Spinner, cx } from "../components/ui";
import { useActions } from "../lib/actions";
import { LayoutSwitch, useLayout } from "./DriveView";

/** Drive's Home: welcome, filter chips, suggested folders, then suggested files (what you opened lately). */
export function Home() {
  const qc = useQueryClient();
  const me = qc.getQueryData<User>(["me"]);
  const { setTarget } = useTarget();
  const mine = useQuery({
    queryKey: ["list", "my"],
    queryFn: () => api.list({ view: "my" }),
  });
  const shared = useQuery({
    queryKey: ["list", "shared"],
    queryFn: () => api.list({ view: "shared" }),
  });
  const recent = useQuery({
    queryKey: ["list", "recent"],
    queryFn: () => api.list({ view: "recent" }),
  });
  const [layout, setLayout] = useLayout();
  const [filters, setFilters] = useState<Filters>(noFilters);

  useEffect(
    () =>
      setTarget({
        folderId: null,
        canAdd: true,
        label: "My drive",
        root: "my",
      }),
    [setTarget],
  );

  // Suggested folders: the folders you touched most lately, yours and shared with you.
  const folders = [
    ...(mine.data?.items ?? [])
      .filter((i) => i.type === "folder")
      .map((f) => ({ f, where: "In My Drive" })),
    ...(shared.data?.items ?? [])
      .filter((i) => i.type === "folder")
      .map((f) => ({ f, where: "In Shared with me" })),
  ]
    .sort((a, b) => b.f.updatedAt.localeCompare(a.f.updatedAt))
    .slice(0, 8);
  const files = applyFilters(
    recent.data?.items ?? [],
    filters,
    (i) => i.openedAt ?? i.updatedAt,
  ).slice(0, 20);

  return (
    <SelectionSlotProvider>
      <div className="px-4 pb-8 sm:px-6">
        <div className="flex min-h-16 items-center gap-2 pt-2">
          <h1 className="px-2 text-[24px] leading-tight font-normal">Home</h1>
          <span className="ml-auto">
            <LayoutSwitch layout={layout} onChange={setLayout} />
          </span>
        </div>
        <div className="mb-4">
          <SelectionSlot>
            <FilterChips
              items={recent.data?.items ?? []}
              value={filters}
              onChange={setFilters}
              meId={me?.id}
            />
          </SelectionSlot>
        </div>

        {folders.length > 0 && (
          <Section title="Suggested folders">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] sm:gap-3">
              {folders.map(({ f, where }) => (
                <FolderCard key={f.id} folder={f} where={where} />
              ))}
            </div>
          </Section>
        )}

        <Section title="Suggested files">
          {recent.isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner />
            </div>
          ) : files.length ? (
            <FileList items={files} layout={layout} fixedOrder showOpened />
          ) : (
            <div className="py-16 text-center">
              <p className="font-display text-[20px]">
                {filters.type || filters.people || filters.modified
                  ? "No files match your filters"
                  : "Files you open show up here"}
              </p>
              <p className="mt-2 text-[14px] text-muted-foreground">
                Use the New button to create or upload something
              </p>
            </div>
          )}
        </Section>
      </div>
    </SelectionSlotProvider>
  );
}

/** A folder card: grey tile with the folder icon, its name and where it lives. */
function FolderCard({ folder, where }: { folder: Item; where: string }) {
  const actions = useActions();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <Link
        to="/folder/$folderId"
        params={{ folderId: folder.id }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        className="flex h-16 items-center gap-3 rounded-2xl bg-muted pr-0.5 pl-3 sm:h-[72px] sm:gap-4 sm:pr-1 sm:pl-4 transition-colors hover:bg-[var(--muted-hover)]"
      >
        <FileIcon item={folder} size={24} />
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-[14px] font-medium">
            {folder.name}
          </span>
          <span className="truncate text-[12px] text-muted-foreground">
            {where}
          </span>
        </span>
        <IconButton
          label="More actions"
          className="size-9"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right - 192, y: r.bottom + 4 });
          }}
        >
          <MoreVertical size={18} />
        </IconButton>
      </Link>
      {menu && (
        <Menu
          at={menu}
          items={actions.menuFor(folder, {})}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

/** A heading that folds its section away, like Drive's "Suggested folders ▾". */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="mb-4">
      <h2 className="flex h-12 items-center">
        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="-ml-2 flex h-10 items-center gap-2 rounded-full pr-4 pl-2 text-[16px] font-medium transition-colors hover:bg-accent"
        >
          <ChevronDown
            size={20}
            className={cx(
              "text-muted-foreground transition-transform",
              !open && "-rotate-90",
            )}
          />
          {title}
        </button>
      </h2>
      {open && children}
    </section>
  );
}
