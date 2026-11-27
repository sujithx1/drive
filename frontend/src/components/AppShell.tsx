import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { Activity, Check, Clock, FileSpreadsheet, FileText, Database, MonitorSmartphone, Files, Webhook, FolderPlus, FolderUp, ScrollText, ShieldCheck, UserRound, HardDrive, HelpCircle, Home, Keyboard, Link2, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Plus, Star, Trash2, Upload, Users, UsersRound } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { clearSession } from '../api/client';
import { api } from '../api/drive';
import { ActionsProvider, useActions } from '../lib/actions';
import { bytes } from '../lib/format';
import { getTheme, setTheme, type Theme } from '../lib/theme';
import { addFolderUploads, addUploads, setUploadDoneHandler } from '../lib/uploads';
import { CommandBox } from './CommandBox';
import { DetailsPanel } from './DetailsPanel';
import { Avatar } from './dialogs';
import { UploadTray } from './UploadTray';
import { AdminConfirmHost } from './people-admin';
import { Button, IconButton, Menu, Spinner, cx, type MenuItem } from './ui';

/** Where "New" puts things: the folder on screen (if the person may add to it), else My drive. */
export interface Target {
  folderId: string | null;
  canAdd: boolean;
  label: string;
  /** Which sidebar entry a folder belongs to. */
  root: 'my' | 'shared';
  /** The folder on screen is a vault: uploads are encrypted, nothing else can be added. */
  vaultId?: string | null;
}
const TargetCtx = createContext<{ target: Target; setTarget: (t: Target) => void; openUpload: () => void; openFolderUpload: () => void } | null>(null);
export const useTarget = () => useContext(TargetCtx)!;

const myDrive: Target = { folderId: null, canAdd: true, label: 'My drive', root: 'my' };

export function AppShell() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, retry: false, staleTime: 5 * 60_000 });
  const navigate = useNavigate();
  const [target, setTarget] = useState<Target>(myDrive);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const where = target.canAdd ? target : myDrive;
  // React does not know this attribute; set it by hand.
  useEffect(() => folderInput.current?.setAttribute('webkitdirectory', ''));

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

  return (
    <TargetCtx.Provider value={{ target, setTarget, openUpload: () => fileInput.current?.click(), openFolderUpload: () => folderInput.current?.click() }}>
      <ActionsProvider>
        <Shell where={where} />
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) addUploads(files, where.folderId, where.vaultId);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) void addFolderUploads(files.map((file) => ({ file, path: file.webkitRelativePath || file.name })), where.folderId);
            e.target.value = '';
          }}
        />
      </ActionsProvider>
    </TargetCtx.Provider>
  );
}

