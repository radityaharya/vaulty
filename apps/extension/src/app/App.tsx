import { useEffect } from 'react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { RouterProvider, createRootRoute, createRoute, createRouter, createHashHistory, createMemoryHistory, Outlet } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { queryClient, settingsQ, startLiveSync, statusQ } from './lib/queries';
import { useTheme } from './lib/theme';
import { SiteIcons } from './lib/site-icons';
import { Toaster } from './components/toast';
import { Login } from './screens/Login';
import { Unlock } from './screens/Unlock';
import { Manager } from './screens/Manager';
import { Launcher } from './screens/Launcher';
import { DetailPane } from './screens/Detail';
import { Editor } from './screens/Editor';
import { isManager, isPopup } from './lib/surface';
import { useCurrent } from './lib/ui-store';
import { useTwoPane } from './lib/use-two-pane';
import { Generate } from './screens/Generate';
import { Health } from './screens/Health';
import { SettingsScreen } from './screens/SettingsScreen';

/** One item filling the popup or side panel. */
const Single = ({ children }: { children: React.ReactNode }) => <section aria-label="Item details" className="mx-auto h-full max-w-[560px]">{children}</section>;

/** In the two-panel popup the list stays put and the routes below fill the right side. */
function VaultLayout() {
  if (!useTwoPane()) return <Outlet />;
  return (
    <div className="flex h-full">
      <div className="h-full w-[360px] shrink-0 border-r border-border"><Launcher /></div>
      <div className="h-full min-w-0 flex-1 bg-panel"><Outlet /></div>
    </div>
  );
}

const toSearch = () => document.querySelector<HTMLElement>('[aria-label="Search vault"]')?.focus();

function Home() {
  const two = useTwoPane();
  const id = useCurrent();
  if (!two) return <Launcher />;
  return <Single>{id && <DetailPane key={id} id={id} onLeave={toSearch} />}</Single>;
}

const root = createRootRoute({ component: Outlet });
const vault = createRoute({ getParentRoute: () => root, id: 'vault', component: VaultLayout });
const index = createRoute({ getParentRoute: () => vault, path: '/', component: isManager ? () => <Manager /> : Home });
const item = createRoute({
  getParentRoute: () => vault,
  path: '/item/$id',
  component: function ItemRoute() {
    const { id } = item.useParams();
    const nav = item.useNavigate();
    const two = useTwoPane();
    return isManager ? <Manager id={id} /> : <Single><DetailPane key={id} id={id} {...(two ? { onLeave: toSearch } : { onBack: () => void nav({ to: '/' }) })} /></Single>;
  },
});
const edit = createRoute({
  getParentRoute: () => vault,
  path: '/edit/$id',
  component: function EditRoute() {
    const { id } = edit.useParams();
    return isManager ? <Manager id={id} mode="edit" /> : <Single><Editor key={id} id={id} /></Single>;
  },
});
const create = createRoute({
  getParentRoute: () => vault,
  path: '/new/$type',
  component: function NewRoute() {
    const type = Number(create.useParams().type);
    return isManager ? <Manager mode="new" newType={type} /> : <Single><Editor type={type} /></Single>;
  },
});
const generate = createRoute({ getParentRoute: () => root, path: '/generate', component: Generate });
const health = createRoute({ getParentRoute: () => root, path: '/health', component: Health });
const settingsRoute = createRoute({ getParentRoute: () => root, path: '/settings', component: SettingsScreen });
const routeTree = root.addChildren([vault.addChildren([index, item, edit, create]), generate, health, settingsRoute]);

const router = createRouter({ routeTree, history: isManager ? createHashHistory() : createMemoryHistory({ initialEntries: ['/'] }), defaultPreload: false });
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

function Gate() {
  const status = useQuery(statusQ);
  const settings = useQuery(settingsQ);
  useTheme(settings.data?.theme);
  const twoPane = useTwoPane() && status.data?.status === 'unlocked';
  useEffect(() => { if (isPopup) document.body.classList.toggle('two-pane', twoPane); }, [twoPane]);
  if (status.isPending || settings.isPending) return <div className="grid h-full place-items-center"><Loader2 className="text-muted-foreground animate-spin" /></div>;
  const s = status.data?.status;
  if (s === 'loggedOut') return <Login />;
  if (s === 'locked') return <Unlock />;
  return <RouterProvider router={router} />;
}

export function App() {
  useEffect(() => startLiveSync(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <div className="h-full">
        <SiteIcons><Gate /></SiteIcons>
        <Toaster />
      </div>
    </QueryClientProvider>
  );
}
