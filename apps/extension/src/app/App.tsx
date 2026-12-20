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
import { VaultList } from './screens/VaultList';
import { Detail } from './screens/Detail';

const root = createRootRoute({ component: Outlet });
const index = createRoute({ getParentRoute: () => root, path: '/', component: VaultList });
const item = createRoute({
  getParentRoute: () => root,
  path: '/item/$id',
  component: function ItemRoute() { return <Detail id={item.useParams().id} />; },
});
const routeTree = root.addChildren([index, item]);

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
