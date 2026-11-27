import { Outlet, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { getSession } from './api/client';
import { AppShell } from './components/AppShell';
import { Admin } from './pages/Admin';
import { AuthCallback } from './pages/AuthCallback';
import { DriveView } from './pages/DriveView';
import { SignIn } from './pages/SignIn';

const rootRoute = createRootRoute({ component: Outlet });

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: (s: Record<string, unknown>) => ({ r: typeof s.r === 'string' ? s.r : undefined }),
  component: SignIn,
});

const callbackRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/callback', component: AuthCallback });

/** Everything inside needs a sign-in. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: ({ location }) => {
    if (!getSession()) throw redirect({ to: '/sign-in', search: { r: location.href === '/' ? undefined : location.href } });
  },
  component: AppShell,
});

const myRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: () => <DriveView view="my" /> });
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

const searchRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/search',
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s.q === 'string' ? s.q : '' }),
  component: function Search() {
    const { q } = searchRoute.useSearch();
    return <DriveView key={q} search={q} />;
  },
});

const adminRoute = createRoute({ getParentRoute: () => appRoute, path: '/admin', component: Admin });

const routeTree = rootRoute.addChildren([
  signInRoute,
  callbackRoute,
  appRoute.addChildren([myRoute, sharedRoute, recentRoute, starredRoute, trashRoute, folderRoute, searchRoute, adminRoute]),
]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