function Shell({ where }: { where: Target }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const actions = useActions();
  const { target, openUpload, openFolderUpload } = useTarget();
  const user = qc.getQueryData<{ id: string; name: string; role: string; personal?: boolean }>(['me'])!;
  const usage = useQuery({ queryKey: ['usage'], queryFn: api.usage });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: (MenuItem | 'sep')[] } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('drive:nav') === 'collapsed';
    } catch {
      return false;
    }
  });

  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    setUploadDoneHandler(() => {
      void qc.invalidateQueries({ queryKey: ['list'] });
      void qc.invalidateQueries({ queryKey: ['usage'] });
    });
  }, [qc]);

  const toggleNav = () => {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem('drive:nav', collapsed ? 'open' : 'collapsed');
    } catch {
      /* ignore */
    }
  };

  const viewOnly = !!user.personal;
  const newItems: (MenuItem | 'sep')[] = viewOnly
    ? [{ label: 'Personal device: view only', disabled: true, onSelect: () => {} }]
    : where.vaultId
      ? [{ label: `Upload files to ${where.label} (encrypted)`, icon: <Upload size={15} />, onSelect: openUpload }]
      : [
    { label: 'New document', icon: <FileText size={15} />, onSelect: () => actions.ask({ kind: 'doc', parentId: where.folderId, label: where.label }) },
    { label: 'New spreadsheet', icon: <FileSpreadsheet size={15} />, onSelect: () => actions.ask({ kind: 'sheet', parentId: where.folderId, label: where.label }) },
    'sep',
    { label: `New folder in ${where.label}`, icon: <FolderPlus size={15} />, onSelect: () => actions.ask({ kind: 'folder', parentId: where.folderId, label: where.label }) },
    { label: `Upload files to ${where.label}`, icon: <Upload size={15} />, onSelect: openUpload },
    { label: `Upload folder to ${where.label}`, icon: <FolderUp size={15} />, onSelect: openFolderUpload },
    'sep',
    { label: 'Link to a web page…', icon: <Link2 size={15} />, onSelect: () => actions.ask({ kind: 'link', parentId: where.folderId, label: where.label }) },
  ];
  const menuAt = (e: React.MouseEvent, items: (MenuItem | 'sep')[], alignRight = false) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ at: { x: alignRight ? r.right - 220 : r.left, y: r.bottom + 4 }, items });
  };

  const inFolder = path.startsWith('/folder');
  // Documents and spreadsheets use the whole window (their own top bar).
  if (/^\/(doc|sheet)\//.test(path)) {
    return (
      <>
        <div className="flex h-full">
          <main className="min-w-0 flex-1">
            <Outlet />
          </main>
          {actions.detailsId && (
            <div className="fixed inset-0 z-30 bg-panel sm:static sm:z-auto">
              <DetailsPanel key={actions.detailsId} id={actions.detailsId} />
            </div>
          )}
        </div>
        <AdminConfirmHost />
      </>
    );
  }
  const nav = (small: boolean) => (
    <aside className={cx('flex h-full shrink-0 flex-col border-r border-line bg-bg py-4 transition-[width]', small ? 'w-16 items-center px-2' : 'w-60 px-3')}>
      <div className={cx('mb-5 flex items-center gap-2', small ? 'justify-center' : 'px-2')}>
        <img src="/favicon.svg" alt="" className="size-6" />
        {!small && <span className="flex-1 text-[15px] font-semibold tracking-tight">Drive</span>}
        {!small && (
          <IconButton label="Collapse navigation" className="hidden md:inline-flex" onClick={toggleNav}>
            <PanelLeftClose size={16} />
          </IconButton>
        )}
      </div>
      {small && (
        <IconButton label="Expand navigation" className="mb-3" onClick={toggleNav}>
          <PanelLeftOpen size={16} />
        </IconButton>
      )}
      <Button variant="primary" title="New" className={cx('mb-4 h-10', small ? 'w-10 px-0' : 'w-full justify-start px-4')} onClick={(e) => menuAt(e, newItems)}>
        <Plus size={17} /> {!small && 'New'}
      </Button>
      <nav className={cx('flex flex-col gap-0.5', small && 'items-center')}>
        <NavLink small={small} to="/" icon={<Home size={16} />} active={path === '/'}>
          Home
        </NavLink>
        <NavLink small={small} to="/my" icon={<HardDrive size={16} />} active={path === '/my' || (inFolder && target.root === 'my')}>
          My drive
        </NavLink>
        <NavLink small={small} to="/shared" icon={<UsersRound size={16} />} active={path === '/shared' || (inFolder && target.root === 'shared')}>
          Shared with me
        </NavLink>
        <NavLink small={small} to="/recent" icon={<Clock size={16} />} active={path === '/recent'}>
          Recent
        </NavLink>
        <NavLink small={small} to="/starred" icon={<Star size={16} />} active={path === '/starred'}>
          Starred
        </NavLink>
        <NavLink small={small} to="/trash" icon={<Trash2 size={16} />} active={path === '/trash'}>
          Trash
        </NavLink>
        {user.role === 'admin' && (
          <>
            <div className="my-2 w-full border-t border-line" />
            {!small && <p className="px-3 pb-1 text-[11px] font-medium text-faint">Admin</p>}
            <NavLink small={small} to="/admin" icon={<Users size={16} />} active={path === '/admin'}>
              People
            </NavLink>
            <NavLink small={small} to="/admin/rules" icon={<ShieldCheck size={16} />} active={path === '/admin/rules'}>
              Access rules
            </NavLink>
            <NavLink small={small} to="/admin/files" icon={<Files size={16} />} active={path === '/admin/files'}>
              Files
            </NavLink>
            <NavLink small={small} to="/admin/links" icon={<Link2 size={16} />} active={path === '/admin/links'}>
              External links
            </NavLink>
            <NavLink small={small} to="/admin/audit" icon={<ScrollText size={16} />} active={path === '/admin/audit'}>
              Audit log
            </NavLink>
            <NavLink small={small} to="/admin/sessions" icon={<MonitorSmartphone size={16} />} active={path === '/admin/sessions'}>
              Sessions
            </NavLink>
            <NavLink small={small} to="/admin/storage" icon={<Database size={16} />} active={path === '/admin/storage'}>
              Storage
            </NavLink>
            <NavLink small={small} to="/admin/integrations" icon={<Webhook size={16} />} active={path === '/admin/integrations'}>
              API &amp; webhooks
            </NavLink>
            <NavLink small={small} to="/admin/health" icon={<Activity size={16} />} active={path === '/admin/health'}>
              Health
            </NavLink>
          </>
        )}
      </nav>
      {!small && usage.data && (
        <div className="mt-auto px-2 text-[12px] text-muted">
          {usage.data.quota !== null && (
            <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-hover" role="progressbar" aria-valuenow={Math.round((usage.data.used / usage.data.quota) * 100)}>
              <div
                className={cx('h-full rounded-full', usage.data.used / usage.data.quota > 0.9 ? 'bg-danger' : 'bg-accent')}
                style={{ width: `${Math.min(100, (usage.data.used / usage.data.quota) * 100)}%` }}
              />
            </div>
          )}
          <div className="tabular">
            {bytes(usage.data.used)}
            {usage.data.quota !== null ? ` of ${bytes(usage.data.quota)}` : ''} used
          </div>
          <div className="mt-0.5 text-faint">
            {usage.data.files} file{usage.data.files === 1 ? '' : 's'}
            {usage.data.inTrash > 0 && ` · ${bytes(usage.data.inTrash)} in trash`}
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <>
      <div className="flex h-full">
        <div className="hidden md:block">{nav(collapsed)}</div>
        {drawer && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div className="h-full shadow-xl">{nav(false)}</div>
            <div className="flex-1 bg-black/30" onClick={() => setDrawer(false)} />
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {user.personal && (
            <div className="flex h-7 shrink-0 items-center justify-center bg-ink text-[12px] text-bg">Personal device · view only</div>
          )}
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 sm:px-5">
            <IconButton label="Menu" className="md:hidden" onClick={() => setDrawer(true)}>
              <MenuIcon size={18} />
            </IconButton>
            <CommandBox />
            <div className="ml-auto flex items-center gap-1">
              <IconButton
                label="Help"
                onClick={(e) =>
                  menuAt(
                    e,
                    [
                      { label: 'Keyboard shortcuts', icon: <Keyboard size={15} />, onSelect: () => actions.ask({ kind: 'shortcuts' }) },
                      { label: 'User guide', icon: <HelpCircle size={15} />, onSelect: () => navigate({ to: '/help' }) },
                    ],
                    true,
                  )
                }
              >
                <HelpCircle size={18} />
              </IconButton>
              <button
                className="flex items-center gap-2 rounded-md py-1 pr-2 pl-1 hover:bg-hover"
                onClick={(e) =>
                  menuAt(
                    e,
                    [
                      { label: 'Profile & security', icon: <UserRound size={15} />, onSelect: () => navigate({ to: '/account' }) },
                      'sep',
                      ...(['system', 'light', 'dark'] as Theme[]).map((t) => ({
                        label: `${t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'} theme`,
                        icon: getTheme() === t ? <Check size={15} /> : <span />,
                        onSelect: () => setTheme(t),
                      })),
                      'sep',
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
                    ],
                    true,
                  )
                }
              >
                <Avatar name={user.name} />
                <span className="hidden text-[13px] lg:inline">{user.name}</span>
              </button>
            </div>
          </header>
          <div className="flex min-h-0 flex-1">
            <main className="min-w-0 flex-1 overflow-y-auto pb-20 md:pb-0">
              <Outlet />
            </main>
            {actions.detailsId && (
              <div className="fixed inset-0 z-30 bg-panel sm:static sm:z-auto">
                <DetailsPanel key={actions.detailsId} id={actions.detailsId} />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Phone: tabs at the bottom and a round New button. */}
      <nav className="fixed right-0 bottom-0 left-0 z-20 grid grid-cols-4 border-t border-line bg-panel md:hidden">
        <Tab to="/" icon={<Home size={18} />} active={path === '/'} label="Home" />
        <Tab to="/shared" icon={<UsersRound size={18} />} active={path === '/shared'} label="Shared" />
        <Tab to="/starred" icon={<Star size={18} />} active={path === '/starred'} label="Starred" />
        <Tab to="/my" icon={<HardDrive size={18} />} active={path === '/my' || inFolder} label="Files" />
      </nav>
      <button
        aria-label="New"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ at: { x: r.right - 240, y: r.top - 150 }, items: newItems });
        }}
        className="fixed right-4 bottom-20 z-20 flex size-14 items-center justify-center rounded-full bg-accent text-accent-ink shadow-lg md:hidden"
      >
        <Plus size={24} />
      </button>

      <UploadTray />
      <AdminConfirmHost />
      {menu && <Menu at={menu.at} items={menu.items} onClose={() => setMenu(null)} />}
    </>
  );
}

function NavLink({ to, icon, active, small, children }: { to: string; icon: ReactNode; active: boolean; small: boolean; children: string }) {
  return (
    <Link
      to={to}
      title={small ? children : undefined}
      className={cx(
        'flex h-9 items-center gap-3 rounded-md text-[13px] transition-colors',
        small ? 'w-10 justify-center' : 'px-3',
        active ? 'bg-accent-soft font-medium text-accent' : 'text-ink hover:bg-hover',
      )}
    >
      {icon}
      {!small && children}
    </Link>
  );
}

function Tab({ to, icon, label, active }: { to: string; icon: ReactNode; label: string; active: boolean }) {
  return (
    <Link to={to} className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px]', active ? 'text-accent' : 'text-muted')}>
      {icon}
      {label}
    </Link>
  );
}
