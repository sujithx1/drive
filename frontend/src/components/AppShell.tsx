import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { Activity, Clock, Cloud, FileSpreadsheet, FileText, Database, Folder, MonitorSmartphone, Files, Webhook, FolderPlus, FolderUp, Laptop, Menu as MenuIcon, ScrollText, Settings, ShieldCheck, UserRound, HardDrive, HelpCircle, Home, Keyboard, Link2, LogOut, Monitor, Moon, Plus, Star, Sun, Trash2, Upload, Users, UsersRound } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { clearSession } from '../api/client';
import { api } from '../api/drive';
import { ActionsProvider, useActions } from '../lib/actions';
import { bytes } from '../lib/format';
import { ACCENTS, getAccent, getGlass, getTheme, setAccent, setGlass, setTheme, type Accent, type Theme } from '../lib/theme';
import { addFolderUploads, addUploads, setUploadDoneHandler } from '../lib/uploads';
import { CommandBox } from './CommandBox';
import { DetailsPanel } from './DetailsPanel';
import { Avatar } from './dialogs';
import { UploadTray } from './UploadTray';
import { AdminConfirmHost } from './people-admin';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './shadcn/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from './shadcn/sidebar';
import { Button, IconButton, LogoMark, Menu, Spinner, cx, type MenuItem } from './ui';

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
  const { openUpload, openFolderUpload } = useTarget();
  const user = qc.getQueryData<{ id: string; name: string; role: string; personal?: boolean }>(['me'])!;
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: (MenuItem | 'sep')[] } | null>(null);
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem('drive:nav') !== 'collapsed';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    setUploadDoneHandler(() => {
      void qc.invalidateQueries({ queryKey: ['list'] });
      void qc.invalidateQueries({ queryKey: ['usage'] });
    });
  }, [qc]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem('drive:nav', next ? 'open' : 'collapsed');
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
            <div className="fixed inset-0 z-30 bg-popover sm:static sm:z-auto">
              <DetailsPanel key={actions.detailsId} id={actions.detailsId} />
            </div>
          )}
        </div>
        <AdminConfirmHost />
      </>
    );
  }

  return (
    <SidebarProvider open={open} onOpenChange={onOpenChange} className="h-svh min-h-0 flex-col bg-background">
      <TopBar user={user} onHelp={(e) => menuAt(e, [
        { label: 'Keyboard shortcuts', icon: <Keyboard size={15} />, onSelect: () => actions.ask({ kind: 'shortcuts' }) },
        { label: 'User guide', icon: <HelpCircle size={15} />, onSelect: () => navigate({ to: '/help' }) },
      ], true)} />
      <div className="flex min-h-0 flex-1">
        <AppSidebar user={user} path={path} onNew={(e) => menuAt(e, newItems)} />
        <SidebarInset className="h-full min-h-0 min-w-0 overflow-hidden bg-card md:mr-4 md:mb-4 md:rounded-2xl">
          {user.personal && (
            <div className="flex h-9 shrink-0 items-center justify-center gap-2 border-b text-[12px] font-medium text-muted-foreground">
              <MonitorSmartphone size={14} /> Personal device · view only, everything is watermarked
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            <div className="min-w-0 flex-1 overflow-y-auto pb-24 md:pb-0">
              <Outlet />
            </div>
            {actions.detailsId && (
              <div className="fixed inset-0 z-30 bg-popover backdrop-blur-xl sm:static sm:z-auto sm:border-l sm:bg-card">
                <DetailsPanel key={actions.detailsId} id={actions.detailsId} />
              </div>
            )}
          </div>
        </SidebarInset>
      </div>

      {/* Phone: Material bottom navigation and a + button above it. */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid h-20 grid-cols-4 bg-dock md:hidden" aria-label="Main">
        <Tab to="/" icon={<Home size={22} />} active={path === '/'} label="Home" />
        <Tab to="/starred" icon={<Star size={22} />} active={path === '/starred'} label="Starred" />
        <Tab to="/shared" icon={<UsersRound size={22} />} active={path === '/shared'} label="Shared" />
        <Tab to="/my" icon={<Folder size={22} />} active={path === '/my' || inFolder} label="Files" />
      </nav>
      <button
        aria-label="New"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ at: { x: r.right - 240, y: r.top - 8 }, items: newItems });
        }}
        className="fixed right-4 bottom-24 z-20 flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground shadow-elev1 transition-shadow active:shadow-none md:hidden"
      >
        <Plus size={26} />
      </button>

      <UploadTray />
      <AdminConfirmHost />
      {menu && <Menu at={menu.at} items={menu.items} onClose={() => setMenu(null)} />}
    </SidebarProvider>
  );
}

