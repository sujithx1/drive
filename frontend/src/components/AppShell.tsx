import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { Clock, FolderPlus, HardDrive, LogOut, Menu as MenuIcon, Plus, Search, Star, Trash2, Upload, Users, UsersRound, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { clearSession } from '../api/client';
import { api } from '../api/drive';
import { bytes } from '../lib/format';
import { addUploads, setUploadDoneHandler } from '../lib/uploads';
import { Avatar, NameDialog } from './dialogs';
import { UploadTray } from './UploadTray';
import { Button, Menu, Spinner, cx, useToast } from './ui';

/** Where "New" puts things: the folder on screen (if the person may add to it), else My drive. */
export interface Target {
  folderId: string | null;
  canAdd: boolean;
  label: string;
  /** Which sidebar entry a folder belongs to. */
  root: 'my' | 'shared';
}
const TargetCtx = createContext<{ target: Target; setTarget: (t: Target) => void; openUpload: () => void; newFolder: () => void } | null>(null);
export const useTarget = () => useContext(TargetCtx)!;

const myDrive: Target = { folderId: null, canAdd: true, label: 'My drive', root: 'my' };

export function AppShell() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, retry: false, staleTime: 5 * 60_000 });
  const usage = useQuery({ queryKey: ['usage'], queryFn: api.usage });
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [target, setTarget] = useState<Target>(myDrive);
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null);
  const [userMenu, setUserMenu] = useState<{ x: number; y: number } | null>(null);
  const [naming, setNaming] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const path = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    setUploadDoneHandler(() => {
      void qc.invalidateQueries({ queryKey: ['list'] });
      void qc.invalidateQueries({ queryKey: ['usage'] });
    });
  }, [qc]);

  const where = target.canAdd ? target : myDrive;
  const ctx = { target, setTarget, openUpload: () => fileInput.current?.click(), newFolder: () => setNaming(true) };

  if (me.isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (me.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-sm text-[14px]">{(me.error as Error).message}</p>
        <Button
          onClick={() => {
            clearSession();
            void navigate({ to: '/sign-in', search: { r: undefined } });
          }}
        >
          Sign in again
        </Button>
      </div>
    );
  }
  const user = me.data!;

  const sidebar = (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-line bg-bg px-3 py-4">
      <div className="mb-5 flex items-center gap-2 px-2">
        <img src="/favicon.svg" alt="" className="size-6" />
        <span className="text-[15px] font-semibold tracking-tight">Drive</span>
      </div>
      <Button variant="primary" className="mb-4 h-10 w-full justify-start px-4" onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setNewMenu({ x: r.left, y: r.bottom + 4 });
      }}>
        <Plus size={17} /> New
      </Button>
      <nav className="flex flex-col gap-0.5">
        <NavLink to="/" icon={<HardDrive size={16} />} active={path === '/' || (path.startsWith('/folder') && target.root === 'my')}>
          My drive
        </NavLink>
        <NavLink to="/shared" icon={<UsersRound size={16} />} active={path === '/shared' || (path.startsWith('/folder') && target.root === 'shared')}>
          Shared with me
        </NavLink>
        <NavLink to="/recent" icon={<Clock size={16} />} active={path === '/recent'}>
          Recent
        </NavLink>
        <NavLink to="/starred" icon={<Star size={16} />} active={path === '/starred'}>
          Starred
        </NavLink>
        <NavLink to="/trash" icon={<Trash2 size={16} />} active={path === '/trash'}>
          Trash
        </NavLink>
        {user.role === 'admin' && (
          <>
            <div className="my-2 border-t border-line" />
            <NavLink to="/admin" icon={<Users size={16} />} active={path === '/admin'}>
              People
            </NavLink>
          </>
        )}
      </nav>
      <div className="mt-auto px-2 text-[12px] text-muted">
        {usage.data && (
          <>
            <div className="tabular">{bytes(usage.data.used)} used</div>
            <div className="mt-0.5 text-faint">
              {usage.data.files} file{usage.data.files === 1 ? '' : 's'}
              {usage.data.inTrash > 0 && ` · ${bytes(usage.data.inTrash)} in trash`}
            </div>
          </>
        )}
      </div>
    </aside>
  );

  return (
    <TargetCtx.Provider value={ctx}>
      <div className="flex h-full">
        <div className="hidden md:block">{sidebar}</div>
        {drawer && (
          <div className="fixed inset-0 z-40 flex md:hidden" onClick={(e) => e.target === e.currentTarget && setDrawer(false)}>
            <div className="h-full shadow-xl">{sidebar}</div>
            <div className="flex-1 bg-black/30" onClick={() => setDrawer(false)} />
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 sm:px-5">
            <button className="rounded-md p-1.5 text-muted hover:bg-hover md:hidden" aria-label="Menu" onClick={() => setDrawer(true)}>
              {drawer ? <X size={18} /> : <MenuIcon size={18} />}
            </button>
            <SearchBox />
            <button
              className="ml-auto flex items-center gap-2 rounded-md py-1 pr-2 pl-1 hover:bg-hover"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setUserMenu({ x: r.right - 200, y: r.bottom + 4 });
              }}
            >
              <Avatar name={user.name} />
              <span className="hidden text-[13px] sm:inline">{user.name}</span>
            </button>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto">
            <Outlet />
          </main>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) addUploads(files, where.folderId);
          e.target.value = '';
        }}
      />
      <UploadTray />

      {newMenu && (
        <Menu
          at={newMenu}
          onClose={() => setNewMenu(null)}
          items={[
            { label: `New folder in ${where.label}`, icon: <FolderPlus size={15} />, onSelect: () => setNaming(true) },
            { label: `Upload files to ${where.label}`, icon: <Upload size={15} />, onSelect: () => fileInput.current?.click() },
          ]}
        />
      )}
      {userMenu && (
        <Menu
          at={userMenu}
          onClose={() => setUserMenu(null)}
          items={[
            {
              label: 'Sign out',
              icon: <LogOut size={15} />,
              onSelect: async () => {
                await api.logout().catch(() => {});
                clearSession();
                qc.clear();
                void navigate({ to: '/sign-in', search: { r: undefined } });
              },
            },
          ]}
        />
      )}
      {naming && (
        <NameDialog
          title={`New folder in ${where.label}`}
          initial="Untitled folder"
          action="Create"
          onClose={() => setNaming(false)}
          onSave={async (name) => {
            await api.createFolder(name, where.folderId);
            await qc.invalidateQueries({ queryKey: ['list'] });
            toast('Folder created');
          }}
        />
      )}
    </TargetCtx.Provider>
  );
}

function NavLink({ to, icon, active, children }: { to: string; icon: ReactNode; active: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={cx(
        'flex h-9 items-center gap-3 rounded-md px-3 text-[13px] transition-colors',
        active ? 'bg-accent-soft font-medium text-accent' : 'text-ink hover:bg-hover',
      )}
    >
      {icon}
      {children}
    </Link>
  );
}

function SearchBox() {
  const navigate = useNavigate();
  const current = useRouterState({ select: (s) => (s.location.pathname === '/search' ? ((s.location.search as { q?: string }).q ?? '') : '') });
  const [q, setQ] = useState(current);
  useEffect(() => setQ(current), [current]);
  return (
    <form
      className="relative w-full max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim().length >= 2) void navigate({ to: '/search', search: { q: q.trim() } });
      }}
    >
      <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search files and folders"
        className="h-9 w-full rounded-md border border-transparent bg-hover pr-3 pl-9 text-[13px] placeholder:text-faint focus:border-line focus:bg-panel focus:outline-none"
      />
    </form>
  );
}
