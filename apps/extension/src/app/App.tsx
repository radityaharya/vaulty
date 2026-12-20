import { useEffect } from 'react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { TooltipProvider } from '@vaulty/ui/primitives/tooltip';
import { queryClient, settingsQ, startLiveSync, statusQ } from './lib/queries';
import { useTheme } from './lib/theme';
import { Toaster } from './components/toast';
import { Login } from './screens/Login';
import { Unlock } from './screens/Unlock';
import { Vault } from './screens/Vault';

const root = createRootRoute({ component: Outlet });
const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <Vault /> });
const item = createRoute({
  getParentRoute: () => root,
  path: '/item/$id',
  component: function ItemRoute() { return <Vault id={item.useParams().id} />; },
});
const edit = createRoute({
  getParentRoute: () => root,
  path: '/edit/$id',
  component: function EditRoute() { return <Vault id={edit.useParams().id} mode="edit" />; },
});
const create = createRoute({
  getParentRoute: () => root,
  path: '/new/$type',
  component: function NewRoute() { return <Vault mode="new" newType={Number(create.useParams().type)} />; },
});
const routeTree = root.addChildren([index, item, edit, create]);

const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }), defaultPreload: false });
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

function Gate() {
  const status = useQuery(statusQ);
  const settings = useQuery(settingsQ);
  useTheme(settings.data?.theme ?? 'system');
  if (status.isPending) return <div className="grid h-full place-items-center"><Loader2 className="text-muted-foreground animate-spin" /></div>;
  const s = status.data?.status;
  if (s === 'loggedOut') return <Login />;
  if (s === 'locked') return <Unlock />;
  return <RouterProvider router={router} />;
}

export function App() {
  useEffect(() => startLiveSync(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <div className="h-full">
          <Gate />
          <Toaster />
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