/** The bar across the top: menu, logo, search, then help, settings and your account. */
function TopBar({ user, onHelp }: { user: { name: string; role: string }; onHelp: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  const { toggleSidebar } = useSidebar();
  return (
    <header className="flex h-16 shrink-0 items-center gap-1 px-2 sm:pr-4">
      <div className="flex shrink-0 items-center md:w-[calc(var(--sidebar-width)-0.5rem)]">
        <button aria-label="Main menu" title="Main menu" onClick={toggleSidebar} className="flex size-12 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent">
          <MenuIcon size={22} />
        </button>
        <Link to="/" className="hidden items-center gap-2 rounded-full py-1 pr-3 pl-1 md:flex">
          <LogoMark size={40} />
          <span className="font-display text-[22px] text-foreground/85">Drive</span>
        </Link>
      </div>
      <div className="min-w-0 flex-1 md:max-w-[720px]">
        <CommandBox />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-2">
        <IconButton label="Support" onClick={onHelp} className="hidden size-10 sm:inline-flex">
          <HelpCircle size={22} />
        </IconButton>
        <SettingsMenu />
        <AccountMenu name={user.name} role={user.role} />
      </div>
    </header>
  );
}

const mainNav = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/my', label: 'My Drive', icon: HardDrive },
  { to: '/computers', label: 'Computers', icon: Laptop },
  { to: '/shared', label: 'Shared with me', icon: UsersRound },
  { to: '/recent', label: 'Recent', icon: Clock },
  { to: '/starred', label: 'Starred', icon: Star },
  { to: '/trash', label: 'Trash', icon: Trash2 },
] as const;

const adminNav = [
  { to: '/admin', label: 'People', icon: Users },
  { to: '/admin/rules', label: 'Access rules', icon: ShieldCheck },
  { to: '/admin/files', label: 'Files', icon: Files },
  { to: '/admin/links', label: 'External links', icon: Link2 },
  { to: '/admin/audit', label: 'Audit log', icon: ScrollText },
  { to: '/admin/sessions', label: 'Sessions', icon: MonitorSmartphone },
  { to: '/admin/storage', label: 'Storage', icon: Database },
  { to: '/admin/integrations', label: 'API & webhooks', icon: Webhook },
  { to: '/admin/health', label: 'Health', icon: Activity },
] as const;

