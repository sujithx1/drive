import { Outlet, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { Suspense, lazy, type ComponentType } from 'react';
import { Spinner } from './components/ui';
import { getSession } from './api/client';
import { AppShell } from './components/AppShell';
import { AuthCallback } from './pages/AuthCallback';
import { DriveView } from './pages/DriveView';
import { Home } from './pages/Home';
import { SignIn } from './pages/SignIn';


const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

/** A page loaded only when someone opens it, so the first load stays small. */
function page<P extends object>(load: () => Promise<ComponentType<P>>) {
  const Lazy = lazy(async () => ({ default: await load() }));
  return function Page(props: P) {
    return (
      <Suspense fallback={<Loading />}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}
const Admin = page(() => import('./pages/Admin').then((m) => m.Admin));
const AdminLinks = page(() => import('./pages/AdminLinks').then((m) => m.AdminLinks));
const AdminFiles = page(() => import('./pages/AdminFiles').then((m) => m.AdminFiles));
const AuditLog = page(() => import('./pages/AuditLog').then((m) => m.AuditLog));
const Health = page(() => import('./pages/Health').then((m) => m.Health));
const Account = page(() => import('./pages/Account').then((m) => m.Account));
const AdminSessions = page(() => import('./pages/AdminSessions').then((m) => m.AdminSessions));
const Integrations = page(() => import('./pages/Integrations').then((m) => m.Integrations));
const Storage = page(() => import('./pages/Storage').then((m) => m.Storage));
const AdminRules = page(() => import('./pages/AdminRules').then((m) => m.AdminRules));
const PublicLink = page(() => import('./pages/PublicLink').then((m) => m.PublicLink));
const FilePage = page(() => import('./pages/FilePage').then((m) => m.FilePage));
const Help = page(() => import('./pages/Help').then((m) => m.Help));
const MyStorage = page(() => import('./pages/MyStorage').then((m) => m.MyStorage));
const Computers = page(() => import('./pages/Computers').then((m) => m.Computers));

const rootRoute = createRootRoute({ component: Outlet });

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: (s: Record<string, unknown>) => ({ r: typeof s.r === 'string' ? s.r : undefined }),
  component: SignIn,
});

const callbackRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/callback', component: AuthCallback });

/** External view links: no sign-in. */
const publicLinkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/x/$token',
  component: function External() {
    const { token } = publicLinkRoute.useParams();
    return <PublicLink token={token} />;
  },
});

/** Everything inside needs a sign-in. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: ({ location }) => {
    if (!getSession()) throw redirect({ to: '/sign-in', search: { r: location.href === '/' ? undefined : location.href } });
  },
  component: AppShell,
});

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: Home });
const myRoute = createRoute({ getParentRoute: () => appRoute, path: '/my', component: () => <DriveView view="my" /> });
const sharedRoute = createRoute({ getParentRoute: () => appRoute, path: '/shared', component: () => <DriveView view="shared" /> });
const recentRoute = createRoute({ getParentRoute: () => appRoute, path: '/recent', component: () => <DriveView view="recent" /> });
const starredRoute = createRoute({ getParentRoute: () => appRoute, path: '/starred', component: () => <DriveView view="starred" /> });
const trashRoute = createRoute({ getParentRoute: () => appRoute, path: '/trash', component: () => <DriveView view="trash" /> });

const folderRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/folder/$folderId',
  component: function Folder() {
    const { folderId } = folderRoute.useParams();
    return <DriveView key={folderId} folderId={folderId} />;
  },
});

const fileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/file/$fileId',
  component: function File() {
    const { fileId } = fileRoute.useParams();
    return <FilePage key={fileId} fileId={fileId} />;
  },
});

const searchRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/search',
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s.q === 'string' ? s.q : '' }),
  component: function Search() {
    const { q } = searchRoute.useSearch();
    return <DriveView key={q} search={q} />;
  },
});

// The editors are large: loaded only when someone opens a document or spreadsheet.
const DocEditor = lazy(() => import('./editors/DocEditor').then((m) => ({ default: m.DocEditor })));
const SheetEditor = lazy(() => import('./editors/SheetEditor').then((m) => ({ default: m.SheetEditor })));
const docRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/doc/$docId',
  component: function Doc() {
    const { docId } = docRoute.useParams();
    return (
      <Suspense fallback={<Loading />}>
        <DocEditor key={docId} id={docId} />
      </Suspense>
    );
  },
});
const sheetRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/sheet/$sheetId',
  component: function SheetPage() {
    const { sheetId } = sheetRoute.useParams();
    return (
      <Suspense fallback={<Loading />}>
        <SheetEditor key={sheetId} id={sheetId} />
      </Suspense>
    );
  },
});

const helpRoute = createRoute({ getParentRoute: () => appRoute, path: '/help', component: Help });
const adminRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin', component: Admin });
const adminRulesRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/rules', component: AdminRules });
const adminLinksRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/links', component: AdminLinks });
const adminFilesRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/files', component: AdminFiles });
const adminHealthRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/health', component: Health });
const integrationsRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/integrations', component: Integrations });
const storageRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/storage', component: Storage });
const sessionsRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin/sessions', component: AdminSessions });
const accountRoute = createRoute({ getParentRoute: () => appRoute, path: '/account', component: Account });
const myStorageRoute = createRoute({ getParentRoute: () => appRoute, path: '/storage', component: MyStorage });
const computersRoute = createRoute({ getParentRoute: () => appRoute, path: '/computers', component: Computers });
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const adminAuditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin/audit',
  validateSearch: (s: Record<string, unknown>) => ({
    group: str(s.group),
    actorId: str(s.actorId),
    actorName: str(s.actorName),
    targetId: str(s.targetId),
    targetName: str(s.targetName),
    from: str(s.from),
    to: str(s.to),
    q: str(s.q),
  }),
  component: AuditLog,
});

const routeTree = rootRoute.addChildren([
  signInRoute,
  callbackRoute,
  publicLinkRoute,
  appRoute.addChildren([homeRoute, myRoute, sharedRoute, recentRoute, starredRoute, trashRoute, folderRoute, fileRoute, searchRoute, helpRoute, adminRoute, adminRulesRoute, adminLinksRoute, adminFilesRoute, adminHealthRoute, adminAuditRoute, accountRoute, myStorageRoute, computersRoute, integrationsRoute, storageRoute, sessionsRoute, docRoute, sheetRoute]),
]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
