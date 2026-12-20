import { QueryClient, queryOptions } from '@tanstack/react-query';
import { send, type HealthData, type ListData, type SiteMatches, type StatusInfo } from '@/lib/messages';
import type { Settings } from '@/lib/storage';
import type { CipherView } from '@vaulty/core/vault/types';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false } },
});

export const statusQ = queryOptions({ queryKey: ['status'], queryFn: () => send<StatusInfo>({ t: 'status' }) });
export const settingsQ = queryOptions({ queryKey: ['settings'], queryFn: () => send<Settings>({ t: 'getSettings' }) });
export const listQ = queryOptions({ queryKey: ['list'], queryFn: () => send<ListData>({ t: 'list' }) });
export const cipherQ = (id: string) =>
  queryOptions({ queryKey: ['cipher', id], queryFn: () => send<CipherView>({ t: 'cipher', id }) });

/** Logins matching the active tab. Refetched each time a surface mounts and on tab changes. */
export const siteQ = queryOptions({ queryKey: ['site'], queryFn: () => send<SiteMatches>({ t: 'siteMatches' }), staleTime: 0 });
export const healthQ = (exposed: boolean) =>
  queryOptions({ queryKey: ['health', exposed], queryFn: () => send<HealthData>({ t: 'health', exposed }) });

/** Every open surface (popup, side panel, options) follows the background through storage events. */
export function startLiveSync() {
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'session' && ('status' in changes || 'vaultVersion' in changes)) {
      void queryClient.invalidateQueries();
    } else if (area === 'local' && 'settings' in changes) {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    }
  };
  const onTab = () => void queryClient.invalidateQueries({ queryKey: ['site'] });
  chrome.storage.onChanged.addListener(onChange);
  chrome.tabs.onActivated.addListener(onTab);
  chrome.tabs.onUpdated.addListener(onTab);
  return () => {
    chrome.storage.onChanged.removeListener(onChange);
    chrome.tabs.onActivated.removeListener(onTab);
    chrome.tabs.onUpdated.removeListener(onTab);
  };
}