function AppSidebar({ user, path, onNew }: { user: { name: string; role: string; personal?: boolean }; path: string; onNew: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  const { target } = useTarget();
  const { setOpenMobile } = useSidebar();
  const inFolder = path.startsWith('/folder');
  useEffect(() => setOpenMobile(false), [path, setOpenMobile]);

  const isActive = (to: string) =>
    path === to || (to === '/my' && inFolder && target.root === 'my') || (to === '/shared' && inFolder && target.root === 'shared');

  return (
    <Sidebar collapsible="offcanvas" className="md:top-16 md:h-[calc(100svh-4rem)] group-data-[side=left]:border-r-0">
      <SidebarHeader className="pt-1 pr-4 pb-4 pl-2">
        <button
          onClick={onNew}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 font-display text-[14px] font-semibold text-primary-foreground shadow-elev1 transition-shadow hover:shadow-pop"
        >
          <Plus size={20} strokeWidth={2.25} />
          New
        </button>
      </SidebarHeader>

      <SidebarContent className="gap-0">
        <SidebarGroup className="py-0 pr-4 pl-2">
          <SidebarGroupContent>
            <NavItems items={mainNav} isActive={isActive} />
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup className="pt-3 pr-4 pl-2">
          <SidebarGroupContent>
            <StorageMeter />
          </SidebarGroupContent>
        </SidebarGroup>
        {user.role === 'admin' && (
          <SidebarGroup className="pt-2 pr-4 pl-2">
            <SidebarGroupLabel className="h-8 pl-4 font-display text-[12px] font-medium text-muted-foreground">Admin</SidebarGroupLabel>
            <SidebarGroupContent>
              <NavItems items={adminNav} isActive={isActive} />
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}

function NavItems({ items, isActive }: { items: readonly { to: string; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }[]; isActive: (to: string) => boolean }) {
  return (
    <SidebarMenu className="gap-0">
      {items.map(({ to, label, icon: Icon }) => (
        <SidebarMenuItem key={to}>
          <SidebarMenuButton
            asChild
            isActive={isActive(to)}
            className="h-9 gap-3.5 rounded-xl pr-3 pl-3.5 font-display text-[14px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent data-[active=true]:bg-primary-soft data-[active=true]:font-semibold data-[active=true]:text-primary-soft-foreground data-[active=true]:hover:bg-primary-soft [&>svg]:size-5 [&>svg]:text-muted-foreground data-[active=true]:[&>svg]:text-primary-soft-foreground"
          >
            <Link to={to}>
              <Icon size={20} strokeWidth={1.75} />
              <span>{label}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/** Storage under the navigation: a thin bar and "x of y used". */
function StorageMeter() {
  const usage = useQuery({ queryKey: ['usage'], queryFn: api.usage });
  const onStorage = useRouterState({ select: (s) => s.location.pathname }) === '/storage';
  if (!usage.data) return null;
  const { used, quota, files, inTrash } = usage.data;
  const share = quota ? Math.min(1, used / quota) : null;
  return (
    <div className="pl-3.5" title={`${files} files${inTrash > 0 ? ` · ${bytes(inTrash)} in trash` : ''}`}>
      <Link
        to="/storage"
        className={cx(
          '-ml-3.5 flex h-9 items-center gap-3.5 rounded-xl pl-3.5 font-display text-[14px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent',
          onStorage && 'bg-primary-soft font-semibold text-primary-soft-foreground hover:bg-primary-soft',
        )}
      >
        <Cloud size={20} strokeWidth={1.75} className={onStorage ? 'text-primary-soft-foreground' : 'text-muted-foreground'} />
        Storage
      </Link>
      {share !== null && (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={Math.round(share * 100)}>
          <div className={cx('h-full rounded-full', share > 0.9 ? 'bg-danger' : 'bg-primary')} style={{ width: `${Math.max(share * 100, 1)}%` }} />
        </div>
      )}
      <div className="mt-1.5 text-[13px] text-muted-foreground tabular">
        {bytes(used)}
        {quota !== null ? ` of ${bytes(quota)} used` : ' used'}
      </div>
    </div>
  );
}

/** The gear: colour and light/dark, remembered in this browser. */
function SettingsMenu() {
  const [theme, setThemeState] = useState<Theme>(getTheme);
  const [accent, setAccentState] = useState<Accent>(getAccent);
  const [glass, setGlassState] = useState(getGlass);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label="Settings" title="Settings" className="hidden size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent data-[state=open]:bg-accent sm:flex">
          <Settings size={22} strokeWidth={1.75} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-60">
        <DropdownMenuLabel className="text-[12px] font-normal text-muted-foreground">Colour</DropdownMenuLabel>
        <div role="radiogroup" aria-label="Colour" className="flex gap-1.5 px-2 pt-0.5 pb-2">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              role="radio"
              aria-checked={accent === a.id}
              aria-label={a.label}
              title={a.label}
              onClick={() => {
                setAccent(a.id);
                setAccentState(a.id);
              }}
              className={cx('flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-popover transition-shadow', accent === a.id ? 'ring-2 ring-foreground/70' : 'hover:ring-2 hover:ring-border')}
            >
              <span className="size-5 rounded-full" style={{ background: a.swatch }} />
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[12px] font-normal text-muted-foreground">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(v) => {
            setTheme(v as Theme);
            setThemeState(v as Theme);
          }}
        >
          <DropdownMenuRadioItem value="system">
            <Monitor /> Device default
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <Sun /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon /> Dark
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={glass}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={(on) => {
            setGlass(on === true);
            setGlassState(on === true);
          }}
        >
          Glass effect
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Your avatar at the top right: profile and sign out. */
function AccountMenu({ name, role }: { name: string; role: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label={`Account: ${name}`} title={name} className="ml-1 flex size-10 items-center justify-center rounded-full transition-colors hover:bg-accent data-[state=open]:bg-accent">
          <Avatar name={name} size={32} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-64">
        <div className="flex items-center gap-3 px-2 py-2">
          <Avatar name={name} size={40} />
          <div className="grid min-w-0 leading-tight">
            <span className="truncate text-[14px] font-medium">{name}</span>
            <span className="text-[12px] text-muted-foreground">{role === 'admin' ? 'Admin' : 'Member'}</span>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate({ to: '/account' })}>
          <UserRound /> Profile &amp; security
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={async () => {
            await api.logout().catch(() => {});
            clearSession();
            qc.clear();
            void navigate({ to: '/sign-in', search: { r: undefined } });
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tab({ to, icon, label, active }: { to: string; icon: ReactNode; label: string; active: boolean }) {
  return (
    <Link to={to} aria-current={active ? 'page' : undefined} className="flex flex-col items-center justify-center gap-1 text-[12px] font-medium text-muted-foreground">
      <span className={cx('flex h-8 w-16 items-center justify-center rounded-full transition-colors', active ? 'bg-primary-soft text-primary-soft-foreground' : '')}>{icon}</span>
      <span className={active ? 'text-foreground' : ''}>{label}</span>
    </Link>
  );
}
